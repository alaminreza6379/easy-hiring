import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import AdmZip from 'adm-zip';
import { scanAndRedactSecrets } from '../../server/services/codeIntel/secretScanner.ts';
import {
  analyzeSourceFilesStatically,
  detectLanguageFromPath,
  isTestFilePath,
  shouldExcludeRepoPath,
} from '../../server/services/codeIntel/staticAnalyzer.ts';
import {
  extractFilesFromZipBuffer,
  parseGithubRepoUrl,
} from '../../server/services/codeIntel/repoFetcher.ts';
import { buildTalentEvidenceGraph } from '../../server/services/codeIntel/evidenceGraph.ts';
import {
  consumeGithubOAuthState,
  createGithubOAuthState,
} from '../../server/services/codeIntel/githubOAuth.ts';

describe('Secret scanner & redaction', () => {
  it('redacts AWS keys, GitHub tokens, DB URLs, private keys, and hardcoded secrets without leaking values', () => {
    const sample = [
      'const awsKey = "AKIAIOSFODNN7EXAMPLE";',
      'const gh = "ghp_1234567890abcdefghijklmnopqrstuvwxyz";',
      'const db = "postgresql://admin:supersecretpw@db.example.com:5432/app";',
      'const password = "mySuperSecretPassword123";',
      '-----BEGIN RSA PRIVATE KEY-----',
      'MIIEowIBAAKCAQEA',
      '-----END RSA PRIVATE KEY-----',
    ].join('\n');

    const result = scanAndRedactSecrets('src/config.ts', sample);
    assert.ok(result.redactionCount >= 5, `expected >=5 redactions, got ${result.redactionCount}`);
    assert.equal(result.redactedContent.includes('AKIAIOSFODNN7EXAMPLE'), false);
    assert.equal(result.redactedContent.includes('ghp_1234567890'), false);
    assert.equal(result.redactedContent.includes('supersecretpw'), false);
    assert.equal(result.redactedContent.includes('mySuperSecretPassword123'), false);
    assert.equal(result.redactedContent.includes('MIIEowIBAAKCAQEA'), false);
    assert.ok(result.warnings.length >= 4);
    for (const w of result.warnings) {
      assert.equal(w.actionTaken, 'redacted_before_storage_and_ai');
      assert.equal(JSON.stringify(w).includes('supersecretpw'), false);
    }
  });

  it('ignores safe placeholder/env assignments', () => {
    const clean = 'const apiKey = "process.env.API_KEY";\nconst other = "hello world";\n';
    const result = scanAndRedactSecrets('src/safe.ts', clean);
    assert.equal(result.redactionCount, 0);
    assert.equal(result.warnings.length, 0);
  });
});

