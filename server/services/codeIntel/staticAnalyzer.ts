import type {
  ExposedSecretWarning,
  SpringBootInspection,
  StaticCodeMetrics,
} from '../../../src/db/schema.ts';
import { scanAndRedactSecrets } from './secretScanner.ts';

export interface AnalyzedSourceFile {
  path: string;
  language: string;
  content: string; // Secret-redacted content
  lineCount: number;
  isTest: boolean;
}

export interface StaticAnalysisResult {
  files: AnalyzedSourceFile[];
  primaryLanguage: string;
  detectedFrameworks: string[];
  staticMetrics: StaticCodeMetrics;
  exposedSecrets: ExposedSecretWarning[];
  secretsRedactedCount: number;
}

export const CODE_INTEL_LIMITS = {
  maxZipBytes: 10 * 1024 * 1024, // 10 MB
  maxFilesAnalyzed: 45,
  maxSingleFileBytes: 120 * 1024, // 120 KB per file
  maxTotalAnalyzedBytes: 1.5 * 1024 * 1024, // 1.5 MB text
};

const EXCLUDED_DIR_SEGMENTS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'target',
  'out',
  '.next',
  '.nuxt',
  'vendor',
  '__pycache__',
  '.venv',
  'venv',
  'coverage',
  '.gradle',
  '.mvn',
  '.idea',
  '.vscode',
  'bin',
  'obj',
]);

const EXCLUDED_FILENAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'bun.lock',
  'Cargo.lock',
  'Gemfile.lock',
  'poetry.lock',
  'composer.lock',
  '.DS_Store',
]);

const EXCLUDED_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.ico',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.zip', '.tar', '.gz', '.7z', '.rar', '.jar', '.war', '.class',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.woff', '.woff2', '.ttf',
  '.mp4', '.mp3', '.wav', '.mov', '.avi', '.min.js', '.min.css', '.map',
  '.pyc', '.pyo', '.o', '.a', '.db', '.sqlite',
]);

const EXT_TO_LANGUAGE: Record<string, string> = {
  '.java': 'Java',
  '.kt': 'Kotlin',
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.js': 'JavaScript',
  '.jsx': 'JavaScript',
  '.mjs': 'JavaScript',
  '.cjs': 'JavaScript',
  '.py': 'Python',
  '.go': 'Go',
  '.rs': 'Rust',
  '.cs': 'C#',
  '.cpp': 'C++',
  '.c': 'C',
  '.rb': 'Ruby',
  '.php': 'PHP',
  '.sql': 'SQL',
  '.yaml': 'YAML',
  '.yml': 'YAML',
  '.xml': 'XML',
  '.json': 'JSON',
  '.md': 'Markdown',
  '.properties': 'Properties',
  '.gradle': 'Gradle',
};

export function shouldExcludeRepoPath(rawPath: string): boolean {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('..') || normalized.includes('\0')) return true;

  const segments = normalized.split('/');
  if (segments.some((seg) => EXCLUDED_DIR_SEGMENTS.has(seg))) return true;

  const fileName = segments[segments.length - 1] || '';
  if (EXCLUDED_FILENAMES.has(fileName)) return true;
  if (fileName.endsWith('.min.js') || fileName.endsWith('.min.css') || fileName.endsWith('.d.ts')) return true;

  // Exclude .env files directly so raw secrets are never ingested as source code
  if (fileName === '.env' || (fileName.startsWith('.env.') && fileName !== '.env.example')) return true;

  const dotIdx = fileName.lastIndexOf('.');
  if (dotIdx !== -1) {
    const ext = fileName.slice(dotIdx).toLowerCase();
    if (EXCLUDED_EXTENSIONS.has(ext)) return true;
  }

  return false;
}

export function detectLanguageFromPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('dockerfile')) return 'Docker';
  if (lower.endsWith('pom.xml')) return 'XML';
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx === -1) return 'Other';
  return EXT_TO_LANGUAGE[lower.slice(dotIdx)] || 'Other';
}

export function isTestFilePath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return (
    lower.includes('/test/') ||
    lower.includes('/tests/') ||
    lower.includes('/__tests__/') ||
    lower.includes('.test.') ||
    lower.includes('.spec.') ||
    lower.endsWith('test.java') ||
    lower.endsWith('tests.java') ||
    lower.endsWith('spec.java') ||
    lower.includes('test_')
  );
}

