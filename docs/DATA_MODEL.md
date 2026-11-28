# Data model and authorization

**Current setup:** The user confirmed internal UUID identity and clarified that development migrations are welcome. [`schema.prisma`](../apps/api/prisma/schema.prisma) defines the current model; the third migration reconciles the reviewed changes while preserving earlier migration files. The local database matches the source. `pnpm db:setup` is the single entry point for building the API, applying migrations, and inserting demo data into an existing local database. It creates no database server and performs no reset.

## Roles and files

`users.roles` is a PostgreSQL enum array (`Role[]` in Prisma). Allowed values are `CREATOR`, `APPROVER`, and `ADMIN`. For example, `lead1` will have `[CREATOR, APPROVER]`; a single enum value would prevent that combination. There is no roles join table. An empty array grants no business permissions.

Each PO groups its original PDF's storage reference and metadata into one nullable `originalFile` JSONB column (`original_file` in SQL). The object contains `bucket`, `key`, `filename`, `sizeBytes`, `contentType`, `sha256`, and `uploadedAt` (an ISO UTC timestamp string). The bytes live in private object storage. There is no files table, stored signed URL, credential, or provider hostname in this JSON. Signed links expire and will be created only after checking PO visibility. Original-file metadata is immutable after attachment; corrections change the same PO's extracted fields and line items.

The server-only [`storedPdfSchema`](../apps/api/src/storage/stored-pdf.schema.ts) strictly validates the complete object: nonempty bounded strings, positive size up to 5 MiB, PDF MIME type, a 64-character lowercase hex digest, and an ISO timestamp. The seed code validates it before persisting and includes the complete validated object in submission snapshots. The future upload service will use the same schema, calculate its own hash/size/key/time, and inspect actual bytes. Callers cannot supply this metadata through a PO edit request.

Use SQL NULL while no PDF is attached; once present, every metadata key is required. The future submission validator must require a complete valid object rather than checking that the JSON is merely non-null. The SQL definition also checks JSON object/type/required-key/size rules and preserves the attached object against mutation.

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

- Draft header/item fields are nullable so an unreadable PDF can become an editable manual-entry draft. Required headers and an original PDF must be present before submission. An attached file's metadata must be complete, use PDF MIME type, and be at most 5 MiB; the future upload handler must also inspect actual bytes.
- Store one canonical `poNumber`, trimming surrounding whitespace and uppercasing before persistence. The former `poNumberNormalized` column duplicated that value and has been removed. Normalization means text cleanup (for example, `po-2026-001` to `PO-2026-001`), not conversion between business numbering formats. A database unique constraint covers every creator/status, and a CHECK enforces canonical form. Multiple unfinished drafts can have no number. The shared `poNumberSchema` normalizes values; future API handlers will use it on every write and validate the agreed number format. Duplicate responses reveal only that the number exists.
- Store the PO date as PostgreSQL `DATE`. API values will be ISO date-only strings (`2026-11-15`), displayed as `15-11-2026` without timezone conversion.
- Store monetary values as integer paise (`BIGINT`) and quantity as `NUMERIC(18,4)`. Printed totals remain separate from calculated totals so mismatches can be shown. JSON mapping must explicitly convert BigInt/Decimal, enforce safe-integer bounds, and serialize quantities as decimal strings.
- Drafts can retain zero/missing item values for correction; submission requires complete rows, positive quantity/unit price, and both line and PO arithmetic within 100 paise. Negative amounts are not accepted. No items is allowed for header-only extraction, with an explicit **Line items not checked** warning in the future review UI.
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

| Operation             | Required role and resource conditions                                                                                                                                             |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create                | `CREATOR`; creator ID comes from authenticated actor.                                                                                                                             |
| Read/list             | `ADMIN`: all POs; `CREATOR`: own POs; `APPROVER`: all submitted POs plus currently approved/rejected POs they have approved or rejected. Combine these scopes for multiple roles. |
| Edit/submit/resubmit  | `CREATOR`, own PO, current state `DRAFT` or `REJECTED`; submit also reruns server validation.                                                                                     |
| Approve/reject        | `APPROVER`, current state `SUBMITTED`, actor differs from creator. Rejection requires a nonblank reason.                                                                          |
| Read original/history | Same visibility as the PO.                                                                                                                                                        |

A user with every role still cannot approve or reject their own PO. Approvers cannot change PO content. Approved POs are final. Inaccessible PO IDs return 404 to avoid revealing another creator's records; a forbidden decision returns 403, and an invalid/stale state returns 409.