describe('Static analyzer & Spring Boot inspection', () => {
  it('excludes dependencies, binaries, lockfiles, and detects languages/tests', () => {
    assert.equal(shouldExcludeRepoPath('node_modules/lodash/index.js'), true);
    assert.equal(shouldExcludeRepoPath('dist/bundle.js'), true);
    assert.equal(shouldExcludeRepoPath('package-lock.json'), true);
    assert.equal(shouldExcludeRepoPath('assets/logo.png'), true);
    assert.equal(shouldExcludeRepoPath('src/main/java/com/acme/OrderService.java'), false);

    assert.equal(detectLanguageFromPath('OrderController.java'), 'Java');
    assert.equal(detectLanguageFromPath('service.ts'), 'TypeScript');
    assert.equal(detectLanguageFromPath('worker.py'), 'Python');
    assert.equal(isTestFilePath('src/test/java/OrderServiceTest.java'), true);
    assert.equal(isTestFilePath('src/main/java/OrderService.java'), false);
  });

  it('detects Java/Spring Boot layering, DI, @Transactional, @Valid, and JUnit tests', () => {
    const files = [
      {
        path: 'src/main/java/com/acme/OrderController.java',
        content: `
          @RestController
          @RequestMapping("/api/orders")
          public class OrderController {
            private final OrderService service;
            public OrderController(OrderService service) { this.service = service; }
            @PostMapping
            public ResponseEntity<OrderDto> create(@Valid @RequestBody OrderRequest req) {
              return ResponseEntity.ok(service.create(req));
            }
          }
        `,
      },
      {
        path: 'src/main/java/com/acme/OrderService.java',
        content: `
          @Service
          public class OrderService {
            private final OrderRepository repo;
            public OrderService(OrderRepository repo) { this.repo = repo; }
            @Transactional
            public OrderDto create(OrderRequest req) {
              try {
                return new OrderDto(repo.save(new OrderEntity()));
              } catch (RuntimeException ex) {
                throw new IllegalStateException("Order failed", ex);
              }
            }
          }
        `,
      },
      {
        path: 'src/main/java/com/acme/OrderRepository.java',
        content: `
          @Repository
          public interface OrderRepository extends JpaRepository<OrderEntity, Long> {}
        `,
      },
      {
        path: 'src/main/java/com/acme/GlobalExceptionHandler.java',
        content: `
          @RestControllerAdvice
          public class GlobalExceptionHandler {
            @ExceptionHandler(IllegalStateException.class)
            public ResponseEntity<String> handle(IllegalStateException ex) {
              return ResponseEntity.badRequest().body(ex.getMessage());
            }
          }
        `,
      },
      {
        path: 'src/main/java/com/acme/OrderEntity.java',
        content: `
          @Entity
          public class OrderEntity {
            @OneToMany
            private List<ItemEntity> items;
          }
        `,
      },
      {
        path: 'src/test/java/com/acme/OrderServiceTest.java',
        content: `
          @SpringBootTest
          class OrderServiceTest {
            @Mock OrderRepository repo;
            @Test void createsOrder() {}
          }
        `,
      },
      {
        path: 'README.md',
        content: '# Order Service\nSpring Boot microservice.',
      },
    ];

    const res = analyzeSourceFilesStatically(files);
    assert.equal(res.primaryLanguage, 'Java');
    assert.equal(res.staticMetrics.springBoot.detected, true);
    assert.equal(res.staticMetrics.testFileCount, 1);
    assert.equal(res.staticMetrics.readmePresent, true);
    assert.ok(res.staticMetrics.springBoot.dependencyInjection.length > 0);
    assert.ok(res.staticMetrics.springBoot.layerSeparation.length > 0);
    assert.ok(res.staticMetrics.springBoot.transactionManagement.length > 0);
    assert.ok(res.staticMetrics.springBoot.exceptionHandling.length > 0);
    assert.ok(res.staticMetrics.springBoot.validationSignals.length > 0);
    assert.ok(res.staticMetrics.springBoot.testingSignals.length > 0);
  });
});

describe('GitHub URL SSRF allowlist & ZIP zip-slip defense', () => {
  it('accepts valid HTTPS github.com URLs and rejects SSRF attempts', () => {
    const valid = parseGithubRepoUrl('https://github.com/spring-projects/spring-petclinic');
    assert.deepEqual(valid, {
      owner: 'spring-projects',
      repo: 'spring-petclinic',
      canonicalUrl: 'https://github.com/spring-projects/spring-petclinic',
    });

    assert.equal(parseGithubRepoUrl('http://github.com/owner/repo'), null);
    assert.equal(parseGithubRepoUrl('https://evil.com/owner/repo'), null);
    assert.equal(parseGithubRepoUrl('https://127.0.0.1/owner/repo'), null);
    assert.equal(parseGithubRepoUrl('https://github.com:8443/owner/repo'), null);
    assert.equal(parseGithubRepoUrl('https://github.com/owner/..'), null);
  });

  it('extracts safe source files from ZIP while blocking zip-slip traversal and binaries', () => {
    const zip = new AdmZip();
    zip.addFile('src/index.ts', Buffer.from('export const ok = true;\n', 'utf8'));
    zip.addFile('evil.txt', Buffer.from('root:x:0:0', 'utf8'));
    const evilEntry = zip.getEntry('evil.txt');
    if (evilEntry) evilEntry.entryName = '../etc/passwd';
    zip.addFile('node_modules/pkg/index.js', Buffer.from('module.exports = {};', 'utf8'));
    zip.addFile('image.bin', Buffer.from([0x00, 0x01, 0x02, 0x03]));

    const extracted = extractFilesFromZipBuffer(zip.toBuffer());
    assert.equal(extracted.files.length, 1);
    assert.equal(extracted.files[0].path, 'src/index.ts');
    assert.ok(extracted.skippedCount >= 3);
  });
});

