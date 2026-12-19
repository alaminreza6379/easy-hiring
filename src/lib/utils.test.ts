import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateResumeBuffer } from '../../server/services/resumes/resumeStorage.ts';
import { hasPermission } from './constants.ts';
import { buildCsv, escapeCsvCell, getInitials, validateSafeUrl } from './csv.ts';
import { DEFAULT_PLATFORM_CATALOG, recommendPlatforms, type PlatformRecord } from './platforms.ts';

function makeCatalog(): PlatformRecord[] {
  return DEFAULT_PLATFORM_CATALOG.map((item, idx) => ({ ...item, id: `plat-${idx + 1}` }));
}

describe('escapeCsvCell & buildCsv', () => {
  it('neutralizes spreadsheet formula injection characters', () => {
    assert.equal(escapeCsvCell('=cmd|"/C calc"!A0'), '"\'=cmd|""/C calc""!A0"');
    assert.equal(escapeCsvCell('+SUM(A1:A2)'), "'+SUM(A1:A2)");
    assert.equal(escapeCsvCell('-100'), "'-100");
    assert.equal(escapeCsvCell('@IMPORTXML()'), "'@IMPORTXML()");
  });

  it('quotes cells with commas, quotes, or newlines', () => {
    assert.equal(escapeCsvCell('San Francisco, CA'), '"San Francisco, CA"');
    assert.equal(escapeCsvCell('Said "hello"'), '"Said ""hello"""');
    assert.equal(escapeCsvCell(null), '');
  });

  it('builds CRLF-separated CSV output', () => {
    const csv = buildCsv(['Name', 'Score'], [['Aarav, Patel', 88]]);
    assert.equal(csv, 'Name,Score\r\n"Aarav, Patel",88');
  });
});

describe('validateSafeUrl & getInitials', () => {
  it('allows only http and https URLs', () => {
    assert.equal(validateSafeUrl('https://www.linkedin.com/jobs/'), 'https://www.linkedin.com/jobs/');
    assert.equal(validateSafeUrl('http://example.com'), 'http://example.com/');
    assert.equal(validateSafeUrl('javascript:alert(1)'), null);
    assert.equal(validateSafeUrl('data:text/html,<h1>Hi</h1>'), null);
    assert.equal(validateSafeUrl('not a url'), null);
  });

  it('derives readable initials for avatars', () => {
    assert.equal(getInitials('Priya Nair'), 'PN');
    assert.equal(getInitials('Elena'), 'EL');
    assert.equal(getInitials(''), '?');
  });
});

describe('recommendPlatforms', () => {
  it('prioritizes India-specific tech boards for Senior Backend Engineering in India', () => {
    const catalog = makeCatalog();
    const recs = recommendPlatforms(catalog, {
      country: 'India',
      department: 'Engineering',
      seniority: 'Senior',
      workArrangement: 'Remote',
      companyType: 'Startup',
      isTechnical: true,
    });

    assert.ok(recs.length >= 3);
    const names = recs.map((r) => r.platform.name);
    assert.ok(names.includes('Instahyre'));
    assert.ok(names.includes('LinkedIn'));
    assert.ok(names.includes('Naukri'));
    assert.ok(recs[0].reasons.length > 0);
  });

  it('excludes inactive platforms from recommendations', () => {
    const catalog = makeCatalog().map((p) => (p.name === 'Naukri' ? { ...p, active: false } : p));
    const recs = recommendPlatforms(catalog, {
      country: 'India',
      department: 'Engineering',
      seniority: 'Senior',
    });
    assert.ok(!recs.some((r) => r.platform.name === 'Naukri'));
  });

  it('returns advantages, limitations, pricingNote, and prioritizes free/low-budget options when requested', () => {
    const legacyCatalog = makeCatalog().map((p) => ({
      id: p.id,
      name: p.name,
      officialUrl: p.officialUrl,
      description: p.description,
      supportedMarkets: p.supportedMarkets,
      supportedCategories: p.supportedCategories,
      seniorityLevels: p.seniorityLevels,
      companyTypes: p.companyTypes,
      suggestedFormat: p.suggestedFormat,
      audienceDescription: p.audienceDescription,
      integrationStatus: p.integrationStatus,
      active: p.active,
    }));

    const recs = recommendPlatforms(legacyCatalog, {
      country: 'United States',
      department: 'Engineering',
      seniority: 'Senior',
      workArrangement: 'Remote',
      companyType: 'Startup',
      employmentType: 'Contract',
      budget: 'free_low',
      isTechnical: true,
    });

    assert.ok(recs.length >= 2);
    for (const rec of recs) {
      assert.ok(rec.advantages.length > 0);
      assert.ok(rec.limitations.length > 0);
      assert.ok(rec.pricingNote.length > 0);
    }
    const freeTopNames = recs.slice(0, 3).map((r) => r.platform.name);
    assert.ok(
      freeTopNames.includes('Company Career Website') || freeTopNames.includes('Hacker News / Niche Communities'),
    );
    assert.ok(recs.some((r) => r.reasons.some((reason) => reason.includes('Contract'))));
  });
});