### PO list tabs and ordering

| Tab            | Visible with | Database scope                                                                                                                    |
| -------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| All            | ADMIN        | Every PO in every state.                                                                                                          |
| Mine           | CREATOR      | `createdById = actor.id`, in every state.                                                                                         |
| Pending review | APPROVER     | Currently SUBMITTED, including the approver's own PO if they are also its creator; their own decision buttons remain unavailable. |
| Reviewed       | APPROVER     | Currently APPROVED or REJECTED, with at least one persisted APPROVED/REJECTED history event by this actor.                        |

Role combinations show every applicable tab; Admin alone does not add Mine or either Approver tab. A PO can occur in more than one tab. A direct detail/original/history request uses the union of all scopes the actor currently has, independently of the selected tab. Having created a PO or reviewed it historically does not retain access after the required current role is removed.

For **Mine**, group DRAFT/REJECTED first, SUBMITTED next, APPROVED last. Within a group sort by `updated_at DESC, id ASC`. The future list endpoint must implement this CASE priority in SQL **before** pagination, including when status/search filters are present. The shared `MINE_STATUS_PRIORITY` records the grouping; do not sort only the current page in the browser. All, Pending review, and Reviewed default to `updated_at DESC, id ASC`.

Reviewed uses decision history, not a last-updated user field. A rejected PO disappears from Reviewed while resubmitted; it is then in Pending review. If it later becomes approved/rejected, prior decision makers can see it again while they retain Approver. Simply viewing a PO does not count as reviewing it. Submitted ownership does not relax the prohibition on deciding your own PO.

`PO_TABS` and `poTabSchema` define the shared tab contract. `purchase-order.scope.ts` implements role-checked tab filters and the union read filter, including a relation EXISTS condition on decision history. The resource policy has matching Reviewed rules and expects server-loaded actions. PO tab screens, sorting queries, counts, and HTTP list/detail endpoints remain pending; these foundations must be used when implementing them.

### NestJS boundaries

1. The global JWT guard verifies the token, checks active session/user, loads current roles, and attaches a trusted `Principal`. `@Public()` preserves anonymous `/health` and explicit auth entry points. User IDs and roles never come from a request body.
2. `@Roles('APPROVER')` runs `RolesGuard`, checking the authenticated actor has the endpoint's role. Multiple decorator arguments mean any listed role. No admin bypass is built in.
3. `PurchaseOrderPolicy` checks ownership and current state. List queries must apply the same visibility scope **in SQL**, before pagination. File/history endpoints use the same policy.
4. Mutating services must read/lock the current row, recheck the policy, use the expected version, and write content/state and history in one Prisma transaction. Browser validation and hidden buttons are conveniences, not authorization.

JWT login, rotating refresh/logout, and the global authentication guard are implemented. Admin-only Users list/update endpoints manage other users' roles/status with version checks and no self-edits. See [authentication](AUTHENTICATION.md). The PO policy and role-scoped list filters remain foundations awaiting PO endpoints.

## PO identity

The user confirmed keeping `PurchaseOrder.id` as an internal UUID, with `poNumber` as a unique business identifier. A draft can exist before its PO number is known, and the creator can correct an incorrectly extracted number while editing a draft/rejected PO. Line items, history, snapshots, and API paths keep the same identity through either case.

## Upload previews, duplicate numbers, and direct submission

The upload/review form is a preview until the user chooses **Save draft** or **Submit**. Extract and return the uploaded PDF's candidate fields even when its PO number already exists. Keep the original browser File for preview/final upload and keep extracted/edited values in form state. A preview is not a persisted PO and adds no extra database state/table.

Use persistent inline helper text beneath the PO number: **A PO with this number already exists. Check the number before saving.** Keep the populated form visible and block Save draft/Submit until the number is corrected. The shared `duplicatePoNumberIssueSchema` and `poNumberAvailabilitySchema` expose only the number/check result; never return the matching PO's internal ID, creator, status, vendor, or contents. Never overwrite or merge the existing PO as a side effect of uploading.

Normalize/check the number on preview and recheck when it changes. Ignore stale availability responses for earlier values. A failed availability lookup keeps the form visible and shows a check-unavailable message; it does not mean the number is available. When editing an authorized existing draft/rejected PO, exclude that same internal PO ID from its duplicate check. The unique constraint remains the final authority: a create/update race returns HTTP 409 with the same field issue, and the UI retains all current values.

