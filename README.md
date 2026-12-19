# EasyHiring

**Hire with evidence. Decide with confidence.**

EasyHiring is a full-stack, multi-tenant recruitment workspace that helps hiring teams move from raw job descriptions and resume stacks to structured, evidence-backed shortlists, interview guides, and publish-ready job advertisements. Every AI assessment links back to verbatim excerpts from the uploaded resume, while overall match scores and evidence coverage are computed deterministically on the backend so recruiters always stay in control of the final hiring decision.

---

## Key Capabilities

- **Job Description Analyzer & Weighted Criteria Builder**: Turn rough role notes or full job descriptions into editable requirements, preferred skills, and weighted screening criteria totaling 100%.
- **Secure Resume Ingestion**: Upload real PDF and DOCX resumes (drag-and-drop batch upload) with magic-byte validation, SHA-256 duplicate detection, and server-side text extraction (`unpdf` with page numbers, `mammoth` for DOCX).
- **Evidence-Backed AI Screening**: Run asynchronous, orchestrated screening batches powered by the Gemini Interactions API (`@google/genai`). Every criterion evaluation returns `strong_evidence`, `partial_evidence`, `not_evidenced`, or `unclear` alongside verbatim quotes verified against the extracted resume text.
- **Deterministic Backend Scoring**: Calculates **Resume Evidence Match** and **Evidence Coverage** purely in server-side TypeScript (`src/lib/scoring.ts`). Missing essential criteria prevent automatic "strong match" classification, and unclear/low-coverage resumes are flagged for manual review rather than silently penalized or auto-rejected.
- **Candidate Comparison & Pipeline**: Compare 2–4 candidates side-by-side by criterion, manage hiring stages via drag-and-drop Kanban or list view, maintain a searchable Talent Pool across jobs, and add internal reviewer notes.
- **Role-Specific Interview Guides**: Generate tailored interview questions grounded in each candidate's evidenced strengths and missing criteria.
- **Publish-Ready Job Ad Generator & Platform Matching**: Draft and refine job advertisements across multiple tones (corporate, concise, startup, inclusive), flag missing compensation/work-mode details, export TXT/PDF-ready copies, and view matching hiring platforms from the workspace catalog.
- **Analytics, CSV Reports & Workspace Administration**: Track funnel conversion, job activity, CSV exports (formula-injection hardened), role-based access control (`OWNER`, `ADMIN`, `RECRUITER`, `HIRING_MANAGER`, `REVIEWER`), expiring single-use SHA-256 invitation links, retention defaults, and sanitized audit logs.
- **Ready-to-Run Synthetic Demo Pack**: Generate and download 5 real PDF resumes for a realistic Senior Backend Engineer role, or ingest them directly into a workspace in one click to test the full screening workflow end-to-end.

---

## Architecture & Platform Stack

| Layer | Technology | Notes |
| --- | --- | --- |
| Frontend | React 19, Vite 8, TypeScript, Tailwind CSS v4, React Router, Recharts, Framer Motion, Lucide | Light editorial SaaS UI (`Plus Jakarta Sans`, `DM Sans`, `JetBrains Mono`) |
| Backend | Express 4 + `tsx server.ts` | Single server hosting `/api/*` and Vite middlewares (dev) or `dist/` (prod) on port `3000` |
| Database | Google Cloud SQL for PostgreSQL + Drizzle ORM (`pg`) | 14 relational tables, workspace-scoped queries, foreign keys, btree/unique indexes |
| Authentication | Firebase Authentication (Google Sign-In) + `firebase-admin` | Every `/api/*` request verifies Firebase ID tokens server-side |
| File Storage | Private server-confined filesystem (`storage/resumes/<workspaceId>/<jobId>/<candidateId>/`) | Path-traversal checks (`path.resolve` + `path.sep`), authenticated streaming download |
| AI Services | Google GenAI SDK (`@google/genai` `ai.interactions.create`) | Default model `gemini-helium`, `store: false`, Zod-validated structured JSON outputs |
| Document Processing | `unpdf` (PDF text/page extraction), `mammoth` (DOCX), `pdfkit` (synthetic PDF generation) | Magic-byte checks and scanned-document fallback warnings |

---

## Database Schema (14 Tables)

Defined in `src/db/schema.ts` and managed via `drizzle-kit`:

