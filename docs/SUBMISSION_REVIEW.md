# Submission review and remaining gaps

Reviewed on **28 November 2026**, using the local workspace and the signed-in Render dashboard. This is a point-in-time assessment: the workflow and interface chats were still making changes during review. Current commit: `8596f43`; both live Render services were on that same commit. The working tree contains newer uncommitted changes.

**Readiness:** submission materials are prepared, but the current deployed application and the final combined code need the checks below. No numerical marks are predicted: the brief also assigns interview marks, and several behaviors have source-level evidence rather than a final hosted demonstration.

**Login follow-up, 28 November:** the separate-origin issue in A1 was addressed with a frontend-origin API rewrite and `VITE_API_URL=/`. Login and `/api/auth/me` returned 200 through that origin with Secure, HttpOnly, SameSite=Lax cookies. Both services were deployed at `3a80338`. See [deployment configuration](RENDER_DEPLOYMENT.md). The original observations below are retained as the earlier review record; a complete hosted PO workflow is still separate acceptance work.

## What is already in place

| Brief area                          | Evidence in the repository                                                                                                                 | Remaining qualification                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Login and password hashing          | `auth.service.ts` uses bcrypt, JWT cookies, and revocable database sessions.                                                               | Hosted cross-site cookie configuration needs correction or verification; see A1.             |
| Roles and creator isolation         | Global authentication, controller role guards, `purchase-order.policy.ts`, and scoped SQL queries.                                         | Full authenticated HTTP and real-database coverage remains missing.                          |
| Workflow                            | Dedicated submit/approve/reject routes, current-row locks, legal state checks, required rejection reason, and resubmission of the same PO. | Validate the final merged version against the hosted database.                               |
| No own-PO decisions                 | Policy explicitly rejects an actor who created the PO, including dual-role users; SQL audit triggers add protection.                       | Needs final direct-API demonstration with `lead1`.                                           |
| History                             | Actor, action, server time, reason, submission revision, append-only SQL protections, and UI history.                                      | Snapshots preserve submissions; individual draft edits are not fully reconstructable.        |
| Hosted persistence and private PDFs | Render PostgreSQL and Supabase S3-compatible storage; live health page showed all dependencies operational.                                | A healthy dependency check does not prove authenticated upload/read/write/decision behavior. |
| Digital PDF levels 1 and 2          | Four supplied PDFs and positioned text extraction have regression coverage; editable header/item fields.                                   | Printed line amounts are not independently preserved/enforced; see B1.                       |
| Unreadable PDFs                     | Manual entry and explicit warnings; optional OCR is being added in another chat.                                                           | Do not claim OCR completion until its real tests and hosted resource use are verified.       |
| Duplicate PO numbers                | Canonical PO number, database unique constraint, generic duplicate messages.                                                               | Ordinary duplicate precheck does not return a field-keyed error; see B4.                     |
| README and local setup              | Identity, live link, usernames, diagram, request journey, commands, design and limitations.                                                | Evaluators still need an actual demo password outside the public repository.                 |
| AI record                           | Four sessions exported individually and merged by timestamp, with a manifest.                                                              | Redaction and concurrent chats differ from the literal brief requirements; see A4.           |

## A. Resolve before calling the submission complete

### A1. Production cookie configuration conflicts with separate Render sites

**Impact:** a reviewer can reach login and the health page while authenticated requests fail. This affects the core login requirement and every protected workflow.

