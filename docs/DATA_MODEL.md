# Data model and authorization

## Roles and files

`users.roles` is a PostgreSQL enum array (`Role[]` in Prisma). Allowed values are `CREATOR`, `APPROVER`, and `ADMIN`. For example, `lead1` will have `[CREATOR, APPROVER]`; a single enum value would prevent that combination. There is no roles join table. An empty array grants no business permissions.

Each PO stores its original PDF's bucket, object key, filename, byte size, MIME type, SHA-256, and upload time directly. The bytes live in private object storage. There is no files table or stored signed URL. Signed links expire and will be created only after checking PO visibility. Original-file metadata is immutable after attachment; corrections change the same PO's extracted fields and line items.

## Tables

| Table                       | Purpose and important fields                                                                                                                                                              |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                     | UUID, unique canonical username, display name, bcrypt hash, enum-array roles, active flag, timestamps.                                                                                    |
| `auth_sessions`             | User, unique SHA-256 digest of an opaque refresh token, expiry and revocation times. Supports the planned JWT login, logout, and token rotation. No plaintext refresh tokens.             |
| `purchase_orders`           | Creator, globally unique normalized PO number, date, vendor, printed total, currency, status, version, original PDF reference/metadata, extraction method/status/diagnostics, timestamps. |
| `purchase_order_line_items` | PO, ordered position, SKU, description, decimal quantity, unit price, printed line total. Unique position within a PO.                                                                    |
| `purchase_order_revisions`  | Immutable snapshot of each submission/resubmission, numbered within its PO, PO version, snapshot schema version, server timestamp.                                                        |
| `purchase_order_actions`    | Append-only actor, action, previous/next state, PO version, submission revision, remark, server timestamp. Includes creation/edits as well as the required workflow events.               |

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
- Preserve `poNumber` for display; store `upper(trim(poNumber))` as `poNumberNormalized`. A database unique constraint covers every creator and every status. Multiple unfinished drafts can have no number. Duplicate responses will say only that the number exists.
- Store the PO date as PostgreSQL `DATE`. API values will be ISO date-only strings (`2026-11-15`), displayed as `15-11-2026` without timezone conversion.
- Store monetary values as integer paise (`BIGINT`) and quantity as `NUMERIC(18,4)`. Printed totals remain separate from calculated totals so mismatches can be shown. JSON mapping must explicitly convert BigInt/Decimal, enforce safe-integer bounds, and serialize quantities as decimal strings.
- Drafts can retain zero/missing item values for correction; submission requires complete rows, positive quantity/unit price, and both line and PO arithmetic within 100 paise. Negative amounts are not accepted. No items is allowed for header-only extraction, with an explicit **Line items not checked** warning in the future review UI.
- Extraction status is separate from PO workflow status. `PENDING`, `EXTRACTED`, `UNREADABLE`, and `FAILED` describe processing; `TEXT_LAYER`, `MANUAL`, and reserved `OCR` describe how fields were obtained. OCR is not implemented. Diagnostics are structured JSON, not entire raw PDFs or user-facing stack traces.
- Index creator/updated time for a creator's list, status/updated time for the approval inbox, actor/time for history, and file hash for diagnostics. File hashes are not unique: document identity and business PO-number uniqueness are separate concerns.

## State and permissions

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

| Operation             | Required role and resource conditions                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------- |
| Create                | `CREATOR`; creator ID comes from authenticated actor.                                                         |
| Read/list             | `ADMIN`: all POs; `CREATOR`: own POs; `APPROVER`: all submitted POs. Combine these scopes for multiple roles. |
| Edit/submit/resubmit  | `CREATOR`, own PO, current state `DRAFT` or `REJECTED`; submit also reruns server validation.                 |
| Approve/reject        | `APPROVER`, current state `SUBMITTED`, actor differs from creator. Rejection requires a nonblank reason.      |
| Read original/history | Same visibility as the PO.                                                                                    |

A user with every role still cannot approve or reject their own PO. Approvers cannot change PO content. Approved POs are final. Inaccessible PO IDs return 404 to avoid revealing another creator's records; a forbidden decision returns 403, and an invalid/stale state returns 409.

### NestJS boundaries

1. The planned global JWT guard verifies the token, checks active session/user, loads current roles, and attaches a trusted `Principal`. `@Public()` preserves anonymous `/health` and future login. User IDs and roles never come from a request body.
2. `@Roles('APPROVER')` runs `RolesGuard`, checking the authenticated actor has the endpoint's role. Multiple decorator arguments mean any listed role. No admin bypass is built in.
3. `PurchaseOrderPolicy` checks ownership and current state. List queries must apply the same visibility scope **in SQL**, before pagination. File/history endpoints use the same policy.
4. Mutating services must read/lock the current row, recheck the policy, use the expected version, and write content/state and history in one Prisma transaction. Browser validation and hidden buttons are conveniences, not authorization.

The role decorator/guard and PO policy are implemented as foundations. They are not authentication: JWT login, global auth registration, and PO endpoints are still pending. Only the public health route is exposed currently.

## Transaction and database protections

`version` is a monotonically increasing integer for stale edits and racing decisions. Each PO change increments it once and has one matching history event. An edit involving line items must also update the parent version and add an `UPDATED` event within the same service transaction; a line write alone does not cause the database to synthesize an actor/history entry.

For a submission, the transaction order is:

1. Lock the PO row; authenticate/authorize the current actor and verify the supplied version.
2. Validate persisted headers/items, then update status and increment version.
3. Insert the immutable submission snapshot with the next revision number and current PO version.
4. Insert `SUBMITTED` or `RESUBMITTED` history referencing that snapshot; commit.

For a decision, lock/check the current submitted PO, conditionally change status/version, and append `APPROVED`/`REJECTED` referencing its latest submission snapshot. A competing request must see a state/version conflict. Do not create a new submission snapshot for the decision itself.

Prisma's schema defines enums, relations, foreign keys, unique constraints, and indexes. A separate SQL migration adds checks/triggers for values, legal transitions, locked content, immutable creator/file metadata, incrementing versions, submission arithmetic, active actor roles, no own-PO decisions, mandatory rejection reasons, matching transactional history, and append-only events/snapshots. Audit and snapshot timestamps are assigned by the server database.

The database trusts the API to provide the authenticated actor and a truthful snapshot; these triggers do not authenticate an HTTP caller or implement read visibility. The future service must build snapshots from persisted rows. Production should use a restricted runtime database account and separate migration credentials. Local Compose currently uses its development bootstrap account.

All history/revision/user foreign keys restrict deletion; no delete endpoint is planned. A future retention feature needs an explicit design rather than cascading away audit evidence. SQL invariants must be changed with migrations, never `prisma db push`.

## Current implementation state

Both initial migrations have been applied to the local PostgreSQL container without resetting it. Prisma generation, workspace build, and TypeScript checks pass. Auth sessions and PO tables are ready for the next feature work; demo accounts and PO records are not seeded yet. Workflow endpoints and automated database integration coverage remain pending.
