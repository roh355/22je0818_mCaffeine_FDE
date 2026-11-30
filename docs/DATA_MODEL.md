# Data model and authorization

**Current setup:** [`schema.prisma`](../apps/api/prisma/schema.prisma) defines the current model and committed migrations preserve workflow constraints and audit protections. `pnpm db:setup` builds the API, applies pending migrations, and inserts demo data into an existing local database. It creates no database server and performs no reset.

## Roles and files

`users.roles` is a PostgreSQL enum array (`Role[]` in Prisma). Allowed values are `CREATOR`, `APPROVER`, and `ADMIN`. For example, `lead1` will have `[CREATOR, APPROVER]`; a single enum value would prevent that combination. There is no roles join table. An empty array grants no business permissions.

Each PO groups its original PDF's storage reference and metadata into one nullable `originalFile` JSONB column (`original_file` in SQL). The object contains `bucket`, `key`, `filename`, `sizeBytes`, `contentType`, `sha256`, and `uploadedAt` (an ISO UTC timestamp string). The bytes live in private object storage. There is no files table, stored signed URL, credential, or provider hostname in this JSON. The API retrieves and streams the source only after checking PO visibility. Original-file metadata is immutable after attachment; corrections change the same PO's extracted fields and line items.

The server-only [`storedPdfSchema`](../apps/api/src/storage/stored-pdf.schema.ts) strictly validates the complete object: nonempty bounded strings, positive size up to 5 MiB, PDF MIME type, a 64-character lowercase hex digest, and an ISO timestamp. The upload service calculates its own hash/size/key/time and inspects actual bytes. Callers cannot supply this metadata through a PO edit request.

Use SQL NULL while no PDF is attached; once present, every metadata key is required. The submission validator and SQL checks require a complete valid object rather than checking that the JSON is merely non-null. The SQL definition also checks JSON object/type/required-key/size rules and preserves the attached object against mutation.

SQL expression indexes preserve unique `(original_file ->> 'bucket', original_file ->> 'key')` pairs and nonunique hash lookup. These indexes are maintained in the migration because Prisma cannot declare these JSON expression indexes as ordinary field indexes.

## Tables

| Table                       | Purpose and important fields                                                                                                                                                                  |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                     | UUID, unique canonical username, display name, bcrypt hash, enum-array roles, ACTIVE/INACTIVE status, edit version, timestamps.                                                               |
| `auth_sessions`             | User, unique SHA-256 digest of an opaque refresh token, expiry and revocation times. Supports implemented JWT login, logout, and token rotation. No plaintext refresh tokens.                 |
| `purchase_orders`           | Internal UUID, creator, globally unique PO number, date, vendor, printed total, currency, status, version, original PDF reference/metadata, extraction method/status/diagnostics, timestamps. |
| `purchase_order_line_items` | PO, ordered position, SKU, description, decimal quantity, unit price, printed line total. Unique position within a PO.                                                                        |
| `purchase_order_revisions`  | Immutable snapshot of each submission/resubmission, numbered within its PO, PO version, snapshot schema version, server timestamp.                                                            |
| `purchase_order_actions`    | Append-only actor, action, previous/next state, PO version, submission revision, remark, server timestamp. Includes creation/edits as well as the required workflow events.                   |

Sessions make logout/revocation possible. Submission snapshots preserve what an approver actually reviewed before a rejection and later edits. These are the two supporting tables beyond users, POs, items, and history. A vendor name is a value on the PO; a separate vendor catalog is unnecessary for the current scope.

```mermaid
erDiagram
    USERS ||--o{ AUTH_SESSIONS : has
    USERS ||--o{ PURCHASE_ORDERS : creates
    USERS ||--o{ PURCHASE_ORDER_ACTIONS : performs
    PURCHASE_ORDERS ||--o{ PURCHASE_ORDER_LINE_ITEMS : contains
    PURCHASE_ORDERS ||--o{ PURCHASE_ORDER_REVISIONS : submits
    PURCHASE_ORDERS ||--o{ PURCHASE_ORDER_ACTIONS : records
    PURCHASE_ORDER_REVISIONS o|--o{ PURCHASE_ORDER_ACTIONS : reviewed_in
```

## Drafts, values, and uniqueness

