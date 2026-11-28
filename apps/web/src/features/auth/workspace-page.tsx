import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  Inbox,
  Search,
} from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  PO_TABS,
  purchaseOrderListResponseSchema,
  type PoTab,
} from '@po/contracts';
import { useAuth } from './auth-context.js';
import { apiRequest, errorMessage } from '../../lib/http.js';
import { resolvePoTab, WorkspaceTabs } from '../purchase-orders/workspace-tabs.js';
import { formatPoDate, formatPoMoney } from '../purchase-orders/po-format.js';

const descriptions: Record<PoTab, string> = {
  ALL: 'Every purchase order across the workspace.',
  MINE: 'Purchase orders created by you, from draft to approval.',
  PENDING_REVIEW: 'Submitted purchase orders awaiting a decision.',
  REVIEWED: 'Approved or rejected purchase orders you have actioned.',
};
const stateLabels = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

export function WorkspacePage() {
  const { session } = useAuth();
  const roles = session?.user.roles ?? [];
  const canCreate = roles.includes('CREATOR');
  const canApprove = roles.includes('APPROVER');
  const [params, setParams] = useSearchParams();
  const tab = resolvePoTab(roles, params.get('tab'));
  const search = params.get('q') ?? '';
  const requestedPage = Number(params.get('page') ?? '1');
  const page =
    Number.isInteger(requestedPage) && requestedPage > 0 && requestedPage <= 100_000
      ? requestedPage
      : 1;
  const [searchInput, setSearchInput] = useState(search);
  const [actionId, setActionId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  useEffect(() => {
    setSearchInput(search);
    setActionError(null);
  }, [search, tab]);

  const list = useQuery({
    queryKey: ['purchase-orders', session?.user.id, tab, search, page],
    queryFn: async ({ signal }) => {
      const query = new URLSearchParams({ tab: tab!, search, page: String(page), perPage: '20' });
      return purchaseOrderListResponseSchema.parse(
        await apiRequest(`/api/purchase-orders?${query}`, { signal }),
      );
    },
    enabled: !!tab,
    retry: false,
    refetchInterval: 30_000,
  });

  function filter(next: { search?: string; page?: number }) {
    if (!tab) return;
    const query = new URLSearchParams({ tab });
    const nextSearch = next.search ?? search;
    if (nextSearch) query.set('q', nextSearch);
    if (next.page && next.page > 1) query.set('page', String(next.page));
    setParams(query);
  }

  async function startDraft() {
    setCreating(true);
    setActionError(null);
    try {
      const created = (await apiRequest('/api/purchase-orders', { method: 'POST' })) as {
        id: string;
      };
      await queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      navigate(`/purchase-orders/${created.id}`);
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setCreating(false);
    }
  }

  async function approve(id: string) {
    setActionId(id);
    setActionError(null);
    try {
      await apiRequest(`/api/purchase-orders/${id}/approve`, { method: 'POST' });
      await queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setActionId(null);
    }
  }

  const rows = list.data?.items ?? [];
  const total = list.data?.total ?? 0;
  const filtered = !!search;
  const activeLabel = PO_TABS.find((candidate) => candidate.key === tab)?.label;
  const hasRoles = roles.length > 0;

  return (
    <main className="po-main register-main">
      <div className="page-kicker">
        <span className="tiny-square" /> WORKSPACE / PURCHASE ORDERS
      </div>
      <div className="page-heading register-heading">
        <div>
          <h1>Purchase orders</h1>
          <p>{tab ? descriptions[tab] : 'Select an available workspace view.'}</p>
        </div>
        {canCreate && (
          <button className="button primary" disabled={creating} onClick={() => void startDraft()}>
            <FilePlus2 size={14} />
            {creating ? 'Creating…' : 'New purchase order'}
          </button>
        )}
      </div>
      {hasRoles ? (
        <section
          className="health-panel po-register"
          aria-label={activeLabel ? `${activeLabel} purchase orders` : 'Purchase orders'}
        >
          <WorkspaceTabs
            selected={tab}
            search={
              tab && (
                <form
                  className="tab-search"
                  role="search"
                  onSubmit={(event) => {
                    event.preventDefault();
                    filter({ search: searchInput.trim() });
                  }}
                >
                  <label className="sr-only" htmlFor="po-search">
                    Search purchase orders by number
                  </label>
                  <input
                    id="po-search"
                    value={searchInput}
                    maxLength={120}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder="Search PO number"
                  />
                  <button className="button tab-search-submit" type="submit">
                    <Search size={14} aria-hidden="true" />
                    Search
                  </button>
                </form>
              )
            }
          />
          {!tab ? (
            <div className="po-empty">
              <Inbox size={22} strokeWidth={1.4} />
              <h2>This view is unavailable.</h2>
              <p>Choose a tab above that matches your current roles.</p>
            </div>
          ) : (
            <>
              {actionError && (
                <p className="po-error" role="alert">
                  {actionError}
                </p>
              )}
              {list.isPending ? (
                <p className="panel-message muted" role="status">
                  Loading purchase orders…
                </p>
              ) : list.isError ? (
                <div className="register-error" role="alert">
                  <p>{errorMessage(list.error)}</p>
                  <button className="button" onClick={() => void list.refetch()}>
                    Try again
                  </button>
                </div>
              ) : !rows.length ? (
                <div className="po-empty">
                  <Inbox size={24} strokeWidth={1.3} />
                  <h2>
                    {filtered
                      ? 'No matching purchase orders.'
                      : tab === 'PENDING_REVIEW'
                        ? 'The review queue is clear.'
                        : tab === 'REVIEWED'
                          ? 'No reviewed purchase orders yet.'
                          : 'No purchase orders here yet.'}
                  </h2>
                  <p>
                    {filtered
                      ? 'Try a different PO number.'
                      : tab === 'MINE'
                        ? 'Create a purchase order to start your register.'
                        : tab === 'REVIEWED'
                          ? 'Your approved and rejected decisions will appear here.'
                          : 'New entries will appear in this view.'}
                  </p>
                  {filtered && (
                    <button
                      className="button"
                      onClick={() => {
                        setSearchInput('');
                        filter({ search: '' });
                      }}
                    >
                      Clear filters
                    </button>
                  )}
                </div>
              ) : (
                <div className="po-table-wrap">
                  <table className="po-table register-table">
                    <caption className="sr-only">
                      {activeLabel} purchase orders, page {page}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Number</th>
                        <th scope="col">Vendor</th>
                        <th scope="col">Date</th>
                        {tab !== 'MINE' && <th scope="col">Created by</th>}
                        <th scope="col" className="amount-heading">
                          Total · INR
                        </th>
                        <th scope="col">Status</th>
                        <th scope="col">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((po) => {
                        const own = po.createdBy.id === session?.user.id;
                        const editable =
                          canCreate && own && (po.status === 'DRAFT' || po.status === 'REJECTED');
                        return (
                          <tr
                            key={po.id}
                            className={po.status === 'APPROVED' ? 'approved-row' : undefined}
                          >
                            <td>
                              <Link
                                className="po-number po-entry-link"
                                to={`/purchase-orders/${po.id}`}
                              >
                                {po.poNumber || 'Untitled draft'}
                              </Link>
                              <span className="po-subline">
                                {po.itemCount} {po.itemCount === 1 ? 'item' : 'items'}
                                {own && tab !== 'MINE' ? ' · Created by you' : ''}
                              </span>
                            </td>
                            <td className="vendor-cell">
                              {po.vendorName || <span className="muted">Vendor not set</span>}
                            </td>
                            <td className="date-cell">{formatPoDate(po.poDate)}</td>
                            {tab !== 'MINE' && (
                              <td>
                                <span className="creator-name">{po.createdBy.displayName}</span>
                                <span className="po-subline">{po.createdBy.username}</span>
                              </td>
                            )}
                            <td className="po-amount">{formatPoMoney(po.documentTotal)}</td>
                            <td>
                              <span className={`po-state ${po.status.toLowerCase()}`}>
                                <span className="state-dot" aria-hidden="true" />
                                {stateLabels[po.status]}
                              </span>
                            </td>
                            <td className="po-row-action">
                              <Link
                                className="entry-open"
                                to={`/purchase-orders/${po.id}`}
                                aria-label={`${editable ? 'Edit' : 'View'} ${po.poNumber || 'untitled purchase order'}`}
                              >
                                {editable ? 'Edit' : 'View'}
                                <ArrowUpRight size={12} />
                              </Link>
                              {canApprove && po.status === 'SUBMITTED' && !own && (
                                <button
                                  className="button approve-button"
                                  disabled={actionId !== null}
                                  onClick={() => void approve(po.id)}
                                >
                                  <Check size={12} />
                                  {actionId === po.id ? 'Approving…' : 'Approve'}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {list.data && !list.isError && (
                <div className="panel-footer register-pagination">
                  <span>
                    {total
                      ? `${(page - 1) * 20 + 1}–${Math.min(page * 20, total)} of ${total} purchase orders`
                      : '0 purchase orders'}
                  </span>
                  <div className="inline-actions">
                    <span>
                      Page {page} of {Math.max(1, Math.ceil(total / 20))}
                    </span>
                    <button
                      className="button"
                      aria-label="Previous page"
                      disabled={page <= 1 || list.isFetching}
                      onClick={() => filter({ page: page - 1 })}
                    >
                      <ChevronLeft size={13} />
                    </button>
                    <button
                      className="button"
                      aria-label="Next page"
                      disabled={page * 20 >= total || list.isFetching}
                      onClick={() => filter({ page: page + 1 })}
                    >
                      <ChevronRight size={13} />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      ) : (
        <section className="health-panel">
          <p className="panel-message muted">
            No workspace roles are assigned. Contact an administrator for access.
          </p>
        </section>
      )}
      {tab === 'PENDING_REVIEW' && (
        <p className="workspace-note">
          You can view your own submitted orders here. Another approver must approve or reject them.
        </p>
      )}
    </main>
  );
}
