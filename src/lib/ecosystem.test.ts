import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateApplicantProfileCompletion,
  checkDomainMatchesWebsite,
  countProjectsWithNotes,
  getApplicantProfileMissingFields,
  validateCorporateEmail,
} from './ecosystem.ts';
import { buildFullApplicantDossierText } from '../../server/services/applicantScreeningBridge.ts';
import {
  hashOtpCode,
  hashPassword,
  signSessionToken,
  verifyOtpCode,
  verifyPassword,
  verifySessionToken,
} from '../../server/services/security/cryptoAuth.ts';

describe('validateCorporateEmail', () => {
  it('rejects common public email providers', () => {
    for (const email of [
      'hr@gmail.com',
      'recruiter@yahoo.com',
      'talent@outlook.com',
      'hiring@hotmail.com',
      'team@icloud.com',
      'ops@protonmail.com',
    ]) {
      const res = validateCorporateEmail(email);
      assert.equal(res.valid, false, `Expected ${email} to be rejected`);
      assert.ok(res.reason);
    }
  });

  it('respects extra configured blocklist domains', () => {
    const res = validateCorporateEmail('alice@disposable.example', ['disposable.example']);
    assert.equal(res.valid, false);
  });

  it('accepts custom corporate domains', () => {
    const res = validateCorporateEmail('talent@northstarlabs.io');
    assert.equal(res.valid, true);
    assert.equal(res.domain, 'northstarlabs.io');
  });

  it('rejects malformed email strings', () => {
    assert.equal(validateCorporateEmail('not-an-email').valid, false);
  });
});

describe('checkDomainMatchesWebsite', () => {
  it('matches exact domain and subdomains', () => {
    assert.equal(checkDomainMatchesWebsite('acme.io', 'https://www.acme.io'), true);
    assert.equal(checkDomainMatchesWebsite('acme.io', 'https://careers.acme.io/jobs'), true);
    assert.equal(checkDomainMatchesWebsite('hr.acme.io', 'acme.io'), true);
  });

  it('rejects mismatched domains', () => {
    assert.equal(checkDomainMatchesWebsite('acme.io', 'https://othercompany.com'), false);
    assert.equal(checkDomainMatchesWebsite('acme.io', 'not-a-url'), false);
  });
});

describe('calculateApplicantProfileCompletion', () => {
  it('returns 0 for empty profile and 100 for complete profile', () => {
    assert.equal(
      calculateApplicantProfileCompletion({
        educationCount: 0,
        skillsCount: 0,
        projectsCount: 0,
        githubConnected: false,
      }),
      0,
    );

    assert.equal(
      calculateApplicantProfileCompletion({
        fullName: 'Ada Lovelace',
        phone: '+15550100',
        summary: 'Backend engineer focused on distributed systems.',
        discipline: 'Software Engineering',
        college: 'MIT',
        resumeFilename: 'ada.pdf',
        educationCount: 1,
        skillsCount: 4,
        projectsCount: 2,
        githubConnected: true,
      }),
      100,
    );
  });

  it('reports missing fields and requires a project with a brief note even when GitHub is connected', () => {
    const githubOnly = getApplicantProfileMissingFields({
      fullName: 'Alex',
      phone: '+919000000001',
      summary: 'Full-stack engineer.',
      discipline: 'Software Engineering',
      college: 'IIT',
      resumeFilename: 'alex.pdf',
      educationCount: 1,
      skillsCount: 2,
      projectsCount: 0,
      projectsWithDescriptionCount: 0,
      githubConnected: true,
    });
    assert.equal(githubOnly.isComplete, false);
    assert.equal(githubOnly.completion, 88);
    assert.equal(githubOnly.missingFields.length, 1);
    assert.ok(githubOnly.missingFields[0].toLowerCase().includes('project'));

    assert.equal(
      countProjectsWithNotes([
        { description: 'Too short' },
        { description: 'Built an event-driven order service with PostgreSQL and Kafka.' },
      ]),
      1,
    );

    const complete = getApplicantProfileMissingFields({
      fullName: 'Alex',
      phone: '+919000000001',
      summary: 'Full-stack engineer.',
      discipline: 'Software Engineering',
      college: 'IIT',
      resumeFilename: 'alex.pdf',
      educationCount: 0,
      skillsCount: 1,
      projectsCount: 1,
      projectsWithDescriptionCount: 1,
      githubConnected: false,
    });
    assert.equal(complete.isComplete, true);
    assert.equal(complete.completion, 100);
    assert.deepEqual(complete.missingFields, []);
  });

  it('builds a full applicant dossier containing project notes and full resume text', () => {
    const text = buildFullApplicantDossierText({
      headline: 'Backend Developer',
      summary: 'Builds resilient APIs.',
      discipline: 'Software Engineering',
      college: 'MIT',
      coverNote: 'Excited about distributed systems.',
      resumeExtractedText: 'Senior Intern at Acme — reduced API latency by 40%.',
      skills: [{ skillName: 'Node.js', proficiency: 'Advanced' }],
      education: [{ institution: 'MIT', degree: 'B.Tech', discipline: 'CS', graduationYear: 2026 }],
      projects: [
        {
          title: 'Rate Limiter',
          description: 'Designed a distributed Redis token-bucket rate limiter handling 10k req/s.',
          technologies: ['Node.js', 'Redis'],
        },
      ],
    });
    assert.ok(text.includes('PREVIOUSLY MADE PROJECTS & WORK NOTES'));
    assert.ok(text.includes('Rate Limiter'));
    assert.ok(text.includes('distributed Redis token-bucket'));
    assert.ok(text.includes('FULL UPLOADED RESUME TEXT'));
    assert.ok(text.includes('reduced API latency by 40%'));
  });
});

describe('cryptoAuth', () => {
  it('hashes and verifies passwords with scrypt', () => {
    const hash = hashPassword('Str0ng!Pass#2026');
    assert.notEqual(hash, 'Str0ng!Pass#2026');
    assert.equal(verifyPassword('Str0ng!Pass#2026', hash), true);
    assert.equal(verifyPassword('wrong-password', hash), false);
  });

  it('hashes and verifies OTP codes with salt', () => {
    const salt = 'test-salt-1234';
    const otpHash = hashOtpCode('482910', salt);
    assert.ok(!otpHash.includes('482910'));
    assert.equal(verifyOtpCode('482910', salt, otpHash), true);
    assert.equal(verifyOtpCode('000000', salt, otpHash), false);
    assert.equal(verifyOtpCode('482910', 'wrong-salt', otpHash), false);
  });

  it('signs and verifies HMAC session tokens and rejects tampered tokens', () => {
    const token = signSessionToken(
      {
        sub: 'user-123',
        email: 'alice@northstarlabs.io',
        primaryRole: 'COMPANY_ADMIN',
        portal: 'company',
      },
      1,
    );
    assert.ok(token.startsWith('eh1.'));
    const payload = verifySessionToken(token);
    assert.equal(payload?.sub, 'user-123');
    assert.equal(payload?.portal, 'company');
    assert.equal(payload?.primaryRole, 'COMPANY_ADMIN');

    const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`;
    assert.equal(verifySessionToken(tampered), null);
  });
});
