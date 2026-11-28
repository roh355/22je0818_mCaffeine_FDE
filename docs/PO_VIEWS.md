# Purchase order tabs

The PO register and Users page share one navigation bar. Tabs are links with a visible underline and `aria-current`; they support keyboard focus, browser history, and direct URLs. The bar scrolls horizontally on narrow screens. Role combinations show every applicable tab.

| Tab            | Required current role | Entries                                                                           |
| -------------- | --------------------- | --------------------------------------------------------------------------------- |
| All            | ADMIN                 | Every submitted, approved, or rejected PO; drafts are excluded.                   |
| Mine           | CREATOR               | POs created by the signed-in user, in every state.                                |
| Pending review | APPROVER              | Every currently submitted PO. The creator cannot decide their own PO.             |
| Reviewed       | APPROVER              | Currently approved/rejected POs with a persisted approval/rejection by this user. |
| Users          | ADMIN                 | User roles/status management, with the signed-in user's own row read-only.        |

Drafts are private to their creator while that account has Creator. Admin adds no draft visibility, including direct detail/PDF links. An Admin+Creator can see their own drafts in Mine; All always excludes drafts.

The first available PO tab is the default, in the order above. Admin does not automatically grant the Creator or Approver tabs. A requested tab outside the user's current roles displays an unavailable-view message; the API independently rejects unauthorized tab access. Accounts with no roles see an access message without fetching a PO list.

## Register

Each row displays PO number, item count, vendor, PO date, creator (outside Mine), INR total, and status. PO numbers and View/Edit links open the scoped detail route. The existing Approve action appears only for a submitted PO created by someone else when the actor has Approver. The backend policy remains authoritative.

- PO search matches the PO number. The status filter, selected tab, search, and page are reflected in the URL.
- Results and counts are scoped in the API before pagination. Twenty entries are shown per page; the API permits at most fifty. Lists refresh every thirty seconds and on focus.
- Mine groups Draft/Rejected first, Submitted next, and Approved last. Each group is ordered by newest update, then UUID for a stable tie-break. Group counts and database skip/take produce the requested page; the browser does not reorder a partially loaded page.
- Other views sort by newest update, then UUID. Search/status filters apply inside the selected role scope.
- Money is serialized from integer paise as exact decimal strings and formatted without converting through floating point. PO dates are displayed day-month-year without timezone conversion.
- Loading, request failure/retry, no entries, and no matching search results have separate states. The list response uses a shared Zod schema. Row payloads contain summary fields and item counts, rather than full item/action history.

## Routes

PO view links use `/?tab=ALL`, `/?tab=MINE`, `/?tab=PENDING_REVIEW`, or `/?tab=REVIEWED`. Optional browser parameters are `q`, `status`, and `page`. Users lives at `/users`, protected by the existing Admin route/API guards.

The API accepts `GET /api/purchase-orders?tab=MINE&search=&page=1&perPage=20`, with an optional `status`. Responses contain `{ items, total, page, perPage }`. A repeatable-read transaction keeps group counts and page rows consistent.

## Evidence

Workspace TypeScript checks and production builds passed. The Creator view was inspected in a separate browser tab using existing seeded entries. No automated tests were added or run for this UI work.