1. `users` — Synced Firebase Auth user accounts
2. `workspaces` — Tenant configuration, AI scoring thresholds, retention settings
3. `workspace_members` — Multi-role RBAC membership (`OWNER`, `ADMIN`, `RECRUITER`, `HIRING_MANAGER`, `REVIEWER`)
4. `workspace_invitations` — Expiring single-use invitations storing SHA-256 hashed tokens only
5. `jobs` — Vacancies, job descriptions, weighted criteria JSONB
6. `candidates` — Parsed resume profiles, storage paths, SHA-256 checksums, page-preserving text
7. `job_candidates` — Join table linking candidates to jobs with pipeline stage and status
8. `screening_runs` — Batch processing state, progress counters, error logs
9. `candidate_evaluations` — Criterion-level evidence evaluations, verified quotes, deterministic scores
10. `candidate_notes` — Internal reviewer notes per candidate/job
11. `pipeline_events` — Chronological audit trail of stage transitions
12. `job_advertisements` — Saved draft/refined job ads and tone metadata
13. `platform_catalog` — Global and workspace-level job board directory for recommendation matching
14. `audit_logs` — Sanitized security and operational event log

---

## Environment Variables

Configure these in the runtime environment (see `.env.example` for placeholders; never commit real secrets):

- `GEMINI_API_KEY` — Required for server-side Gemini Interactions API calls
- `APP_URL` — Hosted origin URL used for invitation links and self-referential URLs
- `SQL_HOST`, `SQL_DB_NAME`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` — Cloud SQL PostgreSQL connection settings
- Optional `SQL_PORT` — Defaults to `5432`
- Optional `GEMINI_MODEL` — Defaults to `gemini-helium`

---

## Local Development & Verification

1. **Install dependencies** (already pre-installed in AI Studio):
   ```bash
   npm install
   ```
2. **Run pure-logic unit tests**:
   ```bash
   npx --yes tsx --test src/lib/scoring.test.ts src/lib/utils.test.ts
   ```
3. **Start the app** (managed by AI Studio preview server on port 3000):
   ```bash
   npm run dev
   ```
4. **Build for production**:
   ```bash
   npm run build
   ```
5. **End-to-End Demo Workflow**:
   - Sign in with Google on `/login`.
   - Open **Jobs → New Job**, load the sample Senior Backend Engineer description (or enter your own), and extract weighted criteria with Gemini.
   - Open **Upload Resumes** for that job, download the 5 synthetic PDFs or click **Load 5 Synthetic Resumes**, and wait for text extraction.
   - Launch **Screening** to evaluate each candidate sequentially against your weighted criteria.
   - Inspect verified verbatim quotes, compare candidates side-by-side, shortlist finalists, generate interview questions, and draft a publish-ready job advertisement in **Job Generator**.

---

## Security & Privacy Safeguards

- **Server-Side Authentication & Tenant Isolation**: All private API routes verify Firebase ID tokens via `firebase-admin` and scope every query to the authenticated user's verified `workspaceId`.
- **RBAC Enforcement**: Permissions are verified on the server (`requirePermission`) before allowing job edits, resume uploads, screening runs, pipeline updates, report exports, invitations, or deletions.
- **File Upload Hardening**: Enforces PDF/DOCX magic-byte verification, max size limits, filename sanitization, SHA-256 deduplication, and strict directory confinement with no public static exposure of uploaded resumes.
- **AI Safety & PII Minimization**: Redacts emails, phone numbers, and personal links before sending resume text to evaluation prompts, isolates untrusted resume text against prompt injection, validates outputs with Zod, verifies every quoted excerpt against the source text, and uses `store: false`.
- **Output & Token Hygiene**: Neutralizes CSV formula injection characters (`=`, `+`, `-`, `@`), validates external URLs to `http:`/`https:`, hashes single-use invitation tokens with SHA-256, and strips sensitive fields from audit logs.
- **Human-in-the-Loop Policy**: EasyHiring never auto-rejects candidates and displays human-review notices alongside all AI-assisted assessments.

---

## Known Limitations

- **Email Delivery**: Invitations generate copyable single-use invite links rather than sending outbound emails via an SMTP/API provider.
- **External Job Boards**: Platform recommendations link out to official employer portals (`recommendation_only`); direct API publishing to third-party boards (LinkedIn, Indeed, Naukri, etc.) is not connected.
- **Scanned PDFs**: Image-only PDFs without selectable text are flagged for manual review rather than passed through OCR.
- **Storage Persistence**: Private resumes are stored on the server's confined local filesystem (`storage/resumes/`); multi-instance production deployments should swap `resumeStorage.ts` to an object store such as Google Cloud Storage.

---

## Disclosure

This application was developed with AI-assisted engineering workflows and integrates server-side generative AI features (Gemini Interactions API) strictly for structured criteria extraction, evidence-backed resume evaluation, interview guide drafting, and job advertisement generation. All hiring decisions remain the responsibility of authorized human reviewers.
