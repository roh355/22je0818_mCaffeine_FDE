# Purchase Order Approvals

**Rohan Sony · Admission number 22JE0818**<br>
Individual mCaffeine / PEP Brands FDE assessment project

**Published site:** [https://po-approvals-web.onrender.com](https://po-approvals-web.onrender.com)<br>
**Sign in:** [Open login](https://po-approvals-web.onrender.com/login) · **API health:** [Public health endpoint](https://po-approvals-api.onrender.com/health)<br>
**Source:** [roh355/22je0818_mCaffeine_FDE](https://github.com/roh355/22je0818_mCaffeine_FDE)

[Submission handoff](SUBMISSION.md) · [Merged AI conversation](ai-session/CONVERSATION.md)

An internal purchase-order workspace for creating POs, checking PDF data, and recording approval decisions. The app is deployed with a React frontend and NestJS API on Render, PostgreSQL on Render, and private S3-compatible object storage on Supabase.

## Demo accounts

Use the demo password configured for `SEED_PASSWORD` on the deployment. It is intentionally shared outside this public repository.

| Username    | Role               | Use                                                     |
| ----------- | ------------------ | ------------------------------------------------------- |
| `creator1`  | Creator            | Create and edit own POs.                                |
| `creator2`  | Creator            | Check that creator records are scoped.                  |
| `approver1` | Approver           | Review and decide other users' submitted POs.           |
| `lead1`     | Creator + Approver | Check that a dual-role user cannot decide their own PO. |
| `admin1`    | Admin              | Manage users and view non-draft POs.                    |

The seed script stores bcrypt password hashes. For a fresh local setup, it generates a private password in `.env`; the seed is repeatable and does not reset existing accounts. See [demo data](docs/SEED_DATA.md).

## Implemented in source

The list below describes repository source. See [submission review](docs/SUBMISSION_REVIEW.md) for the verified deployed revision and remaining hosted checks.

- Username/password login, role-aware screens, revocable sessions, and Admin user management.
- Server-enforced PO ownership and workflow: draft, submit, approve or reject with a reason, then correct and resubmit rejected POs. Submissions preserve content snapshots; decisions append history linked to the reviewed submission.
- PDF upload up to 5 MiB, private storage, text extraction with local Tesseract OCR fallback, editable review fields, and original-file viewing for authorized users.
- Header and line-item extraction for the supplied digital and boxed PO layouts. Local OCR recovers the fourth sample's garbled text layer, including its four items and ₹1,91,400 total. The OCR regression suite also checks the original digital samples and an image-only PDF. Manual entry is available whenever extraction is unsuccessful. The optional OpenAI fallback and hosted deployment have separate verification requirements.
- Server-side required-field, positive quantity/price, arithmetic (₹1 tolerance), and globally unique PO-number checks. When no line items are present, the app says they were not checked.
- Anonymous `/health` endpoint reports API, PostgreSQL, and object-storage health. Errors are sanitized and application logs redact credentials.

Six synthetic demo POs (three items each) are seeded across the four workflow states. Their attached sample PDFs demonstrate private-file storage; the PDF contents do not match those synthetic records. Use the sample PDFs separately to demonstrate extraction behavior.

## Architecture and request journey

```mermaid
flowchart LR
    U[Creator / Approver / Admin] --> W
    subgraph FRONTEND[Render static site]
        W[React + Vite + TypeScript\nForms, PDF review, approval history]
    end
    subgraph BACKEND[Render web service: NestJS API]
        G[Authentication and role guards\nJWT cookies + active session check]
        P[PO policy and services\nOwnership, state, validation, transactions]
        X[PDF extraction\nPDF.js text → local Tesseract OCR]
        H[Public health endpoint]
        G --> P
        P --> X
    end
    W -->|HTTPS REST + credentials| G
    W -->|Anonymous health request| H
    P -->|Prisma: users, sessions, POs, items, snapshots, actions| D[(Render PostgreSQL)]
    G -->|Session lookup| D
    P -->|AWS SDK: original PDF| S[(Private Supabase S3 storage)]
    X -.->|Optional configured fallback: PDF sent externally| O[OpenAI Responses API]
    H -->|Dependency probes| D
    H -->|Dependency probe| S
    P -->|Authorized PDF stream / JSON result| W
```

**Request journey:**

1. **Sign in:** the browser sends credentials to the API. The API checks the bcrypt hash, creates a revocable database session, and issues authentication cookies. Protected requests check the session and role on the server.
2. **Upload and extract:** a Creator uploads a PDF. The API checks ownership/state, the 5 MiB limit, and PDF signature; stores the original privately; then extracts positioned text, falling back to local OCR when needed. It returns candidate fields and warnings for review.
3. **Review, save, submit:** the Creator corrects fields and saves the draft, then submits it. The API checks the persisted fields and arithmetic, enforces unique PO numbers in PostgreSQL, locks the record, and commits the new state, submission snapshot, and action history in one transaction.
4. **Decide and audit:** another authorized Approver retrieves the PO and its protected PDF, then approves or rejects it with a reason. The API checks visibility, role, current state, and the own-PO decision prohibition again. It records the decision transactionally. A rejected PO can be corrected and resubmitted under the same ID.

The browser never receives database or storage credentials. PDF reads pass through API authorization. The frontend and API currently use separate Render origins; the cookie deployment issue is documented in the [submission review](docs/SUBMISSION_REVIEW.md#a1-production-cookie-configuration-conflicts-with-separate-render-sites).

The parser accepts dates in day-month-year formats and common Indian currency formatting. It checks for usable extracted fields and returns warnings when it cannot read them. It is tuned to the supplied digital templates; unfamiliar layouts and scanned documents may need manual entry. The new local OCR path renders pages and reads them with a bundled English Tesseract model; uncertain output still requires review. The optional OpenAI path sends the PDF to that external service when configured, and must pass the same review and server validation.

## Run locally

Requirements: Node.js 24.22.3 (see `.nvmrc`), pnpm 10.20.0, and Docker Desktop.

```sh
node scripts/setup-local-env.mjs
docker compose up -d --wait
docker compose run --rm storage-init
pnpm install --frozen-lockfile
pnpm db:setup
pnpm dev
```

Open [http://localhost:5173/login](http://localhost:5173/login). The local environment generator writes random development credentials to an ignored `.env` and will not overwrite an existing file. `pnpm db:setup` builds the API, applies migrations, and seeds demo accounts/POs without resetting existing records. Local PostgreSQL and RustFS object storage use Docker volumes. See [local development](docs/LOCAL_DEVELOPMENT.md) for service details and safe reset behavior.

Useful commands:

```sh
pnpm build
pnpm typecheck
pnpm test
pnpm format:check
```

Tests use Vitest, with API policy/controller/service/PDF/error cases, shared domain checks, and React component/session behavior. They use mocks for external services; a live PostgreSQL integration suite and fresh-database replay are not included.

## Design and access-control notes

- **Libraries:** React, TypeScript, Vite, NestJS, Prisma, PostgreSQL, Zod, PDF.js, AWS SDK v3 for S3-compatible storage, bcrypt, and Vitest. No starter application template was used.
- **401:** missing, invalid, expired, revoked, or inactive-user session.
- **403:** authenticated user lacks the required role or tries an invalid role-protected action.
- **404:** PO ID is outside the caller's visibility scope, avoiding disclosure that another creator's record exists.
- **409:** duplicate PO number, stale version, or invalid current workflow state.
- PO permissions are centralized in [`purchase-order.policy.ts`](apps/api/src/purchase-orders/purchase-order.policy.ts), with role guards in the controller and ownership/state checks repeated inside service transactions. The API derives creator and actor IDs from the authenticated session.
- User-session behavior and the data model are documented in [authentication](docs/AUTHENTICATION.md) and [data model](docs/DATA_MODEL.md).

## Known limits and submission note

Extraction is best-effort and should be reviewed before submission. Preserving/enforcing printed line amounts separately from calculated amounts, stale draft edits, and the final combined fallback verification remain gaps detailed in the review. The test suite does not replace a live end-to-end run against the hosted services. Free hosting may sleep or pause after inactivity; the first request can take longer. Database lifecycle is being handled separately by the author.

The [combined AI conversation](ai-session/CONVERSATION.md) merges all four project chats by timestamp; [the full timeline](ai-session/TRANSCRIPT.md) includes textual tool activity. These are disclosed redacted exports. Credentials and private details have explicit markers, and credential rotation has not been verified. The [AI session guide](ai-session/README.md) explains coverage and differences from the brief's unedited/single-session requirements.

See [testing notes](docs/TESTING.md) for recorded results and the remaining acceptance matrix, and [submission review](docs/SUBMISSION_REVIEW.md) for the detailed gap analysis. The review distinguishes local source behavior from the deployed version.
