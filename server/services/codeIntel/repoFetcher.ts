import path from 'node:path';
import AdmZip from 'adm-zip';
import { CODE_INTEL_LIMITS, shouldExcludeRepoPath } from './staticAnalyzer.ts';

export interface ParsedGithubRepoRef {
  owner: string;
  repo: string;
  canonicalUrl: string;
}

/**
 * Strictly parses GitHub repository URLs (allowlisted host: github.com only).
 * Defends against SSRF by blocking non-HTTPS schemes, custom ports, private IPs, and non-GitHub hosts.
 */
export function parseGithubRepoUrl(rawUrl: string): ParsedGithubRepoRef | null {
  try {
    const trimmed = rawUrl.trim();
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname.toLowerCase() !== 'github.com' && parsed.hostname.toLowerCase() !== 'www.github.com') {
      return null;
    }
    if (parsed.port) return null;

    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length < 2) return null;
    const owner = segments[0];
    const repo = segments[1].replace(/\.git$/i, '');

    if (!/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})$/.test(owner)) return null;
    if (!/^[a-zA-Z0-9._-]{1,100}$/.test(repo) || repo === '.' || repo === '..') return null;

    return {
      owner,
      repo,
      canonicalUrl: `https://github.com/${owner}/${repo}`,
    };
  } catch {
    return null;
  }
}

export async function fetchGithubRepositoryFiles(params: {
  owner: string;
  repo: string;
  accessToken?: string | null;
  requirePublicOnly?: boolean;
}): Promise<{
  repoName: string;
  repoUrl: string;
  defaultBranch: string;
  isPrivate: boolean;
  files: { path: string; content: string }[];
  skippedCount: number;
}> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'EasyHiring-CodeIntelligence/1.0',
  };
  const token = params.accessToken || process.env['GITHUB_TOKEN'] || '';
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const metaRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}`,
    { headers },
  );
  if (metaRes.status === 403 || metaRes.status === 429) {
    throw new Error('GitHub API rate limit reached. Connect GitHub via OAuth or retry later.');
  }
  if (!metaRes.ok) {
    throw new Error(`Repository "${params.owner}/${params.repo}" could not be accessed (HTTP ${metaRes.status}).`);
  }

  const meta = (await metaRes.json()) as {
    full_name: string;
    html_url: string;
    default_branch?: string;
    private?: boolean;
  };

  if (params.requirePublicOnly && meta.private) {
    throw new Error('Private repositories require explicit GitHub OAuth authorization.');
  }

  const branch = meta.default_branch || 'main';
  const treeRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    { headers },
  );
  if (!treeRes.ok) {
    throw new Error(`Unable to read repository file tree (HTTP ${treeRes.status}).`);
  }

  const treeData = (await treeRes.json()) as {
    tree?: { path: string; type: string; size?: number }[];
  };
  const allEntries = (treeData.tree || []).filter((item) => item.type === 'blob');

  let skippedCount = 0;
  const candidateEntries = allEntries.filter((entry) => {
    if (shouldExcludeRepoPath(entry.path)) {
      skippedCount += 1;
      return false;
    }
    if ((entry.size ?? 0) > CODE_INTEL_LIMITS.maxSingleFileBytes) {
      skippedCount += 1;
      return false;
    }
    return true;
  });

  // Prioritize source files and READMEs over configs/docs
  candidateEntries.sort((a, b) => {
    const score = (p: string) => {
      const l = p.toLowerCase();
      if (l.endsWith('readme.md') || l.endsWith('pom.xml') || l.endsWith('package.json')) return 1;
      if (l.includes('/test/') || l.includes('.test.') || l.includes('.spec.') || l.endsWith('test.java')) return 2;
      if (/\.(java|kt|ts|tsx|js|py|go|rs|cs)$/.test(l)) return 0;
      return 3;
    };
    return score(a.path) - score(b.path) || a.path.localeCompare(b.path);
  });

  const selected = candidateEntries.slice(0, CODE_INTEL_LIMITS.maxFilesAnalyzed);
  skippedCount += Math.max(0, candidateEntries.length - selected.length);

  const files: { path: string; content: string }[] = [];
  let totalBytes = 0;

  // Fetch bounded concurrency (5 at a time)
  const chunkSize = 5;
  for (let i = 0; i < selected.length; i += chunkSize) {
    const chunk = selected.slice(i, i + chunkSize);
    const fetched = await Promise.all(
      chunk.map(async (item) => {
        const contentRes = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}/contents/${item.path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`,
          { headers },
        );
        if (!contentRes.ok) return null;
        const json = (await contentRes.json()) as { content?: string; encoding?: string };
        if (!json.content || json.encoding !== 'base64') return null;
        const buf = Buffer.from(json.content, 'base64');
        if (buf.includes(0)) return null; // binary safeguard
        return { path: item.path, content: buf.toString('utf8'), bytes: buf.length };
      }),
    );

    for (const f of fetched) {
      if (!f) {
        skippedCount += 1;
        continue;
      }
      if (totalBytes + f.bytes > CODE_INTEL_LIMITS.maxTotalAnalyzedBytes) {
        skippedCount += 1;
        continue;
      }
      files.push({ path: f.path, content: f.content });
      totalBytes += f.bytes;
    }
  }

  return {
    repoName: meta.full_name,
    repoUrl: meta.html_url,
    defaultBranch: branch,
    isPrivate: Boolean(meta.private),
    files,
    skippedCount,
  };
}

