import type { ExposedSecretWarning } from '../../../src/db/schema.ts';

interface SecretRule {
  name: string;
  pattern: RegExp;
  replacement: string;
}

const SECRET_RULES: SecretRule[] = [
  {
    name: 'Private Key Block',
    pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g,
    replacement: '[REDACTED_PRIVATE_KEY]',
  },
  {
    name: 'AWS Access Key ID',
    pattern: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g,
    replacement: '[REDACTED_AWS_KEY]',
  },
  {
    name: 'GitHub Token',
    pattern: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{30,}\b/g,
    replacement: '[REDACTED_GITHUB_TOKEN]',
  },
  {
    name: 'GitHub Fine-Grained Token',
    pattern: /\bgithub_pat_[A-Za-z0-9_]{40,}\b/g,
    replacement: '[REDACTED_GITHUB_PAT]',
  },
  {
    name: 'Google API Key',
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    replacement: '[REDACTED_GOOGLE_API_KEY]',
  },
  {
    name: 'OpenAI / Generic sk- API Key',
    pattern: /\bsk-[A-Za-z0-9_-]{24,}\b/g,
    replacement: '[REDACTED_API_KEY]',
  },
  {
    name: 'Database Connection String with Password',
    pattern: /\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?):\/\/[^:\s/]+:[^@\s]+@[^\s"'`]+/gi,
    replacement: '[REDACTED_DATABASE_URL]',
  },
  {
    name: 'Slack Token',
    pattern: /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/g,
    replacement: '[REDACTED_SLACK_TOKEN]',
  },
  {
    name: 'Hardcoded Secret Assignment',
    pattern: /((?:api[_-]?key|secret[_-]?key|client[_-]?secret|access[_-]?token|password|passwd|jwt[_-]?secret)\s*[:=]\s*["'])(?!REDACTED|\$\{|process\.env|YOUR_|EXAMPLE|CHANGE_ME|test|dummy|mock)([^"'\n]{12,})(["'])/gi,
    replacement: '$1[REDACTED_SECRET]$3',
  },
];

export function scanAndRedactSecrets(
  filePath: string,
  rawContent: string,
): { redactedContent: string; warnings: ExposedSecretWarning[]; redactionCount: number } {
  const warnings: ExposedSecretWarning[] = [];
  let redactionCount = 0;

  // Record line numbers first without storing the matched secret text
  const lines = rawContent.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    for (const rule of SECRET_RULES) {
      if (rule.name === 'Private Key Block') {
        if (/-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/.test(line)) {
          warnings.push({
            filePath,
            lineNumber: idx + 1,
            ruleName: rule.name,
            actionTaken: 'redacted_before_storage_and_ai',
          });
        }
        continue;
      }
      const perLine = new RegExp(rule.pattern.source, rule.pattern.flags.replace('g', ''));
      if (perLine.test(line)) {
        warnings.push({
          filePath,
          lineNumber: idx + 1,
          ruleName: rule.name,
          actionTaken: 'redacted_before_storage_and_ai',
        });
      }
    }
  }

  let redactedContent = rawContent;
  for (const rule of SECRET_RULES) {
    const matches = redactedContent.match(rule.pattern);
    if (matches && matches.length > 0) {
      redactionCount += matches.length;
      redactedContent = redactedContent.replace(rule.pattern, rule.replacement);
    }
  }

  return { redactedContent, warnings, redactionCount };
}
