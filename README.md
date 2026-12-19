<div align="center">

# EasyHiring

### Hire with evidence. Decide with confidence.

**An AI-assisted recruitment workspace for evidence-backed screening, fairer shortlists, and faster hiring workflows.**

</div>

---

## At a glance

EasyHiring helps hiring teams move from a job description and a stack of resumes to a structured, reviewable shortlist. Recruiters can define weighted role criteria, screen PDF and DOCX resumes in batches, inspect the resume evidence behind each assessment, compare candidates, manage the hiring pipeline, prepare interview guides, and create job advertisements with relevant platform recommendations.

The product is designed around one principle: **AI should help recruiters understand applicants—not make hiring decisions for them.**

> Every criterion-level assessment links to a verbatim excerpt from the uploaded resume. Match scores and evidence coverage are calculated deterministically on the backend, and authorized human reviewers retain control of the final decision.

## Product workflow

```mermaid
flowchart TD
    A[Create a job] --> B[Analyse the job description]
    B --> C[Review and weight screening criteria]
    C --> D[Upload PDF / DOCX resumes]
    D --> E[Extract and validate resume text]
    E --> F[Run AI-assisted evidence screening]
    F --> G[Verify quoted resume evidence]
    G --> H[Calculate deterministic scores]
    H --> I[Review and compare candidates]
    I --> J[Shortlist and manage the pipeline]
    J --> K[Prepare role-specific interview guides]
    B --> L[Generate a publish-ready job advertisement]
    L --> M[Review recommended hiring platforms]
```

## Core capabilities

| Area | What it does |
|---|---|
| **Job description intelligence** | Converts rough role notes or a full job description into editable requirements, preferred skills, and weighted screening criteria totaling 100%. |
| **Secure resume ingestion** | Accepts batch PDF and DOCX uploads with file-signature validation, SHA-256 duplicate detection, and server-side text extraction. |
| **Evidence-backed AI screening** | Runs orchestrated screening batches using Gemini. Each criterion receives a structured evidence status and resume excerpts that are checked against the extracted source text. |
| **Deterministic scoring** | Computes Resume Evidence Match and Evidence Coverage in backend TypeScript. Missing essential criteria prevent an automatic strong-match classification; unclear or low-coverage cases are flagged for human review. |
| **Candidate comparison** | Compares 2–4 candidates side by side by criterion. |
| **Recruitment pipeline** | Supports drag-and-drop Kanban and list views, searchable talent pools, reviewer notes, and chronological stage-transition history. |
| **Interview preparation** | Generates role-specific interview questions grounded in a candidate's evidenced strengths and missing criteria. |
| **Job advertisement generation** | Drafts and refines job advertisements in corporate, concise, startup, and inclusive tones. It flags missing compensation or work-mode details and supports TXT/PDF-ready exports. |
| **Hiring platform recommendations** | Matches a job advertisement to entries in the workspace platform catalog. Recommendations link to official employer portals; direct third-party publishing is not connected. |
| **Analytics and administration** | Tracks funnel conversion and job activity, exports CSV reports, and provides workspace roles, invitations, retention settings, and sanitized audit logs. |
| **Synthetic demo pack** | Generates five real PDF resumes for a Senior Backend Engineer demo role, or loads them directly into a workspace for an end-to-end walkthrough. |

## What makes the screening reviewable?

EasyHiring does not rely on an unexplained AI-generated percentage. It separates model-assisted evidence interpretation from deterministic backend scoring.

### Criterion-level evidence statuses

| Status | Meaning |
|---|---|
| `strong_evidence` | The extracted resume contains direct, relevant evidence for the criterion. |
| `partial_evidence` | Some relevant evidence exists, but it does not fully establish the criterion. |
| `not_evidenced` | The resume does not provide evidence for the criterion. This does **not** prove the candidate lacks the skill. |
| `unclear` | The available resume text is ambiguous or insufficient to make a reliable assessment. |

For each criterion, reviewers can inspect the associated resume quote. The backend verifies that quoted excerpts occur in the extracted source text.

### Two backend measures

- **Resume Evidence Match** — a deterministic score calculated from the weighted criteria and their evidence evaluations.
- **Evidence Coverage** — indicates how much of the defined evaluation criteria could be meaningfully assessed from the available resume evidence.

These measures describe evidence in the submitted resume. They are not a probability of job performance, a measure of personal worth, or a substitute for interviews and practical assessment.

## Candidate review and workflow

Recruiters can:

- Review candidate evidence criterion by criterion.
- Compare between two and four candidates.
- Move candidates through hiring stages using Kanban or list view.
- Maintain a searchable talent pool across jobs.
- Add internal reviewer notes.
- Generate interview questions based on candidate-specific evidence.
- Export reports and maintain a record of pipeline transitions.

Candidates are **not automatically rejected** by the AI. Unclear or low-coverage resumes are flagged for manual review, and authorized recruiters remain responsible for hiring decisions.