**Evidence:** [`AuthService.cookieOptions()`](../apps/api/src/auth/auth.service.ts) sets `sameSite: 'lax'`. The [frontend HTTP client](../apps/web/src/lib/http.ts) uses `VITE_API_URL` for credentialed fetches to `https://po-approvals-api.onrender.com`; the UI is at `https://po-approvals-web.onrender.com`. `onrender.com` is a public suffix, so these are separate sites. Lax cookies are excluded from cross-site fetch requests. CORS permission and `credentials: 'include'` do not override SameSite restrictions. This is a configuration finding; a fresh hosted login was not performed during this review. Sources: [Public Suffix List](https://publicsuffix.org/list/public_suffix_list.dat), [browser cookie rules](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie#samesitesamesite-value).

**Completion criterion:** use a same-origin API proxy or a shared site/domain arrangement, or deliberately support cross-site cookies with suitable CSRF protections and browser compatibility checks. A same-origin arrangement is the most reliable way to avoid third-party cookie restrictions. Verify in a clean browser: login → `/api/auth/me` → hard refresh → protected PO page → refresh-session rotation → logout. Repeat in a browser with third-party cookies blocked. No production auth settings were changed in this review.

### A2. Local improvements are not deployed

**Impact:** evaluators see the older behavior even if the local code and README describe improvements.

**Evidence:** both Render dashboards reported `8596f4309fbfca360483b3c6ffc8c95862ce8c9e` as the last successfully deployed commit. The working tree has newer API, UI, contract, test, dependency, and documentation edits. Both services' Auto-Deploy settings were verified as **On Commit**. The API start command applies migrations, then starts production; its health-check path is `/health`.

**Completion criterion:** let concurrent edits finish, review one combined diff and lockfile, run the final checks, commit and push the intended files, then confirm both live services run the resulting commit. Run the hosted workflow against that exact version. A successful earlier deployment does not establish the new code is live.

### A3. The evaluator needs working demo passwords

**Impact:** listing usernames alone does not let the evaluator sign in. The brief explicitly asks for four test logins.

**Evidence:** README lists the required four users plus an Admin and references a password shared separately. This review did not verify a hosted password or whether the evaluator has received it. `SEED_PASSWORD` is used when creating seed accounts; rerunning the seed does not reset an existing account's password. A current environment value therefore does not prove an existing database password matches.

**Completion criterion:** verify all four required accounts and provide their login details through the submission channel. Avoid giving reviewers infrastructure keys or a production administrator password. Keep the public README's account guidance consistent with the actual handoff.

### A4. AI transcript requirements need an explicit disclosure

**Impact:** the supplied export is useful evidence, but it cannot honestly be called an unedited, single-session export.

**Evidence:** the project used four concurrent chats. The exports preserve recorded messages and textual tool activity with credential/privacy markers, source IDs, UTC order, and snapshot hashes. Private assessment extracts and binary attachments have omission markers. No usage-limit reason for the additional chats has been established. No chat share link or inline-autocomplete declaration has been confirmed. Session originals remain local. Credential rotation has not been verified.

**Completion criterion:** submit the disclosed redacted export and state the concurrent-chat workflow honestly. Ask the evaluator if they require a different private delivery method for the original record; never publish live secrets or label edited content unedited. Confirm whether inline autocomplete was used. Refresh the snapshot after other chats finish; the manifest identifies its exact coverage.

### A5. Final verification must use the combined code

**Evidence from this review:** on Node 24.22.3, workspace TypeScript and production builds passed initially and again with the local OCR and OpenAI fallback services present. The test run passed 13 domain tests, 18 frontend tests, and 41 API tests; five API health HTTP tests were blocked by `listen EPERM` in the sandbox. The rerun requesting localhost permission was not executed because automatic approval review hit a quota limit. The latest API run included the local OCR tests. Hosted OCR remains unverified.

**Completion criterion:** rerun `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm format:check` after the shared workspace is stable. Execute the HTTP tests in an environment that permits temporary localhost ports. Preserve the actual pass/fail/skip counts. Do not treat a permission failure as either a code regression or a pass.

## B. Functional and robustness gaps

### B1. Printed line-amount discrepancies are warnings rather than a submission invariant

**Priority: high; directly relevant to the PDF maths requirement.**

The parser compares a PDF's printed line amount against quantity × unit price and adds a warning. However, `PoDraftInput` contains SKU, description, quantity, and unit price, with no independent printed line total. `mapDraftItems()` computes and saves `lineTotalPaise` from quantity × price, and `validateSubmission()` validates those recomputed values. The editor displays Amount as an `<output>` rather than an editable original amount.

For example, a document can print quantity 1, price ₹100, line amount ₹110, and PO total ₹100. Extraction warns about the line amount, but the saved item becomes ₹100; the submission calculation then agrees with the header. The original discrepancy no longer blocks submission.

**Fix and verify:** preserve the printed amount separately from the calculated amount, provide a correction/review path, and rerun both line arithmetic and summed printed totals on persisted data. Add a made-up PDF with exactly this failure and prove that submission remains blocked until corrected. Relevant files: [input contract](../packages/contracts/src/po.ts), [PDF parser](../apps/api/src/purchase-orders/pdf-extraction.service.ts), [server validation](../apps/api/src/purchase-orders/purchase-order.validation.ts), and [PO editor](../apps/web/src/features/purchase-orders/purchase-order-editor-page.tsx).

### B2. Concurrent draft edits can overwrite another tab's changes

**Priority: medium.** The PO has a version and mutations lock rows, which protects transitions. Draft updates do not accept or compare `expectedVersion`; two tabs can save sequentially with the second overwriting the first's changes. Locking alone does not reject stale editor content.

**Fix and verify:** require the last-seen version in draft/upload writes, compare it after locking, return 409 for stale edits, and retain unsaved form content. Open two tabs, save different edits in both, and prove that the later stale save cannot silently overwrite the first. Admin Users already demonstrates version checking for its own updates.

### B3. Upload success does not yet guarantee the review form survives navigation

**Priority: medium.** Upload persists the original file and an extraction preview, while its candidate header/item values are initially placed into browser state. The PO fields become durable when the creator saves them. The editor reloads fields from the PO and loads the preview separately; an upload followed by navigation/reload needs an explicit acceptance test to confirm candidates are restored or clearly offered for reapplication.

**Fix and verify:** upload a PDF, refresh without saving, reopen the PO, and ensure the extracted candidates remain available without re-uploading the immutable file. Explain any required Save step clearly.

### B4. Normal duplicate errors do not identify the PO-number field

**Priority: medium; affects the brief's field-highlighting requirement.** The ordinary duplicate precheck in `updateDraft()` throws a string `ConflictException`; the frontend fills `fieldErrors` only from the response's `fields`. The database-race exception handler returns a PO-number field error, so the common precheck and race paths have different UI behavior.

**Fix and verify:** return the same safe `{message, fields: {poNumber: ...}}` shape from both paths and keep the user's values. Upload sample 3 after sample 1 has been saved; check that the number field is highlighted and no existing owner's data is disclosed.

### B5. Deployment cold starts can outlast the browser's normal request timeout

**Priority: medium.** Render's dashboard warns that the free API can take 50 seconds or more to wake. The HTTP client defaults to a 15-second timeout. OCR uploads now have a longer timeout in the concurrent work, but sign-in and ordinary session/health requests still need a clear wake-up/retry experience. Background session recovery helps existing users; it does not guarantee a first-time login completes.

**Fix and verify:** test after an idle period, show a clear waking/retry state, and use deliberate retry/timeouts for idempotent requests. Do not automatically replay a workflow decision after an uncertain network response without first checking its persisted outcome.

### B6. OCR and PDF workload limits need final deployment evidence

**Priority: medium operational risk; OCR itself is optional in the brief.** The new implementation renders pages and uses local Tesseract with a bundled English model, one OCR job at a time, pixel/page/text bounds, and a timeout. These are useful controls. They do not establish that native dependencies, model loading, memory, all four samples, or 20-page inputs work on the free API instance. Native PDF text parsing also runs in the request process rather than a fully isolated worker with its own deadline.

**Fix and verify:** finish OCR tests, test the real sample 4 and an image-only synthetic PO, record field accuracy, time, memory and fallback behavior on Linux/Render. Try two simultaneous uploads and a large or malformed PDF. Keep a reliable manual path when OCR is busy, unavailable, or uncertain. Document English/layout limits and actual results.

### B7. Database constraints and concurrent decisions lack live integration coverage

**Priority: medium, high confidence gap rather than a confirmed workflow defect.** Policy, controller, validation and rejection-service tests use mocks; they cannot exercise PostgreSQL triggers, transaction rollback, unique-index races, or two real Approvers acting concurrently. The health HTTP tests construct the health module without the full authentication stack.

**Fix and verify:** use a separate disposable database to replay migrations and seeds, then test login/current-session enforcement, creator isolation, direct own-PO refusal, resubmission, two concurrent approvals, duplicate insert races, rollback/audit consistency, and append-only histories. Never reset the live database for tests.

### B8. Failed uploads may leave unreferenced storage objects

**Priority: low to medium.** `uploadPdf()` puts the object before the final database transaction. If state changes, a second upload wins, or SQL fails, there is no object deletion/reconciliation path. Keys are content-based within a PO, so repeated identical attempts reuse a key, but different failed uploads can accumulate.

**Fix and verify:** add safe orphan reconciliation or carefully guarded cleanup after a confirmed rollback. Do not delete an object when the transaction outcome is unknown or another committed row might reference it.

### B9. Some serializers still convert integer money through floating point

**Priority: low for ordinary demo amounts.** Storage and core calculations use integer paise, but detail/submission serializers use `Number(value) / 100` and `toFixed(2)`. A local JavaScript check showed `8999999999999910n` paise becoming `89999999999999.09` instead of `.10`. Large derived line amounts can reach this range even though normal header/unit-price inputs are smaller.

**Fix and verify:** format paise using BigInt division/remainder everywhere, as the list serializer already does, and add a high-value round-trip case. Document realistic amount limits rather than claiming all paths avoid floating point.

### B10. The optional OpenAI fallback adds configuration and disclosure requirements

**Priority: medium if enabled; new concurrent work.** A separate chat is adding an OpenAI PDF fallback while another adds local Tesseract OCR. The source now has `OPENAI_KEY`/`OPENAI_MODEL`, an external Responses API request, and an additional extraction-method migration. These additions were not part of the earlier successful build/test result.

**Fix and verify:** review the combined constructor/module/schema/migration changes together, run the full checks, and verify both fallback paths through the same editable review and server validation. Confirm behavior with no OpenAI key, provider timeouts, invalid/refused output, and retry after an uncertain result. The brief permits an AI reader within free limits, but this review has no evidence that the configured API usage satisfies that constraint; do not make external paid API access a prerequisite for the compulsory workflow. Explain that enabling the fallback sends the PDF to OpenAI, and keep the key in the server environment. Documentation must distinguish on-device/local OCR from processing by an external service.

## C. Improvements after submission blockers

- **Reproducible deployment:** no committed Render blueprint or CI workflow currently establishes hosting settings or runs checks before deployment. The dashboard builds the app but does not run the tests. Preserve the verified service commands in deployment documentation and add CI when the code is stable.
- **Hosted seeding:** the shipped seed command deliberately refuses non-local databases. This protects production but means a reviewer cannot reproduce hosted seed setup from that command. Document the separate hosted seed procedure without embedding connection strings.
- **Operational diagnosis:** errors are sanitized, but some unexpected logs retain only type/code and startup failures have one generic message. Add safe context and request IDs so a failed approval can be traced without logging cookies, passwords or document contents.
- **Runtime permissions:** production uses a database connection whose privilege separation was not verified. Confirm that migrations and the running API use appropriate permissions; database triggers do not authenticate an HTTP caller.
- **Account administration:** self-service password recovery and changes are absent. This is outside the required assessment workflow, so it should not delay the core submission.

PostgreSQL expiry is **being handled separately by the author**, as confirmed during this review. It is excluded from the blockers and recommended implementation work here.

## Suggested final order

1. Finish the concurrent edits and freeze one candidate tree.
2. Resolve the cookie/site configuration and verify the four demo accounts in a clean browser.
3. Fix or explicitly disclose the printed-line-amount enforcement gap.
4. Run the final checks and hosted workflow matrix in [testing notes](TESTING.md).
5. Reconcile README claims with the exact tested OCR/PDF behavior and record any remaining limitations.
6. Refresh the merged transcript and manifest, scan intended files/history, and confirm the AI-use disclosure.
7. Commit/push the intended tree and verify both services deploy that commit before the deadline; include the repository link, live link, and demo login details in the actual submission.
