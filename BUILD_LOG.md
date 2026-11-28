# Build log

Keep entries for decisions that affect the design, meaningful milestones, and issues whose diagnosis or fix is worth preserving. Skip routine edits and command-by-command narration. Add evidence when a decision or fix is checked; do not describe planned checks as completed.

## 2026-11-28 — Project setup and assessment review

**Decisions**

- Prioritize a reliable, explainable implementation over the earlier deadline-based shortcuts, following the user's direction.
- Build the server-enforced approval workflow, hosted persistence, private PDF storage, and audit history as the foundation. Plan digital PDF extraction and editable review forms alongside that foundation.
- Proposed stack: Next.js and TypeScript with Supabase Auth, Postgres, and Storage. This is a planning recommendation; implementation and deployment choices are not finalized.
- Store money as integer paise and dates as ISO dates. Enforce unique PO numbers in the database and rerun validation on the server when submitting.
- Recognize unusable PDF text and support manual entry. OCR remains a separate design decision; it is optional in the brief.
- Keep the assessment brief and other PDFs out of Git by default. Explicitly allow only the four supplied sample PO fixtures. Keep secrets, uploaded files, build output, and raw transcript exports ignored.
- Use `ai-session/` for the later conversation export. This log summarizes useful engineering history and does not replace the required transcript.

**Findings and issues**

- The supplied samples cover clean extraction, an arithmetic mismatch, a resent duplicate, and a readable page image with a garbled text layer. The garbled text is an expected input case, not an application bug.
- Reading the brief exposed reviewer contact details in this chat's tool output. The eventual transcript therefore needs a privacy check before public submission; preserve the original export locally and resolve the unedited-export requirement before publishing a changed copy.

**Setup outcome**

- Added this log, a transcript-folder guide, and repository ignore rules. Application implementation has not started.
- Initialized the local repository on `main`. Checked Git's ignore rules: the original brief, an arbitrarily renamed PDF, a title-preserving text extract, local environment files, uploads, and raw transcript exports are excluded. The four supplied samples and documentation remain eligible for version control; `.env.example` is allowed.

## 2026-11-28 — Sample organization and stack proposal

- **Change:** Moved the four supplied PO fixtures into `samples/` and narrowed the PDF allowlist to those exact paths. The assessment brief remains outside version control.
- **Architecture discussion:** The user prefers separate TypeScript frontend/backend applications and shared models/validation. Proposed React/Vite and Fastify in a pnpm workspace, with browser-safe contracts/domain packages. Separation clarifies responsibilities; server-side authorization is required with either this design or Next.js.
- **Design details:** Added `docs/STACK_PLAN.md` with a concrete library shortlist, auth and deployment boundaries, transaction/audit handling, and PDF/manual-entry strategy. It is a proposal; no dependencies or application code have been added.
- **Evidence:** Checked the new sample paths and ignore behavior. Git still excludes the original brief and other PDFs, including files placed in `samples/`. Consulted primary library documentation for the proposed stack.

## Entry format for future updates

### YYYY-MM-DD — Short title

- **Decision or issue:** What mattered and why.
- **Resolution:** The chosen approach or fix, including a trade-off when useful.
- **Evidence:** What was actually checked and the result, or what remains unverified.