- Draft header/item fields are nullable so a creator can start from a blank manual-entry PO. Submission requires the PO number, date, vendor, and total; a PDF and line items are optional. When line items exist, each must be complete and positive, and their total must match the PO total within 100 paise. With no items the UI explicitly says **Line items not checked**.
- Store one canonical `poNumber`, trimming surrounding whitespace and uppercasing before persistence. The former `poNumberNormalized` column duplicated that value and has been removed. Normalization means text cleanup (for example, `po-2026-001` to `PO-2026-001`), not conversion between business numbering formats. A database unique constraint covers every creator/status, and a CHECK enforces canonical form. Multiple unfinished drafts can have no number. The shared `poNumberSchema` normalizes values; future API handlers will use it on every write and validate the agreed number format. Duplicate responses reveal only that the number exists.
- Store the PO date as PostgreSQL `DATE`. API values are ISO date-only strings (`2026-11-15`), displayed as `15-11-2026` without timezone conversion.
- Store monetary values as integer paise (`BIGINT`) and quantity as `NUMERIC(18,4)`. Printed totals remain separate from calculated totals so mismatches can be shown. JSON mapping must explicitly convert BigInt/Decimal, enforce safe-integer bounds, and serialize quantities as decimal strings.
- Drafts can retain zero/missing item values for correction. When line items are supplied, submission requires complete rows, positive quantity/unit price, and the line sum to match the PO total within 100 paise. Negative amounts are not accepted. Header-only submission is allowed and the form explicitly displays **Line items not checked**.
- Extraction status is separate from PO workflow status. `PENDING`, `EXTRACTED`, `UNREADABLE`, and `FAILED` describe processing; `TEXT_LAYER`, `MANUAL`, and reserved `OCR` describe how fields were obtained. OCR is not implemented. Diagnostics are structured JSON, not entire raw PDFs or user-facing stack traces.
- Index creator/updated time for a creator's list, status/updated time for the approval inbox, and actor/time for history. Storage JSON expression indexes are described above; file hashes are not unique because document identity and business PO-number uniqueness are separate concerns.

## State and permissions

Actions are `CREATED`, `UPDATED`, `SUBMITTED`, `APPROVED`, and `REJECTED`. Both a first submission and a later submission use `SUBMITTED`. `fromStatus` distinguishes `DRAFT → SUBMITTED` from `REJECTED → SUBMITTED`; there is no separate resubmission action.

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> SUBMITTED: creator submits
    SUBMITTED --> APPROVED: different approver
    SUBMITTED --> REJECTED: different approver + reason
    REJECTED --> SUBMITTED: creator corrects and resubmits
    APPROVED --> [*]
