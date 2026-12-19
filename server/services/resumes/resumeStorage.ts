import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import mammoth from 'mammoth';

const STORAGE_ROOT = path.resolve(process.cwd(), 'storage', 'resumes');

export function sanitizeFilename(filename: string): string {
  const base = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(0, 120) || 'resume.pdf';
}

export function resolveSafeStoragePath(relativePath: string): string {
  const resolved = path.resolve(STORAGE_ROOT, relativePath);
  if (!resolved.startsWith(STORAGE_ROOT + path.sep)) {
    throw new Error('Invalid storage path boundary.');
  }
  return resolved;
}

export async function savePrivateResumeFile(params: {
  workspaceId: string;
  jobId: string;
  candidateId: string;
  originalFilename: string;
  buffer: Buffer;
}): Promise<string> {
  const safeName = sanitizeFilename(params.originalFilename);
  const relPath = path.join(params.workspaceId, params.jobId, params.candidateId, safeName);
  const fullPath = resolveSafeStoragePath(relPath);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, params.buffer);
  return relPath;
}

export async function readPrivateResumeFile(relativePath: string): Promise<Buffer> {
  const fullPath = resolveSafeStoragePath(relativePath);
  return fs.readFile(fullPath);
}

export async function deletePrivateResumeFile(relativePath: string | null): Promise<void> {
  if (!relativePath) return;
  try {
    const fullPath = resolveSafeStoragePath(relativePath);
    await fs.unlink(fullPath);
  } catch {
    // Ignore already-deleted files
  }
}

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export interface FileValidationResult {
  valid: boolean;
  detectedType: 'pdf' | 'docx' | null;
  mimeType: string;
  error?: string;
}

export function validateResumeBuffer(
  buffer: Buffer,
  originalFilename: string,
  maxSizeMb: number,
): FileValidationResult {
  const maxBytes = maxSizeMb * 1024 * 1024;
  if (buffer.length === 0) {
    return { valid: false, detectedType: null, mimeType: '', error: 'File is empty.' };
  }
  if (buffer.length > maxBytes) {
    return {
      valid: false,
      detectedType: null,
      mimeType: '',
      error: `File exceeds the ${maxSizeMb} MB maximum size limit.`,
    };
  }

  const ext = path.extname(originalFilename).toLowerCase();
  const isPdfMagic =
    buffer.length >= 5 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d; // %PDF-

  const isZipMagic =
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07) &&
    (buffer[3] === 0x04 || buffer[3] === 0x06 || buffer[3] === 0x08); // PK..

  if (ext === '.pdf') {
    if (!isPdfMagic) {
      return {
        valid: false,
        detectedType: null,
        mimeType: '',
        error: 'File extension is .pdf, but its content signature is not a valid PDF document.',
      };
    }
    return { valid: true, detectedType: 'pdf', mimeType: 'application/pdf' };
  }

  if (ext === '.docx') {
    if (!isZipMagic) {
      return {
        valid: false,
        detectedType: null,
        mimeType: '',
        error: 'File extension is .docx, but its content signature is not a valid DOCX archive.',
      };
    }
    return {
      valid: true,
      detectedType: 'docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
  }

  return {
    valid: false,
    detectedType: null,
    mimeType: '',
    error: `Unsupported file type "${ext || 'unknown'}". Only PDF and DOCX resumes are accepted.`,
  };
}

export interface ExtractedResumeContent {
  text: string;
  pages: { page: number; text: string }[];
  pageCount: number;
  needsManualReview: boolean;
  error?: string;
}

export async function extractResumeText(
  buffer: Buffer,
  detectedType: 'pdf' | 'docx',
): Promise<ExtractedResumeContent> {
  try {
    if (detectedType === 'pdf') {
      const { extractText, getDocumentProxy } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(buffer));
      const { totalPages, text } = await extractText(pdf, { mergePages: false });
      const pageTexts = Array.isArray(text) ? text : [String(text ?? '')];
      const pages = pageTexts
        .map((pageStr, idx) => ({
          page: idx + 1,
          text: pageStr.replace(/\s+\n/g, '\n').trim(),
        }))
        .filter((p) => p.text.length > 0);
      const merged = pages.map((p) => p.text).join('\n\n').trim();

      if (merged.length < 30) {
        return {
          text: merged,
          pages,
          pageCount: totalPages || 1,
          needsManualReview: true,
          error:
            'Little or no selectable text was found in this PDF. It may be a scanned image and requires manual review.',
        };
      }

      return {
        text: merged,
        pages,
        pageCount: totalPages || pages.length || 1,
        needsManualReview: false,
      };
    }

    // DOCX extraction via mammoth
    const result = await mammoth.extractRawText({ buffer });
    const cleaned = (result.value || '').trim();
    if (cleaned.length < 30) {
      return {
        text: cleaned,
        pages: [],
        pageCount: 1,
        needsManualReview: true,
        error:
          'Little or no readable text was found in this DOCX document. Please inspect it manually.',
      };
    }
    return {
      text: cleaned,
      pages: [],
      pageCount: 1,
      needsManualReview: false,
    };
  } catch (error) {
    console.error('Document extraction failed:', error instanceof Error ? error.message : error);
    return {
      text: '',
      pages: [],
      pageCount: 1,
      needsManualReview: true,
      error: 'Unable to parse this document automatically. Please verify the file is not corrupted or password-protected.',
    };
  }
}