Planned route/service boundaries:

| User action                          | Behavior                                                                                                                                                                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Upload PDF                           | Return extracted preview fields, extraction diagnostics, and validation/duplicate findings. No PO is persisted yet.                                                                                                                          |
| Save draft                           | Create an owned DRAFT with the submitted form values, original PDF, items, and CREATED history. Incomplete headers are allowed; a supplied duplicate number is rejected.                                                                     |
| Submit a new PO                      | In one request/transaction, create the PO with its original/items and CREATED event, run persisted submission validation, transition to SUBMITTED, and insert snapshot/SUBMITTED history. No earlier saved draft or extra click is required. |
| Submit an existing draft/rejected PO | Verify actor/ownership/state/expected version; validate persisted content; transition and append a new submission snapshot/event atomically.                                                                                                 |

The direct-submit service reuses draft creation and submission helpers within **one Prisma transaction**. The database still initializes a new PO as DRAFT version 1, then transitions it to SUBMITTED version 2 before committing. Only the final submitted row becomes visible to other requests; a failure rolls back the PO, items, snapshot, and both events. History truthfully includes CREATED followed by SUBMITTED. The seeded submitted POs already exercise this transaction pattern. No extra initial status or relaxed transition checks are needed.

Preview and PO HTTP endpoints/form UI are still to be implemented; the shared duplicate contracts, database rules, and seed transaction pattern exist.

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

The snapshot contains PO number/date/vendor/currency/printed total, the full ordered line items, creator ID, and original PDF reference/hash. Money and quantity values are decimal strings in JSON to preserve exact values. Snapshot metadata holds `schemaVersion`, the submission `number`, its `poVersion`, and a database timestamp. The action separately stores actor, action, previous/next state, remark, and server time.

For example: `SUBMITTED → R1`, `REJECTED → R1`, `UPDATED → no snapshot`, `SUBMITTED → R2`, `APPROVED → R2`. A decision reuses its submission snapshot because submitted content is locked. There is no duplicated PDF or second copy of identical content for that decision.

`version` increments for every PO write to detect concurrent changes; revision `number` increments only for a submission. **Limitation:** this design preserves submitted content, not the full content of every draft edit. If every individual edit needs to be reconstructable, the alternative is to store a full snapshot per action; that is a separate design choice and is not implemented here.

## Transaction and database protections

### API validation is mandatory

Use separate browser-safe Zod contracts for saving draft data and validating a persisted PO for submission. Do not use a single schema with a client-provided status to decide whether required fields apply. Draft requests may omit fields or explicitly clear nullable fields; a supplied value still has to be well formed. Unknown/server-controlled input fields are rejected rather than copied into Prisma data.

| Rule                           | Draft save (DRAFT or REJECTED)                                                                    | Submission                                                                                         | Database support                                                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| PO number, date, vendor, total | May be missing/null; validate supplied values.                                                    | Required, canonical, and valid. Total zero is allowed; negative totals are not.                    | Nullable columns plus conditional header CHECK for SUBMITTED/APPROVED.                                                        |
| Line quantity/unit price       | Missing/zero values may remain for correction; reject malformed or negative values.               | Every present row must be complete, with positive quantity/unit price.                             | Value CHECKs; cross-row submission checks need triggers or service logic.                                                     |
| Line/PO arithmetic             | Save mismatches so the creator can correct them; return validation findings.                      | Reject differences over 100 paise. No items is allowed only with the explicit header-only warning. | Cross-row totals need triggers or service logic.                                                                              |
| Unique PO number               | Check any supplied number; return a generic duplicate response.                                   | Recheck persisted data as part of submission.                                                      | Unique constraint is the final authority, including concurrent requests.                                                      |
| Role/ownership/state           | JWT/current-user lookup, role guard, resource policy. Edit only own DRAFT/REJECTED PO as Creator. | Same current-row checks; decision requires another Approver and SUBMITTED state.                   | Foreign keys/enums; actor/state/append-only triggers provide additional checks. Database cannot authenticate the HTTP caller. |
| Rejection reason               | Not a general editable PO field.                                                                  | Dedicated reject request requires trimmed nonblank reason.                                         | Action CHECK can require a nonblank remark for REJECTED actions.                                                              |

Create/edit DTOs must not accept creator IDs, roles, status, audit actors/timestamps, version increments, snapshots, or object-storage keys from the caller. A user supplies only the expected current version for concurrency checks. The server controls the new version and workflow state. Use dedicated submit/approve/reject routes instead of allowing a general status PATCH.