describe('hasPermission RBAC matrix', () => {
  it('grants workspace management and deletion only to OWNER and ADMIN', () => {
    assert.equal(hasPermission('OWNER', 'canManageWorkspace'), true);
    assert.equal(hasPermission('ADMIN', 'canManageTeam'), true);
    assert.equal(hasPermission('RECRUITER', 'canManageTeam'), false);
    assert.equal(hasPermission('RECRUITER', 'canDeleteCandidates'), false);
    assert.equal(hasPermission('RECRUITER', 'canRunScreening'), true);
  });

  it('restricts hiring managers and reviewers to appropriate review actions', () => {
    assert.equal(hasPermission('HIRING_MANAGER', 'canChangePipeline'), true);
    assert.equal(hasPermission('HIRING_MANAGER', 'canUploadResumes'), false);
    assert.equal(hasPermission('REVIEWER', 'canAddNotes'), true);
    assert.equal(hasPermission('REVIEWER', 'canChangePipeline'), false);
    assert.equal(hasPermission('REVIEWER', 'canExportReports'), false);
  });
});

describe('validateResumeBuffer magic byte security checks', () => {
  it('accepts valid PDF and DOCX header signatures within size limits', () => {
    const pdfBuf = Buffer.from('%PDF-1.4 sample content', 'utf8');
    const pdfCheck = validateResumeBuffer(pdfBuf, 'candidate.pdf', 5);
    assert.equal(pdfCheck.valid, true);
    assert.equal(pdfCheck.detectedType, 'pdf');

    const docxBuf = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    const docxCheck = validateResumeBuffer(docxBuf, 'candidate.docx', 5);
    assert.equal(docxCheck.valid, true);
    assert.equal(docxCheck.detectedType, 'docx');
  });

  it('rejects spoofed extensions, unsupported formats, empty buffers, and oversized files', () => {
    const fakePdf = Buffer.from('not really a pdf', 'utf8');
    assert.equal(validateResumeBuffer(fakePdf, 'spoof.pdf', 5).valid, false);

    const fakeDocx = Buffer.from('plain text file', 'utf8');
    assert.equal(validateResumeBuffer(fakeDocx, 'spoof.docx', 5).valid, false);

    const txtBuf = Buffer.from('hello world', 'utf8');
    assert.equal(validateResumeBuffer(txtBuf, 'notes.txt', 5).valid, false);
    assert.equal(validateResumeBuffer(Buffer.alloc(0), 'empty.pdf', 5).valid, false);

    const tooLarge = Buffer.concat([Buffer.from('%PDF-1.4'), Buffer.alloc(2 * 1024 * 1024)]);
    assert.equal(validateResumeBuffer(tooLarge, 'huge.pdf', 1).valid, false);
  });
});