describe('Talent Evidence Graph builder', () => {
  it('connects A/B/C/D/E honestly without equating missing evidence with lack of ability', () => {
    const links = buildTalentEvidenceGraph({
      criteria: [
        { id: 'c1', name: 'Spring Boot', category: 'required_skill', description: 'REST services & DI', weight: 60, essential: true },
        { id: 'c2', name: 'Kubernetes', category: 'preferred_skill', description: 'Container orchestration', weight: 40, essential: false },
      ],
      resumeEvaluation: {
        summary: 'Strong Java backend profile',
        recommendation: 'strong_potential_match',
        recommendationExplanation: 'Evidenced Spring Boot',
        strengths: ['Spring Boot microservices'],
        missingEvidence: ['Kubernetes'],
        uncertainties: [],
        scoredWeightTotal: 100,
        unclearWeightTotal: 0,
        evidenceMatchScore: 60,
        evidenceCoverage: 100,
        criterionEvaluations: [
          {
            criterionId: 'c1',
            criterionName: 'Spring Boot',
            criterionCategory: 'required_skill',
            weight: 60,
            essential: true,
            status: 'strong_evidence',
            evidenceExcerpt: 'Built 5 Spring Boot REST APIs',
            evidenceSource: 'Experience',
            evidenceVerified: true,
            explanation: 'Direct experience listed.',
            uncertainty: null,
          },
        ],
      },
      resumeTechnicalSkills: ['Java', 'Spring Boot'],
      codeSubmissions: [
        {
          id: 'sub-1',
          repoName: 'acme/orders-api',
          repoUrl: 'https://github.com/acme/orders-api',
          primaryLanguage: 'Java',
          detectedFrameworks: ['Spring Boot'],
          findings: [
            {
              id: 'f1',
              category: 'architecture',
              kind: 'strength',
              repoName: 'acme/orders-api',
              filePath: 'OrderService.java',
              lineRange: '1-25',
              snippet: '@Service public class OrderService {}',
              observedImplementation: 'Clean Spring Boot service layering',
              whyGoodOrProblematic: 'Supports testability',
              engineeringPrinciple: 'Separation of Concerns',
              suggestedImprovement: 'Add retry boundary',
              confidence: 'high',
              factType: 'observed_fact',
              sourceVerified: true,
            },
          ],
        },
      ],
      practicalSubmissions: [],
      assessmentResults: [],
      codeUnderstandings: [],
      recruiterNotes: [],
      jobCandidateId: 'jc-1',
    });

    assert.equal(links.length, 2);
    const springLink = links.find((l) => l.criterionId === 'c1')!;
    const k8sLink = links.find((l) => l.criterionId === 'c2')!;

    assert.equal(springLink.evidenceLevel, 'strong');
    assert.ok(springLink.jobRequirement.includes('Spring Boot'));
    assert.ok(springLink.resumeClaim.includes('Spring Boot'));
    assert.ok(springLink.submittedWorkEvidence.includes('acme/orders-api'));
    assert.ok(springLink.unverifiedGap.includes('not assumed as lack of ability'));

    assert.equal(k8sLink.evidenceLevel, 'none');
    assert.ok(k8sLink.unverifiedGap.includes('not assumed as lack of ability'));
  });
});

describe('GitHub OAuth state & browser-bound nonce verification', () => {
  it('accepts valid state+nonce once, rejects replay, and rejects tampered nonce', () => {
    const { state, nonce } = createGithubOAuthState(true);
    const first = consumeGithubOAuthState(state, nonce);
    assert.equal(first.valid, true);
    assert.equal(first.includePrivate, true);

    // Replay must fail (single-use)
    const replay = consumeGithubOAuthState(state, nonce);
    assert.equal(replay.valid, false);

    // Tampered nonce must fail
    const second = createGithubOAuthState(false);
    const tampered = consumeGithubOAuthState(second.state, 'wrong-nonce');
    assert.equal(tampered.valid, false);
  });
});
