import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, History, Plus, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { PoAction, PoDraftInput, PoStatus } from '@po/contracts';
import { useAuth } from '../auth/auth-context.js';
import { API_BASE_URL, apiRequest, ApiError, errorMessage } from '../../lib/http.js';
import { formatPoDate, formatPoMoney } from './po-format.js';

interface PurchaseOrder extends PoDraftInput {
  id: string;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';
  version: number;
  items: (PoDraftInput['items'][number] & { id: string; lineTotal: string })[];
  createdBy: { username: string; displayName: string };
  extractionStatus: 'PENDING' | 'EXTRACTED' | 'UNREADABLE' | 'FAILED';
  extractionMethod: 'TEXT_LAYER' | 'MANUAL' | 'OCR';
  extractionPreview: PdfExtractionPreview | null;
  originalFile: { filename: string; sizeBytes: number; uploadedAt: string } | null;
  actions: PurchaseOrderAction[];
}

interface PurchaseOrderAction {
  id: string;
  action: PoAction;
  actor: { username: string; displayName: string };
  fromStatus: PoStatus | null;
  toStatus: PoStatus;
  remark: string | null;
  occurredAt: string;
  revisionNumber: number | null;
  snapshot: PurchaseOrderSnapshot | null;
}

interface PurchaseOrderSnapshot {
  poNumber: string;
  poDate: string;
  vendorName: string;
  documentTotalPaise: string;
  currency: string;
  extractionMethod: string;
  items: {
    position: number;
    sku: string | null;
    description: string | null;
    quantity: string;
    unitPricePaise?: string;
    lineTotalPaise?: string;
  }[];
}

interface PdfExtractionPreview {
  status: 'EXTRACTED' | 'UNREADABLE';
  method: 'TEXT_LAYER' | 'MANUAL';
  fields: PoDraftInput;
  warnings: string[];
  pageCount: number;
  textCharacterCount: number;
}

const blankItem = (): PoDraftInput['items'][number] => ({
  sku: '',
  description: '',
  quantity: '',
  unitPrice: '',
});
const blankDraft = (): PoDraftInput => ({
  poNumber: '',
  poDate: '',
  vendorName: '',
  documentTotal: '',
  items: [blankItem()],
});
const actionLabels: Record<PoAction, string> = {
  CREATED: 'Draft created',
  UPDATED: 'Draft updated',
  SUBMITTED: 'Submitted for review',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};
const statusLabels: Record<PoStatus, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};
const toDraft = (po: PurchaseOrder): PoDraftInput => ({
  poNumber: po.poNumber,
  poDate: po.poDate,
  vendorName: po.vendorName,
  documentTotal: po.documentTotal,
  items: po.items.length
    ? po.items.map(({ sku, description, quantity, unitPrice }) => ({
        sku,
        description,
        quantity,
        unitPrice,
      }))
    : [blankItem()],
});
function formatActionTime(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
}
function formatSnapshotMoney(value: string | undefined) {
  if (!value) return '—';
  const paise = BigInt(value);
  const whole = paise / 100n;
  const fraction = (paise % 100n).toString().padStart(2, '0');
  return formatPoMoney(`${whole}.${fraction}`);
}
const failureMessage = (failure: unknown) => {
  if (failure instanceof ApiError && failure.fields)
    return `${failure.message} ${Object.values(failure.fields).join(' ')}`;
  return errorMessage(failure);
};