```

Roles combine their permissions. Admin grants visibility, with no automatic decision/edit permission.

| Operation             | Required role and resource conditions                                                                                                                                                        |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create                | `CREATOR`; creator ID comes from authenticated actor.                                                                                                                                        |
| Read/list             | `ADMIN`: every non-draft PO; `CREATOR`: own POs; `APPROVER`: all submitted POs plus currently approved/rejected POs they have approved or rejected. Combine these scopes for multiple roles. |
| Edit/submit/resubmit  | `CREATOR`, own PO, current state `DRAFT` or `REJECTED`; submit also reruns server validation.                                                                                                |
| Approve/reject        | `APPROVER`, current state `SUBMITTED`, actor differs from creator. Rejection requires a nonblank reason.                                                                                     |
| Read original/history | Same visibility as the PO.                                                                                                                                                                   |

A user with every role still cannot approve or reject their own PO. Approvers cannot change PO content. Approved POs are final. Inaccessible PO IDs return 404 to avoid revealing another creator's records; a forbidden decision returns 403, and an invalid/stale state returns 409.

### PO list tabs and ordering

| Tab            | Visible with | Database scope                                                                                                                    |
| -------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| All            | ADMIN        | Every non-draft PO.                                                                                                               |
| Mine           | CREATOR      | `createdById = actor.id`, in every state.                                                                                         |
| Pending review | APPROVER     | Currently SUBMITTED, including the approver's own PO if they are also its creator; their own decision buttons remain unavailable. |
| Reviewed       | APPROVER     | Currently APPROVED or REJECTED, with at least one persisted APPROVED/REJECTED history event by this actor.                        |

Drafts are private to their creator with Creator permission. Admin does not grant draft access, including direct detail/PDF routes. Admin+Creator sees their own drafts through Mine; All excludes all drafts.

Role combinations show every applicable tab; Admin alone does not add Mine or either Approver tab. A PO can occur in more than one tab. A direct detail/original/history request uses the union of all scopes the actor currently has, independently of the selected tab. Having created a PO or reviewed it historically does not retain access after the required current role is removed.

Current lists support search by PO number/vendor/creator, a status filter, and 20-row pagination. Mine uses separate database-scoped status groups (DRAFT/REJECTED, SUBMITTED, APPROVED) before applying the page offset. Other tabs sort by `updated_at DESC, id ASC`.

Reviewed uses decision history, not a last-updated user field. A rejected PO disappears from Reviewed while resubmitted; it is then in Pending review. If it later becomes approved/rejected, prior decision makers can see it again while they retain Approver. Simply viewing a PO does not count as reviewing it. Submitted ownership does not relax the prohibition on deciding your own PO.

`PO_TABS` and `poTabSchema` define the shared tab contract. `purchase-order.scope.ts` implements role-checked tab filters and the union read filter, including a relation EXISTS condition on decision history. The resource policy has matching Reviewed rules and expects server-loaded actions. The current workspace shows Mine, Pending review, Reviewed, and All tabs according to role. Lists use server-side search, status filtering, and pagination.

### NestJS boundaries

1. The global JWT guard verifies the token, checks active session/user, loads current roles, and attaches a trusted `Principal`. `@Public()` preserves anonymous `/health` and explicit auth entry points. User IDs and roles never come from a request body.
2. `@Roles('APPROVER')` runs `RolesGuard`, checking the authenticated actor has the endpoint's role. Multiple decorator arguments mean any listed role. No admin bypass is built in.
3. `PurchaseOrderPolicy` checks ownership and current state. List queries must apply the same visibility scope **in SQL**, before pagination. File/history endpoints use the same policy.
4. Mutating services lock the current row, recheck the policy, increment its server-owned version, and write content/state and history in one Prisma transaction. Browser validation and hidden buttons are conveniences, not authorization.

JWT login, rotating refresh/logout, and the global authentication guard are implemented. Admin-only Users list/update endpoints manage other users' roles/status with version checks and no self-edits. PO endpoints create/edit drafts, upload/read PDFs, submit persisted content with immutable revisions, list scoped POs, approve/reject submitted POs, resubmit corrected rejections, and read action history. The creator is blocked from deciding their own PO. See [authentication](AUTHENTICATION.md).

## PO identity

The user confirmed keeping `PurchaseOrder.id` as an internal UUID, with `poNumber` as a unique business identifier. A draft can exist before its PO number is known, and the creator can correct an incorrectly extracted number while editing a draft/rejected PO. Line items, history, snapshots, and API paths keep the same identity through either case.

## PDF upload and text extraction

A Creator uploads a PDF to an owned DRAFT or REJECTED PO, then reviews the extracted candidate fields in the editor. The API limits files to 5 MiB, checks the PDF signature, extracts positioned text with PDF.js, and stores the original in private S3-compatible storage. The object reference and extraction preview/warnings are recorded on the PO; each PO accepts one immutable original PDF. The UI keeps the extracted fields editable, flags missing fields, totals that disagree with line items, and likely duplicate PO numbers, and allows a Creator or authorized Approver to read the stored source PDF. Manual entry remains available for image-only, garbled, or otherwise unreadable documents; OCR is not implemented.

PO numbers remain globally unique. Extraction reports a duplicate warning without revealing another PO's details; saving a duplicate returns HTTP 409 and retains the current form values. Manual-entry drafts can still be created and submitted without a PDF.

Implemented route/service boundaries:

| User action       | Behavior                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Upload PDF        | Store one original PDF on an owned editable PO and return extracted preview fields, diagnostics, and duplicate findings.                                            |
| Read original PDF | Return the private source PDF only after applying the PO's read-visibility policy.                                                                                  |
| Start blank PO    | Create an owned DRAFT and CREATED history event. The form can then save header/item edits.                                                                          |
| Save draft        | Update an owned DRAFT with its form values/items and append UPDATED history. Incomplete fields are allowed.                                                         |
| Submit a draft    | Lock and validate persisted content, transition to SUBMITTED, and insert a snapshot/SUBMITTED history event in one transaction. A PDF is optional for manual entry. |
| Approve           | Verify Approver role, different creator, and current SUBMITTED state; append APPROVED history and transition atomically.                                            |
| Reject / resubmit | An Approver rejects with a nonblank reason; the owning Creator can edit and resubmit the same PO.                                                                   |

The browser starts with a persisted blank draft, saves current fields with PATCH, then calls the dedicated submit route. Save and submit are separate requests and transactions. Submission itself validates the persisted row and commits the status change, snapshot, and history together. If submission fails, the valid draft save remains available for correction. The seed script may create and submit a fixture within its own transaction; this does not make the browser's save/submit sequence atomic.

The current editor supports manual entry and extraction preview. A saved source file is immutable and requires a new draft if the wrong file was attached.

## Exactly when snapshots are stored

The current design stores **one complete content snapshot per submission**, in the `snapshot` JSONB column of `purchase_order_revisions`. It does not snapshot every action. Live fields/items remain in the PO and line-item tables; submitted snapshots remain immutable after later edits.

| Action    | Transition                           | Snapshot behavior                                                                 |
| --------- | ------------------------------------ | --------------------------------------------------------------------------------- |
| CREATED   | none → DRAFT                         | History event, no submission snapshot.                                            |
| UPDATED   | DRAFT → DRAFT or REJECTED → REJECTED | Update live fields/items and append history; no submission snapshot.              |
| SUBMITTED | DRAFT → SUBMITTED                    | Create revision 1; submission event references it.                                |
| REJECTED  | SUBMITTED → REJECTED                 | Reference the reviewed revision and record the rejection reason; no content copy. |
| SUBMITTED | REJECTED → SUBMITTED                 | Create revision 2 (then 3, etc.); new submission event references it.             |
| APPROVED  | SUBMITTED → APPROVED                 | Reference the reviewed revision; no content copy.                                 |

The current submission snapshot contains PO number/date/vendor/currency/total, extraction method, and the full ordered line items. Money and quantity values are decimal strings in JSON. The revision stores its submission number, PO version, schema version, and database timestamp. The action separately stores actor, action, previous/next state, remark, and server time. The immutable original-file reference remains on the parent PO.

For example: `SUBMITTED → R1`, `REJECTED → R1`, `UPDATED → no snapshot`, `SUBMITTED → R2`, `APPROVED → R2`. A decision reuses its submission snapshot because submitted content is locked. There is no duplicated PDF or second copy of identical content for that decision.

`version` increments for every PO write to detect concurrent changes; revision `number` increments only for a submission. **Limitation:** this design preserves submitted content, not the full content of every draft edit. If every individual edit needs to be reconstructable, the alternative is to store a full snapshot per action; that is a separate design choice and is not implemented here.

## Transaction and database protections

### API validation is mandatory

Use separate browser-safe Zod contracts for saving draft data and validating a persisted PO for submission. Do not use a single schema with a client-provided status to decide whether required fields apply. Draft requests may omit fields or explicitly clear nullable fields; a supplied value still has to be well formed. Unknown/server-controlled input fields are rejected rather than copied into Prisma data.

| Rule                           | Draft save (DRAFT or REJECTED)                                                                    | Submission                                                                        | Database support                                                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| PO number, date, vendor, total | May be missing/null; validate supplied values.                                                    | Required, canonical, and valid. Total must be positive for the manual-entry form. | Nullable columns plus conditional header CHECK for SUBMITTED/APPROVED.                                                        |
| Line quantity/unit price       | Missing/zero values may remain for correction; reject malformed or negative values.               | When present, every row must be complete with positive quantity/unit price.       | Value CHECKs; cross-row submission checks need triggers or service logic.                                                     |
| Line/PO arithmetic             | Save mismatches so the creator can correct them; return validation findings.                      | Reject differences over 100 paise.                                                | Cross-row totals need triggers or service logic.                                                                              |
| Unique PO number               | Check any supplied number; return a generic duplicate response.                                   | Recheck persisted data as part of submission.                                     | Unique constraint is the final authority, including concurrent requests.                                                      |
| Role/ownership/state           | JWT/current-user lookup, role guard, resource policy. Edit only own DRAFT/REJECTED PO as Creator. | Same current-row checks; decision requires another Approver and SUBMITTED state.  | Foreign keys/enums; actor/state/append-only triggers provide additional checks. Database cannot authenticate the HTTP caller. |
| Rejection reason               | Not a general editable PO field.                                                                  | Dedicated reject request requires trimmed nonblank reason.                        | Action CHECK can require a nonblank remark for REJECTED actions.                                                              |

Create/edit DTOs do not accept creator IDs, roles, status, audit actors/timestamps, version increments, snapshots, or object-storage keys from the caller. The server controls the new version and workflow state through dedicated submit/approve/reject routes. PO draft edits do not yet accept an expected version; row locks protect workflow transitions but do not prevent an older editor from overwriting another draft save. Admin user edits have a separate expected-version check.

For submission of an existing draft, the service locks/loads the current PO with ordered line items, checks the current actor's permissions/state, and runs required-header and business validation against **persisted data**. The editor saves its current fields first, then submits. Only a successful result commits status/version, snapshot, and history. A validation, permission, conflict, or SQL error rolls back the submission transaction.

The draft schema, money/date parsing, and arithmetic checks validate input at the API boundary; the server repeats business validation against persisted data when submitting. UI button state and any client-provided validity flags have no authority. Validation errors include field paths; 401 for authentication, 403/404 for permission/visibility, and 409 for duplicate/state conflicts.

PostgreSQL expresses the nullable-header rule without separate draft tables: `CHECK (status NOT IN ('SUBMITTED', 'APPROVED') OR (po_number IS NOT NULL AND po_date IS NOT NULL AND vendor_name IS NOT NULL AND document_total_paise IS NOT NULL))`. The original-PDF constraint is separate and permits NULL, including for manual-entry submissions. Migration `202611280005_manual_entry_submissions` applies through `pnpm db:setup` and is now applied to the local database without a reset.

**Implementation boundary:** Draft, PDF upload/extraction/read, submit, list, approve/reject, resubmission, and action-history routes are implemented with role/state checks and transactional history. OCR is not implemented. The live PostgreSQL integration suite and a clean-database migration replay remain unverified.

`version` is a monotonically increasing integer for stale edits and racing decisions. Each PO change increments it once and has one matching history event. An edit involving line items must also update the parent version and add an `UPDATED` event within the same service transaction; a line write alone does not cause the database to synthesize an actor/history entry.

For a submission, the transaction order is:

1. Lock the PO row; authenticate/authorize the current actor and verify the supplied version.
2. Validate persisted headers/items, then update status and increment version.
3. Insert the immutable submission snapshot with the next revision number and current PO version.
4. Insert `SUBMITTED` history referencing that snapshot, with `fromStatus` equal to the previous `DRAFT` or `REJECTED` state; commit.

For a decision, lock/check the current submitted PO, conditionally change status/version, and append `APPROVED`/`REJECTED` referencing its latest submission snapshot. A competing request must see a state/version conflict. Do not create a new submission snapshot for the decision itself.

Prisma's schema defines enums, relations, foreign keys, unique constraints, and indexes. SQL defines checks/triggers for values, legal transitions, locked content, immutable creator/file metadata, incrementing versions, submission arithmetic, active actor roles, no own-PO decisions, mandatory rejection reasons, matching transactional history, and append-only events/snapshots. The third migration updates old definitions without rewriting the earlier applied files, groups file metadata, preserves existing identities/data, and maps any historical RESUBMITTED labels to SUBMITTED. Audit and snapshot timestamps are assigned by the server database.

The database trusts the API to provide the authenticated actor and a truthful snapshot; these triggers do not authenticate an HTTP caller or implement read visibility. The service builds snapshots from persisted rows. Production should use a restricted runtime database account and separate migration credentials. Local Compose uses its development bootstrap account.

History, revision, and user foreign keys restrict physical deletion. Creators can soft-delete their own DRAFT purchase orders; these disappear from normal reads and lists while their audit history and uploaded file remain retained. Deleted drafts release their PO number for reuse through a partial unique index. Use migrations to preserve custom SQL guards/indexes as well as Prisma models. `pnpm db:setup` supplies the requested consolidated initialization entry point for the schema and seed data; it follows the same migration history on a fresh or existing local database without resetting it. Keep that script current through final handoff rather than maintaining a second, diverging schema definition.

## Current implementation state

The committed migrations are applied by the one-command setup without a reset. It created five users, six POs, 18 line items, four submission snapshots, and 12 history events; state counts are two DRAFT, two SUBMITTED, one REJECTED, and one APPROVED. Public health returned HTTP 200 with both dependencies up during local setup verification.

The [seed script and fixtures](SEED_DATA.md) use stable UUIDs and `DEMO-` PO numbers and preserve existing records on subsequent runs. The seed script includes five users and six synthetic POs. Automated tests use mocks for external services; live database integration coverage is not included.