## Job advertisement studio

The job advertisement generator can draft or refine a role posting in several tones:

- Corporate
- Concise
- Startup
- Inclusive

It can highlight missing details such as compensation or work mode so a recruiter can complete the posting before publication. The platform matcher recommends relevant entries from the configured catalog and links to official employer portals. It does not publish directly to third-party job boards.

## Technology stack

| Layer | Technology | Implementation notes |
|---|---|---|
| Frontend | React 19, Vite 8, TypeScript, Tailwind CSS v4, React Router, Recharts, Framer Motion, Lucide | Light editorial SaaS interface using Plus Jakarta Sans, DM Sans, and JetBrains Mono. |
| Backend | Express 4, `tsx server.ts` | Serves `/api/*` and Vite middleware in development, or `dist/` in production, on port `3000`. |
| Database | Google Cloud SQL for PostgreSQL, Drizzle ORM, `pg` | 14 relational tables with workspace-scoped queries, foreign keys, and indexes. |
| Authentication | Firebase Authentication, Google Sign-In, `firebase-admin` | Every `/api/*` request verifies Firebase ID tokens server-side. |
| Resume storage | Private server-confined filesystem | Resumes are stored under `storage/resumes/<workspaceId>/<jobId>/<candidateId>/` and streamed through authenticated routes. |
| AI services | Google GenAI SDK (`@google/genai`) | Gemini Interactions API via `ai.interactions.create`; default model `gemini-helium`, `store: false`, Zod-validated structured outputs. |
| Document processing | `unpdf`, `mammoth`, `pdfkit` | PDF text/page extraction, DOCX extraction, and synthetic PDF generation. |

## Architecture overview

```mermaid
flowchart LR
    U[Recruiter] --> FE[React / Vite frontend]
    FE --> API[Express API]
    API --> AUTH[Firebase Admin token verification]
    API --> RBAC[Workspace permission checks]
    RBAC --> DB[(Cloud SQL PostgreSQL)]
    API --> FILES[Private resume storage]
    API --> DOC[PDF / DOCX extraction]
    DOC --> AI[Gemini Interactions API]
    AI --> VALID[Zod output validation]
    VALID --> QUOTES[Resume quote verification]
    QUOTES --> SCORE[Deterministic TypeScript scoring]
    SCORE --> DB
    DB --> FE
```

## Database schema

The schema is defined in `src/db/schema.ts` and managed with Drizzle Kit.

| # | Table | Purpose |
|---:|---|---|
| 1 | `users` | Synced Firebase Authentication user accounts. |
| 2 | `workspaces` | Tenant configuration, AI scoring thresholds, and retention settings. |
| 3 | `workspace_members` | Workspace membership and role-based access control. |
| 4 | `workspace_invitations` | Expiring, single-use invitations storing SHA-256-hashed tokens. |
| 5 | `jobs` | Vacancies, job descriptions, and weighted criteria JSONB. |
| 6 | `candidates` | Parsed resume profiles, storage paths, checksums, and page-preserving text. |
| 7 | `job_candidates` | Candidate-to-job links, pipeline stage, and status. |
| 8 | `screening_runs` | Batch processing state, progress counters, and error logs. |
| 9 | `candidate_evaluations` | Criterion-level evidence assessments, verified quotes, and deterministic scores. |
| 10 | `candidate_notes` | Internal reviewer notes per candidate and job. |
| 11 | `pipeline_events` | Chronological audit trail of pipeline stage transitions. |
| 12 | `job_advertisements` | Saved job-ad drafts, refinements, and tone metadata. |
| 13 | `platform_catalog` | Global and workspace-level job-board directory for recommendation matching. |
| 14 | `audit_logs` | Sanitized security and operational event logs. |

### Workspace roles

The workspace RBAC model supports:

- `OWNER`
- `ADMIN`
- `RECRUITER`
- `HIRING_MANAGER`
- `REVIEWER`

Permissions are enforced on the server, not merely hidden in the interface.

## Run locally

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Create your local environment configuration using `.env.example` as the reference. Supply valid credentials through your local environment or AI Studio secrets. Never commit real secrets.

| Variable | Required | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Server-side Gemini Interactions API access. |
| `APP_URL` | Yes | Hosted origin used for invitation links and self-referential URLs. |
| `SQL_HOST` | Yes | Cloud SQL PostgreSQL host. |
| `SQL_DB_NAME` | Yes | Database name. |
| `SQL_ADMIN_USER` | Yes | Database user. |
| `SQL_ADMIN_PASSWORD` | Yes | Database password. |
| `SQL_PORT` | No | Database port; defaults to `5432`. |
| `GEMINI_MODEL` | No | Gemini model override; defaults to `gemini-helium`. |

Firebase Authentication must also be configured for the project. Use the project's existing Firebase configuration and setup instructions; do not place service-account secrets in frontend code.