function detectDuplicateBlocks(files: AnalyzedSourceFile[]): number {
  const normalizedLineCounts = new Map<string, number>();
  let duplicates = 0;

  for (const file of files) {
    if (['Markdown', 'JSON', 'YAML', 'XML', 'Properties'].includes(file.language)) continue;
    const lines = file.content
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 20 && !l.startsWith('//') && !l.startsWith('*') && !l.startsWith('import ') && !l.startsWith('package '));

    for (let i = 0; i <= lines.length - 5; i += 5) {
      const block = lines.slice(i, i + 5).join('\n');
      const count = (normalizedLineCounts.get(block) ?? 0) + 1;
      normalizedLineCounts.set(block, count);
      if (count === 2) duplicates += 1;
    }
  }
  return duplicates;
}

function inspectJavaSpringBoot(files: AnalyzedSourceFile[]): {
  springBoot: SpringBootInspection;
  frameworks: string[];
} {
  const javaFiles = files.filter((f) => f.language === 'Java' || f.language === 'Kotlin');
  const buildFiles = files.filter((f) => f.path.toLowerCase().endsWith('pom.xml') || f.path.toLowerCase().includes('build.gradle'));
  const combinedBuild = buildFiles.map((f) => f.content).join('\n');
  const allJavaText = javaFiles.map((f) => f.content).join('\n');

  const isSpring =
    /org\.springframework|@SpringBootApplication|@RestController|@Service|@Repository/.test(allJavaText) ||
    /spring-boot/i.test(combinedBuild);

  const inspection: SpringBootInspection = {
    detected: isSpring || javaFiles.length > 0,
    classAndInterfaceDesign: [],
    dependencyInjection: [],
    layerSeparation: [],
    restApiDesign: [],
    entityAndDtoDesign: [],
    databaseRelationships: [],
    transactionManagement: [],
    exceptionHandling: [],
    validationSignals: [],
    testingSignals: [],
    solidObservations: [],
  };

  if (!inspection.detected) {
    return { springBoot: inspection, frameworks: [] };
  }

  const frameworks: string[] = [];
  if (isSpring) frameworks.push('Spring Boot');
  if (/jakarta\.persistence|javax\.persistence|@Entity/.test(allJavaText)) frameworks.push('JPA / Hibernate');

  const interfaceCount = (allJavaText.match(/\binterface\s+[A-Z]\w*/g) || []).length;
  const recordCount = (allJavaText.match(/\brecord\s+[A-Z]\w*/g) || []).length;
  const classCount = (allJavaText.match(/\bclass\s+[A-Z]\w*/g) || []).length;
  inspection.classAndInterfaceDesign.push(
    `Observed ${classCount} class(es), ${interfaceCount} interface(s), and ${recordCount} Java record(s).`,
  );

  const fieldAutowired = (allJavaText.match(/@Autowired\s+(?:private|protected|public)?\s*\w+/g) || []).length;
  const constructorInjected = (allJavaText.match(/private\s+final\s+[A-Z]\w*\s+\w+/g) || []).length;
  if (constructorInjected > 0) {
    inspection.dependencyInjection.push(
      `Constructor-style injection signal detected (${constructorInjected} private final field(s) observed).`,
    );
  }
  if (fieldAutowired > 0) {
    inspection.dependencyInjection.push(
      `Field injection (@Autowired on fields) detected ${fieldAutowired} time(s); constructor injection improves testability.`,
    );
  }

  const hasController = /@RestController|@Controller/.test(allJavaText);
  const hasService = /@Service/.test(allJavaText);
  const hasRepo = /@Repository|JpaRepository|CrudRepository/.test(allJavaText);
  const layers = [hasController && 'Controller', hasService && 'Service', hasRepo && 'Repository'].filter(Boolean);
  if (layers.length > 0) {
    inspection.layerSeparation.push(`Detected layers: ${layers.join(' → ')}.`);
  }

  const mappings = allJavaText.match(/@(GetMapping|PostMapping|PutMapping|DeleteMapping|PatchMapping|RequestMapping)\b/g) || [];
  if (mappings.length > 0) {
    inspection.restApiDesign.push(`Observed ${mappings.length} REST mapping annotation(s).`);
  }
  if (/ResponseEntity</.test(allJavaText)) {
    inspection.restApiDesign.push('Uses ResponseEntity for explicit HTTP status and response control.');
  }

  if (/@Entity\b/.test(allJavaText)) inspection.entityAndDtoDesign.push('JPA @Entity definitions detected.');
  if (/(Dto|DTO|Request|Response)\b/.test(allJavaText)) {
    inspection.entityAndDtoDesign.push('Dedicated DTO / Request / Response type naming observed.');
  }

  const rels = allJavaText.match(/@(OneToMany|ManyToOne|ManyToMany|OneToOne|JoinColumn)\b/g) || [];
  if (rels.length > 0) {
    inspection.databaseRelationships.push(`Observed ${rels.length} relational mapping annotation(s).`);
  }

  if (/@Transactional\b/.test(allJavaText)) {
    inspection.transactionManagement.push('Explicit @Transactional boundary annotation(s) observed.');
  } else if (hasService && hasRepo) {
    inspection.transactionManagement.push('No @Transactional annotation observed in inspected files.');
  }

  if (/@RestControllerAdvice|@ControllerAdvice|@ExceptionHandler/.test(allJavaText)) {
    inspection.exceptionHandling.push('Centralized exception handling (@ControllerAdvice / @ExceptionHandler) detected.');
  }
  if (/catch\s*\(\s*Exception\s+\w+\s*\)\s*\{\s*\}/.test(allJavaText)) {
    inspection.exceptionHandling.push('Empty broad catch (Exception) block detected.');
  }

  if (/@Valid\b|@Validated\b|@NotNull|@NotBlank|@Size|@Email/.test(allJavaText)) {
    inspection.validationSignals.push('Bean Validation annotations (@Valid / constraints) observed.');
  }

  const junitTests = javaFiles.filter((f) => f.isTest && /@Test\b|Mockito|assertEquals|assertThat|MockMvc/.test(f.content));
  if (junitTests.length > 0) {
    inspection.testingSignals.push(`${junitTests.length} Java test file(s) using JUnit/Mockito/MockMvc assertions detected.`);
  }

  if (interfaceCount > 0 && constructorInjected > 0) {
    inspection.solidObservations.push('Interfaces combined with final injected dependencies align with DIP.');
  }
  if (hasController && hasService && hasRepo) {
    inspection.solidObservations.push('Separation across Controller, Service, and Repository aligns with SRP.');
  }

  return { springBoot: inspection, frameworks };
}

