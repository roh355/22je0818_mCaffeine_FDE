# Assessment seed data

**Executed locally:** `pnpm db:setup` applied the current migrations and seeded five users, six POs, 18 line items, four submission snapshots, 12 action-history events, and six private PDF objects. Login endpoints/UI and Admin user management are implemented. The seed command itself inserts into existing tables; it never creates/alters tables, applies migrations, resets data, or runs automatically at API startup.

The fixtures/script follow the current schema: one unique `poNumber`, a single submission action, grouped `originalFile` JSON metadata, and a stable internal UUID. `db:setup` applies migrations before seeding; `db:seed` alone expects the schema to be initialized already.

## Accounts

| Username    | Roles              | Purpose                                                            |
| ----------- | ------------------ | ------------------------------------------------------------------ |
| `creator1`  | Creator            | Own draft and submitted POs.                                       |
| `creator2`  | Creator            | Another creator's records, a mismatch, and a rejection.            |
| `approver1` | Approver           | Review/decide submitted POs from other users.                      |
| `lead1`     | Creator + Approver | Verify that a dual-role user cannot decide their own submitted PO. |
| `admin1`    | Admin              | Manage other users; view non-draft POs.                            |

The first four accounts are required by the brief. The fifth supports the added Admin requirement. New accounts use `SEED_PASSWORD` from the local environment, hashed individually with bcrypt at cost 12. No plaintext passwords or hashes are committed. Account rows exist locally and can sign in at `/login` with the existing private `SEED_PASSWORD`. New accounts default to ACTIVE; rerunning seeds preserves changed roles/status/passwords.

The environment generator supplies a random seed password for new setups. The current local accounts were explicitly changed to the user-requested demo password, using separately salted bcrypt cost-12 hashes, and their prior sessions were revoked. Their current login value is recorded only in the ignored local `SEED_PASSWORD` setting. The localhost/non-production seed commands accept a nonempty password of at most 72 UTF-8 bytes, supporting simple local demo credentials. When deployed demo accounts are enabled, list their final assessment login details in the submission README as required by the brief.

## Purchase orders

Every PO has three line items, a date/vendor, integer-paise prices, and an attached PDF in the configured private S3-compatible bucket.

| PO number       | Creator  | State     | Scenario                                                                                  |
| --------------- | -------- | --------- | ----------------------------------------------------------------------------------------- |
| `DEMO-2026-001` | creator1 | DRAFT     | Valid editable draft.                                                                     |
| `DEMO-2026-002` | creator2 | DRAFT     | Lines total INR 124,500; printed total INR 142,500. Submission must fail until corrected. |
| `DEMO-2026-003` | creator1 | SUBMITTED | Available to an approver; creator content is locked.                                      |
| `DEMO-2026-004` | creator2 | REJECTED  | Has a nonblank rejection reason and can be corrected/resubmitted.                         |
| `DEMO-2026-005` | lead1    | SUBMITTED | Own-PO decision prohibition for a user with both roles.                                   |
| `DEMO-2026-006` | lead1    | APPROVED  | Final state, approved by approver1.                                                       |

These are synthetic, manually populated demo fields. The attached PDFs reuse the supplied samples solely to demonstrate object storage; their printed headers/items do not match the synthetic PO fields. The brief permits attaching any PDF to seeded sample data. This path marks `MANUAL` plus explicit seed diagnostics. Use the four original samples separately to demonstrate extraction rather than comparing their contents to these synthetic records.

The script creates POs as drafts and follows legal submit/decision transitions. It records server-timed history and submission snapshots in transactions. Approver1 makes seeded decisions, including the approval of lead1's PO, so no own-PO decision is bypassed. Resubmission can be demonstrated later by correcting the rejected fixture through the implemented workflow.

## Run

With Node 24 active, local Docker services/bucket ready, and environment configured:

```sh
pnpm db:setup
```

This is the consolidated schema-and-seed entry point: build the API/shared contracts, apply pending migrations, then seed. It preserves existing records. For seed-only use after schema initialization:

```sh
pnpm db:seed
```

This builds the API/shared dependency and runs `apps/api/src/database/seed.ts`. The fixture definitions live in `seed-data.ts` beside it. The command is restricted to a localhost database in non-production mode; hosted seeding needs a deliberate deployment setup later.

Fixed fixture IDs and unique usernames/PO numbers make repeated runs preserve existing demo records, passwords, role changes, decisions, and history. A conflicting unrelated username/PO number stops the script. It never wipes tables, resets passwords, or overwrites an existing PO. Records commit per PO, allowing a partial run to resume. Changing the fixture source later does not update existing records.

PDFs are uploaded before their SQL transaction using deterministic keys. If SQL fails, an unreferenced seed object may remain; rerunning reuses that key. The script avoids deleting a potentially referenced PDF after an uncertain commit. The first setup completed successfully against local PostgreSQL and RustFS; readback confirmed the counts above and all four workflow states. Automated integration coverage and a separate fresh-database replay remain pending.