### 3. Run the pure-logic tests

```bash
npx --yes tsx --test src/lib/scoring.test.ts src/lib/utils.test.ts
```

### 4. Start the application

```bash
npm run dev
```

The AI Studio preview server uses port `3000`.

### 5. Build for production

```bash
npm run build
```

## Demo walkthrough

The repository includes a synthetic demo pack for a **Senior Backend Engineer** role.

1. Sign in with Google at `/login`.
2. Open **Jobs → New Job**.
3. Load the sample Senior Backend Engineer job description, or enter a role of your own.
4. Use Gemini to extract and prepare weighted screening criteria. Review the criteria before screening.
5. Open **Upload Resumes** for that job.
6. Download the five synthetic PDF resumes or choose **Load 5 Synthetic Resumes** to ingest them into the workspace.
7. Wait for extraction to complete.
8. Open **Screening** and run the screening batch.
9. Inspect each candidate's criterion-level status and verified resume quotes.
10. Compare candidates side by side, shortlist candidates, manage the pipeline, and generate interview questions.
11. Open **Job Generator** to draft a publish-ready job advertisement and inspect platform recommendations.

**Demo data is synthetic.** It is intended to demonstrate the workflow and should not be interpreted as real applicant information or hiring outcomes.

## Security, privacy, and responsible use

- **Server-side authentication:** Private API routes verify Firebase ID tokens through `firebase-admin`.
- **Tenant isolation:** Queries are scoped to the authenticated user's verified `workspaceId`.
- **Role-based permissions:** Server-side permission checks protect job edits, uploads, screening runs, pipeline updates, exports, invitations, and deletion operations.
- **Upload validation:** PDF/DOCX magic-byte checks, size limits, filename sanitization, SHA-256 deduplication, and strict storage-directory confinement.
- **Private resume access:** Uploaded resumes are not exposed as public static files; downloads use authenticated streaming routes.
- **PII minimization:** Email addresses, phone numbers, and personal links are redacted before resume text is sent for evaluation.
- **Prompt-injection resistance:** Uploaded resume text is treated as untrusted input and isolated from evaluation instructions.
- **Structured AI output:** Gemini responses are validated with Zod schemas.
- **Quote verification:** Returned resume excerpts are checked against the extracted source text.
- **AI storage setting:** Gemini Interactions API calls use `store: false`.
- **Export safety:** CSV formula-injection characters are neutralized.
- **Invitation security:** Single-use invitation tokens are stored as SHA-256 hashes and expire.
- **Audit hygiene:** Sensitive fields are stripped from audit logs.
- **Human oversight:** AI does not auto-reject applicants or make final hiring decisions. Authorized human reviewers remain responsible for decisions.

EasyHiring is a decision-support tool. Resume evidence is incomplete by nature; a missing or unclear item is not proof that a candidate lacks a skill. Reviewers should consider relevant practical assessments, interviews, and context before making decisions.

## Current limitations

| Area | Current behaviour / limitation |
|---|---|
| Email delivery | Invitations generate copyable, single-use invitation links. Outbound SMTP/API email delivery is not connected. |
| External job boards | Recommendations link to official employer portals. Direct API publishing to LinkedIn, Indeed, Naukri, or other third-party boards is not connected. |
| Scanned PDFs | Image-only PDFs without selectable text are flagged for manual review; OCR is not currently used. |
| Resume storage | Resumes use the server's confined local filesystem. Multi-instance production deployments should migrate `resumeStorage.ts` to object storage such as Google Cloud Storage. |
| Demo authentication | The documented demo flow uses Google Sign-In. No shared email/password judge credentials are defined in this README. |

## Judge evaluation checklist

A reviewer can validate the main product flow by checking that:

- A recruiter can create a job and review extracted weighted criteria.
- Multiple PDF/DOCX resumes can be uploaded to one job.
- Duplicate uploads are detected.
- A screening batch reports progress and handles individual processing failures.
- Candidate evaluations show criterion-level evidence statuses.
- Displayed quotations can be found in the extracted resume text.
- Scores and evidence coverage are calculated by backend logic.
- Unclear or low-coverage cases are sent for human review rather than automatically rejected.
- Two to four candidates can be compared.
- Candidate pipeline stages and reviewer notes can be updated.
- Candidate-specific interview questions can be generated.
- A job advertisement can be drafted and platform recommendations inspected.

## AI-assisted development disclosure

EasyHiring was developed using AI-assisted engineering workflows. The application integrates server-side generative AI through the Gemini Interactions API for structured job-criteria extraction, evidence-backed resume evaluation, interview-guide drafting, and job-advertisement generation. AI outputs are validated and combined with deterministic backend logic. All hiring decisions remain the responsibility of authorized human reviewers.

---

<div align="center">

**EasyHiring** · Hire with evidence. Decide with confidence.

</div>
