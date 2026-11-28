# Testing and final acceptance

## Recorded verification

The checks below were run on **28 November 2026** with Node.js **24.22.3**. A subsequent combined-source typecheck and production build also passed after the local OCR and OpenAI services were present. Concurrent chats continued working during the review, so a final frozen submission tree still needs its recorded checks.

| Check                      | Recorded result                         | Scope                                                                                                                     |
| -------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`           | Passed                                  | Repeated successfully with local OCR and OpenAI services present                                                          |
| `pnpm build`               | Passed                                  | Repeated successfully with local OCR and OpenAI services present                                                          |
| Domain tests               | 13 passed                               | Exact money parsing/formatting cases                                                                                      |
| Frontend tests             | 18 passed                               | Session recovery, health display, PO editor/history/creation behavior                                                     |
| API tests                  | 41 passed; 5 could not run successfully | Five health HTTP tests hit `listen EPERM` because this sandbox cannot bind localhost ports                                |
| Permission retry           | Not executed                            | Automatic approval review reported a quota failure                                                                        |
| `pnpm format:check`        | Failed                                  | Seven source files reported formatting differences in the final check; documentation formatting can be applied separately |
| Live health screen         | All dependencies operational            | Public API/database/object-store connectivity; no authenticated workflow claimed                                          |
| Render deployment settings | Both services use **On Commit**         | Both dashboards still reported deployed commit `8596f43`                                                                  |
| Credential scan            | No configured long credentials found    | Exact-value scan of intended text files and Git historical blobs; not proof against every unknown secret                  |

The API tests mock database/storage dependencies. PDF fixture tests read the supplied PDFs. The final API run included the OCR tests: 41 passed across eight files; the five health HTTP tests remained blocked by localhost permissions.

## Run the checks

**Hosted login follow-up (28 November):** after configuring the frontend-origin proxy, a diagnostic login as `creator1` returned 200 and `/api/auth/me` returned 200 using the resulting cookies. Both cookies were Secure, HttpOnly, SameSite=Lax, and scoped to `po-approvals-web.onrender.com`. This verifies the HTTP authentication path; a complete browser PO workflow is still separate acceptance work. See [Render deployment](RENDER_DEPLOYMENT.md).

Use the Node version in `.nvmrc`, installed dependencies, and a machine that allows temporary localhost ports:

```sh
pnpm typecheck
pnpm test
pnpm build
pnpm format:check
```

Do not reset the development or hosted database to make tests pass. A future live database integration suite should use its own disposable database.

## Hosted acceptance matrix

These are **remaining acceptance checks**, not claimed successful runs. Use isolated browser profiles for different users. Record the deployed commit, date/time, result, and any test PO numbers. Synthetic disposable demo data should be clearly named.

| Scenario                | Action                                                                       | Required result                                                                                                              |
| ----------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Sign-in persistence     | Sign in, reload, and open a protected route in a clean browser.              | A valid session survives reload; verify with third-party cookies blocked.                                                    |
| Expired/revoked session | Logout or deactivate the test account, then repeat a protected request.      | 401; protected content is unavailable.                                                                                       |
| Role enforcement        | A Creator calls approve/reject directly.                                     | 403, with no state or history change.                                                                                        |
| Creator isolation       | `creator2` lists/opens/edits a PO owned by `creator1`.                       | It is absent from the list; direct access is denied with 404.                                                                |
| Dual-role self decision | `lead1` submits a PO and calls approve/reject on it.                         | Both decisions are forbidden.                                                                                                |
| Clean digital PDF       | Upload `sample_1_digital.pdf`.                                               | Review populated header/items, compare every extracted value with the actual PDF, save, submit, and approve as another user. |
| Header mismatch         | Upload `sample_2_mismatch.pdf`.                                              | Mismatch warning; server refuses submit until totals/fields are corrected.                                                   |
| Duplicate number        | Save sample 1, then upload/save `sample_3_resent.pdf`.                       | Duplicate is rejected across any owner/status; fields stay editable and no existing record details leak.                     |
| Garbled text / OCR      | Upload `sample_4_garbled.pdf`.                                               | Accurate reviewed OCR output if supported, otherwise clear warning and usable manual entry. No invented field values.        |
| Printed line mismatch   | Use a synthetic PDF with qty 1, price ₹100, printed line ₹110, header ₹100.  | Submit is blocked until the original line discrepancy is corrected; current code needs work here.                            |
| Missing/invalid fields  | Omit headers; use zero qty/price, impossible dates, or malformed decimals.   | Server validation and useful field errors.                                                                                   |
| Header-only PO          | Remove all items.                                                            | Explicit “Line items not checked”; no silent arithmetic success.                                                             |
| Tolerance               | Use totals differing by exactly ₹1 and by more than ₹1.                      | Boundary behaves consistently in API and UI.                                                                                 |
| Reject/resubmit         | Submit, reject with a reason, edit as creator, resubmit, then approve.       | Same PO ID; correct immutable submission snapshots and complete actor/time/reason history.                                   |
| Blank rejection reason  | Reject with spaces/empty body.                                               | Rejected request; PO remains submitted.                                                                                      |
| Locked states           | Attempt content edits after submit and after approval.                       | Refused; approved remains final.                                                                                             |
| Competing decisions     | Two Approvers decide one submitted PO concurrently.                          | One decision commits; the other conflicts; one final decision event.                                                         |
| File access             | Reopen original PDF as allowed user, then as unrelated creator.              | Allowed view works; unrelated access is denied.                                                                              |
| Upload/reload           | Upload, then refresh before Save.                                            | Extracted candidates remain recoverable and the immutable original is available.                                             |
| Malformed/large PDF     | Upload a non-PDF, malformed PDF, file over 5 MiB, and PDF over the page cap. | Friendly bounded failure; no process crash or stack trace.                                                                   |
| Slow/cold API           | Start after idle; test an OCR upload.                                        | Clear waiting/retry behavior and no unverified success toast.                                                                |
| Admin Users             | Create a test user; change roles/status; try self-edit and stale version.    | Admin-only access, no self-update, stale conflict, and deactivation revokes sessions.                                        |
| Outage behavior         | Use an isolated environment to interrupt DB/storage.                         | `/health` reports failure and later recovery; errors and logs expose no secrets.                                             |

See [submission review](SUBMISSION_REVIEW.md) for priorities, evidence, and remediation criteria. A demonstration video is optional; a brief recording can preserve the tested creator → submit → approver decision flow for reviewers.