For submission of an existing PO, first parse its small request shape (for example, expectedVersion). Inside a Prisma transaction, lock/load the current PO with ordered line items, load/check the current actor permissions, reject a stale version or illegal state, then run required-header and business validation against **persisted data**. For a new PO's direct Submit action, validate its complete create payload/file and create it inside that same transaction before invoking the submission helper. Only a successful result may commit status/version, snapshot, and history. A validation, permission, conflict, or SQL error rolls back the entire transaction.

The draft schema, submitted-content schema, money/date parsing, and arithmetic functions are shared for consistent UI feedback; the server reruns them. UI button state and any `isValid`/`checksPassed` flags from a client have no authority. Return field paths for validation errors (planned HTTP 422), 401 for authentication, 403/404 for permission/visibility, and 409 for duplicate/state/version conflicts.

PostgreSQL expresses the nullable-header rule without separate draft tables: `CHECK (status NOT IN ('SUBMITTED', 'APPROVED') OR (po_number IS NOT NULL AND po_date IS NOT NULL AND vendor_name IS NOT NULL AND document_total_paise IS NOT NULL))`. Nonblank/canonical checks are separate; valid original-PDF metadata is also required at submission. REJECTED content remains editable and may temporarily become incomplete. The reviewed constraints are applied to the local database.

**Implementation boundary:** Role/policy foundations, rejection input validation, and currency parsing exist. The complete draft/submit contracts, authenticated PO routes, transactional services, structured field-error mapping, and list scoping remain to be implemented after schema review.

`version` is a monotonically increasing integer for stale edits and racing decisions. Each PO change increments it once and has one matching history event. An edit involving line items must also update the parent version and add an `UPDATED` event within the same service transaction; a line write alone does not cause the database to synthesize an actor/history entry.

For a submission, the transaction order is:

1. Lock the PO row; authenticate/authorize the current actor and verify the supplied version.
2. Validate persisted headers/items, then update status and increment version.
3. Insert the immutable submission snapshot with the next revision number and current PO version.
4. Insert `SUBMITTED` history referencing that snapshot, with `fromStatus` equal to the previous `DRAFT` or `REJECTED` state; commit.

For a decision, lock/check the current submitted PO, conditionally change status/version, and append `APPROVED`/`REJECTED` referencing its latest submission snapshot. A competing request must see a state/version conflict. Do not create a new submission snapshot for the decision itself.

Prisma's schema defines enums, relations, foreign keys, unique constraints, and indexes. SQL defines checks/triggers for values, legal transitions, locked content, immutable creator/file metadata, incrementing versions, submission arithmetic, active actor roles, no own-PO decisions, mandatory rejection reasons, matching transactional history, and append-only events/snapshots. The third migration updates old definitions without rewriting the earlier applied files, groups file metadata, preserves existing identities/data, and maps any historical RESUBMITTED labels to SUBMITTED. Audit and snapshot timestamps are assigned by the server database.

The database trusts the API to provide the authenticated actor and a truthful snapshot; these triggers do not authenticate an HTTP caller or implement read visibility. The future service must build snapshots from persisted rows. Production should use a restricted runtime database account and separate migration credentials. Local Compose currently uses its development bootstrap account.

All history/revision/user foreign keys restrict deletion; no delete endpoint is planned. A future retention feature needs an explicit design rather than cascading away audit evidence. Use migrations to preserve custom SQL guards/indexes as well as Prisma models. `pnpm db:setup` supplies the requested consolidated initialization entry point for the schema and seed data; it follows the same migration history on a fresh or existing local database without resetting it. Keep that script current through final handoff rather than maintaining a second, diverging schema definition.

## Current implementation state

All four migrations have been applied locally without a reset. Migration four replaces the user active flag with a status enum, adds user edit versions, and updates the PO actor-role trigger. The one-command setup created five users, six POs, 18 line items, four submission snapshots, and 12 history events; state counts are two DRAFT, two SUBMITTED, one REJECTED, and one APPROVED. Public health remains HTTP 200 with both dependencies up.

The [seed script and fixtures](SEED_DATA.md) use stable UUIDs and `DEMO-` PO numbers and preserve existing records on subsequent runs. Login and Admin user management are implemented. Preview/PO workflow endpoints, PO form UI, and automated database integration coverage remain pending.