export function PurchaseOrderEditorPage() {
  const { id } = useParams();
  const { session } = useAuth();
  const isNew = id === 'new';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<PoDraftInput>(blankDraft);
  const [busy, setBusy] = useState(false);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [extractionPreview, setExtractionPreview] = useState<PdfExtractionPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const canCreate = session?.user.roles.includes('CREATOR') ?? false;
  const query = useQuery({
    queryKey: ['purchase-order', id],
    queryFn: async () => (await apiRequest(`/api/purchase-orders/${id}`)) as PurchaseOrder,
    enabled: !!id && !isNew,
  });
  const order = query.data;
  const editable =
    canCreate &&
    (!order || order.status === 'DRAFT' || order.status === 'REJECTED') &&
    (!order || order.createdBy.username === session?.user.username);
  const canApprove = Boolean(
    session?.user.roles.includes('APPROVER') &&
    order?.status === 'SUBMITTED' &&
    order.createdBy.username !== session.user.username,
  );

  useEffect(() => {
    if (order) {
      setDraft(toDraft(order));
      setExtractionPreview(order.extractionPreview);
    }
  }, [order?.id]);

  function update<K extends keyof PoDraftInput>(key: K, value: PoDraftInput[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setSaved(false);
  }

  function updateItem(index: number, key: keyof PoDraftInput['items'][number], value: string) {
    setDraft((current) => ({
      ...current,
      items: current.items.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [key]: value } : item,
      ),
    }));
    setSaved(false);
  }

  async function createBlank() {
    setBusy(true);
    setError(null);
    try {
      const created = (await apiRequest('/api/purchase-orders', { method: 'POST' })) as {
        id: string;
      };
      await queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      navigate(`/purchase-orders/${created.id}`, { replace: true });
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function persistDraft() {
    if (!id || isNew) throw new Error('Create a blank PO first.');
    const result = (await apiRequest(`/api/purchase-orders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(draft),
    })) as PurchaseOrder;
    setDraft(toDraft(result));
    await queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
    await queryClient.invalidateQueries({ queryKey: ['purchase-order', id] });
    setSaved(true);
    return result;
  }

  async function uploadPdf(file: File) {
    if (!id || isNew) return;
    setUploadingPdf(true);
    setError(null);
    const body = new FormData();
    body.append('file', file);
    try {
      const result = (await apiRequest(`/api/purchase-orders/${id}/upload`, {
        method: 'POST',
        body,
      })) as { purchaseOrder: PurchaseOrder; extraction: PdfExtractionPreview };
      setExtractionPreview(result.extraction);
      queryClient.setQueryData(['purchase-order', id], result.purchaseOrder);
      await queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      setUploadingPdf(false);
    }
  }

  function applyExtraction() {
    if (!extractionPreview) return;
    setDraft({
      ...extractionPreview.fields,
      items: extractionPreview.fields.items.length ? extractionPreview.fields.items : [blankItem()],
    });
    setSaved(false);
  }

  const pdfHref = id && !isNew ? `${API_BASE_URL}/api/purchase-orders/${id}/file` : '';

  async function save(event?: FormEvent) {
    event?.preventDefault();
    if (uploadingPdf) return;
    setBusy(true);
    setError(null);
    try {
      await persistDraft();
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!id || isNew || uploadingPdf) return;
    setBusy(true);
    setError(null);
    try {
      await persistDraft();
      await apiRequest(`/api/purchase-orders/${id}/submit`, { method: 'POST' });
      await queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      await queryClient.invalidateQueries({ queryKey: ['purchase-order', id] });
      navigate('/', { replace: true });
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function approve() {
    if (!id || isNew) return;
    setDecisionBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/purchase-orders/${id}/approve`, { method: 'POST' });
      await queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      await queryClient.invalidateQueries({ queryKey: ['purchase-order', id] });
      navigate('/', { replace: true });
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      setDecisionBusy(false);
    }
  }

  if (isNew)
    return (
      <main className="po-main">
        <Link className="back-link" to="/">
          <ArrowLeft size={14} /> Workspace
        </Link>
        <div className="page-kicker">
          <span className="tiny-square" /> PURCHASE ORDER / NEW
        </div>
        <div className="page-heading">
          <div>
            <h1>Start a blank PO.</h1>
            <p>Create a draft, then add the PO details and line items.</p>
          </div>
        </div>
        {error && (
          <p className="po-error" role="alert">
            {error}
          </p>
        )}
        <section className="health-panel start-draft-panel">
          <p>This manual entry form does not need an uploaded PDF.</p>
          <button
            className="button primary fit-content"
            disabled={!canCreate || busy}
            onClick={() => void createBlank()}
          >
            {busy ? 'Creating draft…' : 'Create blank draft'}
          </button>
        </section>
      </main>
    );

  if (query.isLoading)
    return (
      <main className="po-main">
        <p className="muted">Loading purchase order…</p>
      </main>
    );
  if (query.error) {
    const status = query.error instanceof ApiError ? query.error.status : null;
    const title =
      status === 404
        ? 'Purchase order not found'
        : status === 400
          ? 'This purchase order link is invalid'
          : 'Unable to open this purchase order';
    const description =
      status === 404
        ? 'There isn’t a purchase order available at this address. Check the link or return to the list.'
        : status === 400
          ? 'The PO address is not valid. Return to the list and open the purchase order again.'
          : errorMessage(query.error);

    return (
      <main className="po-main po-load-error-main">
        <section className="po-load-error" role="alert">
          <span className="page-kicker">PURCHASE ORDER</span>
          <h1>{title}</h1>
          <p>{description}</p>
          <Link className="button fit-content" to="/">
            Back to purchase orders
          </Link>
        </section>
      </main>
    );
  }

  return (
    <main className="po-main po-editor-main">
      <Link className="back-link" to="/">
        <ArrowLeft size={14} /> Workspace
      </Link>
      <div className="page-kicker">
        <span className="tiny-square" /> PURCHASE ORDER / {order?.status ?? 'DRAFT'}
      </div>
      <div className="page-heading">
        <div>
          <h1>{draft.poNumber || 'Untitled purchase order'}</h1>
          <p>Enter the details shown on the purchase order.</p>
        </div>
        <span className={`po-state ${order?.status.toLowerCase() ?? 'draft'}`}>
          {order?.status ?? 'DRAFT'}
        </span>
      </div>
      {order ? (
        <details className="po-history">
          <summary>
            <History size={15} aria-hidden="true" />
            <span>Action history</span>
            <span className="po-history-count">{order.actions.length}</span>
          </summary>
          {order.actions.length ? (
            <ol className="po-history-list">
              {order.actions.map((action) => (
                <li key={action.id}>
                  <div className="po-history-event-heading">
                    <strong>{actionLabels[action.action]}</strong>
                    <time dateTime={action.occurredAt}>{formatActionTime(action.occurredAt)}</time>
                  </div>
                  <p>
                    {action.actor.displayName} <span>@{action.actor.username}</span>
                  </p>
                  {action.fromStatus && action.fromStatus !== action.toStatus && (
                    <span className="po-history-transition">
                      {statusLabels[action.fromStatus]}
                      <ArrowRight size={12} aria-hidden="true" />
                      {statusLabels[action.toStatus]}
                    </span>
                  )}
                  {action.remark && <p className="po-history-remark">{action.remark}</p>}
                  {action.snapshot ? (
                    <details className="po-history-snapshot">
                      <summary>
                        View snapshot <span>Revision {action.revisionNumber}</span>
                      </summary>
                      <div className="po-snapshot-content">
                        <dl className="po-snapshot-fields">
                          <div>
                            <dt>PO number</dt>
                            <dd>{action.snapshot.poNumber}</dd>
                          </div>
                          <div>
                            <dt>Date</dt>
                            <dd>{formatPoDate(action.snapshot.poDate)}</dd>
                          </div>
                          <div>
                            <dt>Vendor</dt>
                            <dd>{action.snapshot.vendorName}</dd>
                          </div>
                          <div>
                            <dt>Total</dt>
                            <dd>{formatSnapshotMoney(action.snapshot.documentTotalPaise)}</dd>
                          </div>
                        </dl>
                        <div className="po-snapshot-table-wrap">
                          <table className="po-snapshot-table">
                            <thead>
                              <tr>
                                <th>Item</th>
                                <th>SKU</th>
                                <th>Qty</th>
                                <th>Unit price</th>
                                <th>Line total</th>
                              </tr>
                            </thead>
                            <tbody>
                              {action.snapshot.items.map((item) => (
                                <tr key={item.position}>
                                  <td>
                                    <strong>{item.description || '—'}</strong>
                                  </td>
                                  <td>{item.sku || '—'}</td>
                                  <td>{item.quantity}</td>
                                  <td>{formatSnapshotMoney(item.unitPricePaise)}</td>
                                  <td>{formatSnapshotMoney(item.lineTotalPaise)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </details>
                  ) : (
                    <span className="po-history-no-snapshot">No saved snapshot for this action</span>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="po-history-empty">No actions recorded.</p>
          )}
        </details>
      ) : null}
      {error && (
        <p className="po-error" role="alert">
          {error}
        </p>
      )}
      {saved && (
        <p className="po-saved" role="status">
          Draft saved.
        </p>
      )}
      {!editable ? (
        <section className="health-panel po-review-panel">
          <div className="review-details">
            <div>
              <span className="eyebrow">VENDOR</span>
              <strong>{order?.vendorName || '—'}</strong>
            </div>
            <div>
              <span className="eyebrow">DATE</span>
              <strong>{formatPoDate(order?.poDate ?? '')}</strong>
            </div>
            <div>
              <span className="eyebrow">CREATED BY</span>
              <strong>{order?.createdBy.displayName}</strong>
            </div>
            <div>
              <span className="eyebrow">TOTAL</span>
              <strong>{formatPoMoney(order?.documentTotal ?? '')}</strong>
            </div>
          </div>
          <div className="review-items">
            <div className="editor-heading">
              <span className="eyebrow">LINE ITEMS</span>
              <span>{order?.items.length ?? 0} items</span>
            </div>
            {order?.items.length ? (
              <div className="po-detail-table-wrap">
                <table className="po-detail-table">
                  <colgroup>
                    <col className="po-detail-description-col" />
                    <col className="po-detail-sku-col" />
                    <col className="po-detail-quantity-col" />
                    <col className="po-detail-price-col" />
                    <col className="po-detail-total-col" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th scope="col">Item</th>
                      <th scope="col">SKU</th>
                      <th scope="col" className="po-numeric-cell">
                        Qty
                      </th>
                      <th scope="col" className="po-numeric-cell">
                        Unit price
                      </th>
                      <th scope="col" className="po-numeric-cell">
                        Line total
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {order.items.map((item, index) => (
                      <tr key={item.id}>
                        <td className="po-detail-description">
                          {item.description || `Item ${index + 1}`}
                        </td>
                        <td className="po-detail-sku">{item.sku || '—'}</td>
                        <td className="po-numeric-cell">{item.quantity || '—'}</td>
                        <td className="po-numeric-cell">{formatPoMoney(item.unitPrice)}</td>
                        <td className="po-numeric-cell po-detail-total">
                          {formatPoMoney(item.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted small">No line items recorded.</p>
            )}
          </div>
          {order?.originalFile && (
            <details className="po-pdf-viewer">
              <summary>Read attached PDF · {order.originalFile.filename}</summary>
              <iframe title="Uploaded purchase order PDF" src={pdfHref} />
            </details>
          )}
          <div className="review-actions">
            <span className="muted small">Submitted PO content is locked.</span>
            {canApprove && (
              <button
                className="button primary"
                disabled={decisionBusy}
                onClick={() => void approve()}
              >
                {decisionBusy ? 'Approving…' : 'Approve purchase order'}
              </button>
            )}
          </div>
        </section>
      ) : (
        <form className="po-editor" onSubmit={(event) => void save(event)}>
          <section className="health-panel editor-section po-upload-section">
            <div className="editor-heading">
              <span className="eyebrow">SOURCE PDF</span>
              <span>Text layer extraction · up to 5 MiB</span>
            </div>
            {order?.originalFile ? (
              <div className="po-uploaded-file">
                <span>Attached: {order.originalFile.filename}</span>
                <a href={pdfHref} target="_blank" rel="noreferrer">
                  Open PDF
                </a>
              </div>
            ) : (
              <label className="po-file-picker">
                Upload a purchase order PDF
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  disabled={uploadingPdf || busy}
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    if (file) void uploadPdf(file);
                    event.currentTarget.value = '';
                  }}
                />
                <span className="muted small">
                  {uploadingPdf
                    ? 'Uploading and reading PDF…'
                    : 'Select a PDF to extract details into a reviewable draft.'}
                </span>
              </label>
            )}
            {extractionPreview && (
              <div className="po-extraction-preview" role="status">
                <div>
                  <strong>
                    {extractionPreview.status === 'EXTRACTED'
                      ? 'Text layer read'
                      : 'No readable text layer'}
                  </strong>
                  <span>
                    {extractionPreview.pageCount} page{extractionPreview.pageCount === 1 ? '' : 's'}{' '}
                    · {extractionPreview.textCharacterCount.toLocaleString()} characters
                  </span>
                </div>
                {extractionPreview.warnings.length > 0 ? (
                  <ul>
                    {extractionPreview.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                ) : (
                  <p>Review the extracted fields and line items before saving.</p>
                )}
                <button className="button" type="button" onClick={applyExtraction}>
                  Apply extracted details
                </button>
              </div>
            )}
            {order?.originalFile && (
              <details className="po-pdf-viewer">
                <summary>Read uploaded PDF</summary>
                <iframe title="Uploaded purchase order PDF" src={pdfHref} />
              </details>
            )}
          </section>
          <section className="health-panel editor-section">
            <div className="editor-heading">
              <span className="eyebrow">PO DETAILS</span>
              <span>Required before submit</span>
            </div>
            <div className="po-fields">
              <label>
                Number
                <input
                  value={draft.poNumber}
                  maxLength={100}
                  onChange={(event) => update('poNumber', event.target.value)}
                  placeholder="e.g. PO-2026-001"
                />
              </label>
              <label>
                Date
                <input
                  type="date"
                  value={draft.poDate}
                  onChange={(event) => update('poDate', event.target.value)}
                />
              </label>
              <label>
                Vendor
                <input
                  value={draft.vendorName}
                  maxLength={255}
                  onChange={(event) => update('vendorName', event.target.value)}
                  placeholder="Vendor name"
                />
              </label>
              <label>
                Total (₹)
                <input
                  inputMode="decimal"
                  value={draft.documentTotal}
                  onChange={(event) => update('documentTotal', event.target.value)}
                  placeholder="0.00"
                />
              </label>
            </div>
          </section>
          <section className="health-panel editor-section">
            <div className="editor-heading">
              <span className="eyebrow">LINE ITEMS</span>
              <span>Amounts in INR</span>
            </div>
            {draft.items.map((item, index) => (
              <div className="po-item-editor" key={index}>
                <label>
                  Item / SKU
                  <input
                    value={item.sku}
                    maxLength={100}
                    onChange={(event) => updateItem(index, 'sku', event.target.value)}
                    placeholder="SKU-01"
                  />
                </label>
                <label>
                  Description
                  <input
                    value={item.description}
                    maxLength={2000}
                    onChange={(event) => updateItem(index, 'description', event.target.value)}
                    placeholder="Product or service"
                  />
                </label>
                <label>
                  Quantity
                  <input
                    inputMode="decimal"
                    value={item.quantity}
                    onChange={(event) => updateItem(index, 'quantity', event.target.value)}
                    placeholder="1"
                  />
                </label>
                <label>
                  Unit price (₹)
                  <input
                    inputMode="decimal"
                    value={item.unitPrice}
                    onChange={(event) => updateItem(index, 'unitPrice', event.target.value)}
                    placeholder="0.00"
                  />
                </label>
                <button
                  className="icon-button"
                  type="button"
                  aria-label={`Remove item ${index + 1}`}
                  disabled={draft.items.length === 1}
                  onClick={() =>
                    update(
                      'items',
                      draft.items.filter((_, itemIndex) => itemIndex !== index),
                    )
                  }
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="add-item"
              onClick={() => update('items', [...draft.items, blankItem()])}
            >
              <Plus size={14} /> Add line item
            </button>
          </section>
          <p className="po-help">
            Enter at least one complete line item. The line totals must match the document total
            within ₹1.
          </p>
          <div className="po-form-actions">
            <button className="button" type="submit" disabled={busy || uploadingPdf}>
              {busy ? 'Saving…' : 'Save draft'}
            </button>
            <button
              className="button primary"
              type="button"
              disabled={busy || uploadingPdf}
              onClick={() => void submit()}
            >
              {busy ? 'Submitting…' : 'Submit for approval'}
            </button>
          </div>
        </form>
      )}
    </main>
  );
}