function detectOtherFrameworks(files: AnalyzedSourceFile[]): string[] {
  const names = new Set<string>();
  const joined = files.map((f) => f.content).join('\n');
  if (/from ['"]react['"]|import React/.test(joined)) names.add('React');
  if (/from ['"]express['"]|require\(['"]express['"]\)/.test(joined)) names.add('Express.js');
  if (/from ['"]next\//.test(joined)) names.add('Next.js');
  if (/from fastapi import|FastAPI\(/.test(joined)) names.add('FastAPI');
  if (/from django|django\.db/.test(joined)) names.add('Django');
  if (/from flask import|Flask\(/.test(joined)) names.add('Flask');
  if (/drizzle-orm/.test(joined)) names.add('Drizzle ORM');
  if (/prisma/i.test(joined)) names.add('Prisma');
  if (/gin\.Default\(|net\/http/.test(joined)) names.add('Go HTTP/Gin');
  if (/pytest|vitest|jest|node:test/.test(joined)) names.add('Automated Testing');
  return Array.from(names);
}

export function analyzeSourceFilesStatically(
  rawFiles: { path: string; content: string }[],
  skippedInitial = 0,
): StaticAnalysisResult {
  const files: AnalyzedSourceFile[] = [];
  const exposedSecrets: ExposedSecretWarning[] = [];
  let secretsRedactedCount = 0;
  let skippedFileCount = skippedInitial;
  let totalAnalyzedBytes = 0;

  for (const raw of rawFiles) {
    if (shouldExcludeRepoPath(raw.path)) {
      skippedFileCount += 1;
      continue;
    }
    const rawBytes = Buffer.byteLength(raw.content, 'utf8');
    if (rawBytes === 0 || rawBytes > CODE_INTEL_LIMITS.maxSingleFileBytes) {
      skippedFileCount += 1;
      continue;
    }
    if (files.length >= CODE_INTEL_LIMITS.maxFilesAnalyzed || totalAnalyzedBytes + rawBytes > CODE_INTEL_LIMITS.maxTotalAnalyzedBytes) {
      skippedFileCount += 1;
      continue;
    }

    const { redactedContent, warnings, redactionCount } = scanAndRedactSecrets(raw.path, raw.content);
    exposedSecrets.push(...warnings);
    secretsRedactedCount += redactionCount;

    const language = detectLanguageFromPath(raw.path);
    files.push({
      path: raw.path.replace(/\\/g, '/').replace(/^\/+/, ''),
      language,
      content: redactedContent,
      lineCount: redactedContent.split(/\r?\n/).length,
      isTest: isTestFilePath(raw.path),
    });
    totalAnalyzedBytes += Buffer.byteLength(redactedContent, 'utf8');
  }

  const langCounts = new Map<string, number>();
  for (const f of files) {
    if (['Markdown', 'JSON', 'YAML', 'XML', 'Properties', 'Other'].includes(f.language)) continue;
    langCounts.set(f.language, (langCounts.get(f.language) ?? 0) + 1);
  }
  const languages = Array.from(langCounts.entries())
    .map(([language, fileCount]) => ({ language, fileCount }))
    .sort((a, b) => b.fileCount - a.fileCount);

  const primaryLanguage = languages[0]?.language || (files[0]?.language ?? 'Unknown');
  const testFileCount = files.filter((f) => f.isTest).length;
  const sourceFileCount = files.filter((f) => !f.isTest && !['Markdown', 'JSON', 'YAML', 'Properties'].includes(f.language)).length;
  const duplicateBlockCount = detectDuplicateBlocks(files);
  const readmePresent = files.some((f) => f.path.toLowerCase().endsWith('readme.md'));
  const ciConfigPresent = rawFiles.some((f) => f.path.toLowerCase().includes('.github/workflows/'));

  const complexitySignals: string[] = [];
  const errorHandlingSignals: string[] = [];
  const securityPatternSignals: string[] = [];

  for (const f of files) {
    if (f.isTest || ['Markdown', 'JSON', 'YAML', 'XML'].includes(f.language)) continue;

    // Nested loop heuristic
    if (/for\s*\([^)]*\)\s*\{[\s\S]{0,280}for\s*\([^)]*\)/.test(f.content) || /for\s+\w+\s+in\s+.+:[\s\S]{0,180}\n\s+for\s+\w+\s+in\s+/.test(f.content)) {
      complexitySignals.push(`${f.path}: Nested loop structure observed — inspect input bounds for O(n²) scaling.`);
    }
    if (/Map<|new Map\(|new Set\(|HashMap<|HashSet<|\bdict\(|\bset\(/.test(f.content)) {
      complexitySignals.push(`${f.path}: Hash-based lookup structure (Map/Set/HashMap) observed for O(1) average access.`);
    }
    if (/try\s*\{/.test(f.content) && /catch\s*\(/.test(f.content)) {
      errorHandlingSignals.push(`${f.path}: Structured try/catch error handling observed.`);
    }
    if (/except\s+Exception\s*:/.test(f.content) || /catch\s*\([^)]*\)\s*\{\s*\}/.test(f.content)) {
      errorHandlingSignals.push(`${f.path}: Broad or empty exception handler observed — verify errors are logged or handled safely.`);
    }
    if (/\beval\s*\(|dangerouslySetInnerHTML|innerHTML\s*=|exec\s*\(|shell\s*:\s*true/.test(f.content)) {
      securityPatternSignals.push(`${f.path}: Potentially unsafe dynamic execution or raw HTML sink observed — review sanitization.`);
    }
    if (/SELECT\s+.*\$\{|SELECT\s+.*"\s*\+\s*\w+|SELECT\s+.*'\s*\+\s*\w+/i.test(f.content)) {
      securityPatternSignals.push(`${f.path}: Possible SQL string concatenation observed — verify parameterized queries are used.`);
    }
    if (/zod|@Valid|Joi\.|yup\.|pydantic|BaseModel/i.test(f.content)) {
      securityPatternSignals.push(`${f.path}: Input schema validation observed.`);
    }
  }

  const { springBoot, frameworks: javaFrameworks } = inspectJavaSpringBoot(files);
  const otherFrameworks = detectOtherFrameworks(files);
  const detectedFrameworks = Array.from(new Set([...javaFrameworks, ...otherFrameworks]));

  return {
    files,
    primaryLanguage,
    detectedFrameworks,
    exposedSecrets,
    secretsRedactedCount,
    staticMetrics: {
      languages,
      analyzedFileCount: files.length,
      skippedFileCount,
      totalAnalyzedBytes,
      testFileCount,
      sourceFileCount,
      duplicateBlockCount,
      readmePresent,
      ciConfigPresent,
      complexitySignals: complexitySignals.slice(0, 12),
      errorHandlingSignals: errorHandlingSignals.slice(0, 12),
      securityPatternSignals: securityPatternSignals.slice(0, 12),
      nonTalentDisclaimer:
        'Lines of code, commit counts, star counts, language popularity, and commit frequency are intentionally excluded as talent metrics. Assessments reflect observed code quality and engineering signals only.',
      springBoot,
    },
  };
}