/**
 * Safely extracts text source files from an uploaded ZIP buffer in memory.
 * Defends against zip-slip, oversized decompression bombs, binaries, and dependency folders.
 */
export function extractFilesFromZipBuffer(buffer: Buffer): {
  files: { path: string; content: string }[];
  skippedCount: number;
} {
  if (buffer.length === 0 || buffer.length > CODE_INTEL_LIMITS.maxZipBytes) {
    throw new Error('ZIP file must be between 1 byte and 10 MB.');
  }

  const zip = new AdmZip(buffer);
  const entries = zip.getEntries();
  const files: { path: string; content: string }[] = [];
  let skippedCount = 0;
  let totalBytes = 0;

  const baseRoot = path.resolve('/safe-zip-root');

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    const normalizedSlashes = entry.entryName.replace(/\\/g, '/');
    // Explicitly reject absolute paths, drive letters, and parent-directory traversal segments
    if (
      normalizedSlashes.startsWith('/') ||
      /^[a-zA-Z]:/.test(normalizedSlashes) ||
      normalizedSlashes.split('/').some((seg) => seg === '..')
    ) {
      skippedCount += 1;
      continue;
    }
    const rawName = normalizedSlashes.replace(/^\/+/, '');
    // Secondary zip-slip boundary validation
    const resolved = path.resolve(baseRoot, rawName);
    if (!resolved.startsWith(baseRoot + path.sep)) {
      skippedCount += 1;
      continue;
    }
    if (shouldExcludeRepoPath(rawName)) {
      skippedCount += 1;
      continue;
    }
    if (entry.header.size > CODE_INTEL_LIMITS.maxSingleFileBytes) {
      skippedCount += 1;
      continue;
    }
    if (files.length >= CODE_INTEL_LIMITS.maxFilesAnalyzed || totalBytes + entry.header.size > CODE_INTEL_LIMITS.maxTotalAnalyzedBytes) {
      skippedCount += 1;
      continue;
    }

    const data = entry.getData();
    if (data.length > CODE_INTEL_LIMITS.maxSingleFileBytes || data.includes(0)) {
      skippedCount += 1;
      continue;
    }

    files.push({ path: rawName, content: data.toString('utf8') });
    totalBytes += data.length;
  }

  return { files, skippedCount };
}
