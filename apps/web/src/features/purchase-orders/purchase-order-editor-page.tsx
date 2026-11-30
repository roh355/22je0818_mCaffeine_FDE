import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  History,
  Pencil,
  Plus,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { PoAction, PoDraftInput, PoStatus } from '@po/contracts';
import { DatePicker } from '../../components/date-picker.js';
import { useAuth } from '../auth/auth-context.js';
import { API_BASE_URL, apiRequest, ApiError } from '../../lib/http.js';
import { formatPoDate, formatPoMoney } from './po-format.js';
import { backendSuccessMessage, failureToastMessages, useToast } from '../../components/toast.js';

interface PurchaseOrder extends PoDraftInput {
  id: string;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';
  version: number;
  items: (PoDraftInput['items'][number] & { id: string; lineTotal: string })[];
  createdBy: { username: string; displayName: string };
  extractionStatus: 'PENDING' | 'EXTRACTED' | 'UNREADABLE' | 'FAILED';
  extractionMethod: 'TEXT_LAYER' | 'MANUAL' | 'OCR' | 'OPENAI';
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
  method: 'TEXT_LAYER' | 'MANUAL' | 'OCR' | 'OPENAI';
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
  DELETED: 'Draft deleted',
  SUBMITTED: 'Submitted for review',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};
const statusIcons = {
  DRAFT: Pencil,
  SUBMITTED: Send,
  APPROVED: Check,
  REJECTED: X,
};
const statusLabels: Record<PoStatus, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};
function decimalToPaise(value: string): bigint | null {
  const normalized = value.trim();
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(normalized)) return null;
  const [whole = '0', fraction = ''] = normalized.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}
function calculateLineAmountPaise(item: PoDraftInput['items'][number]): bigint | null {
  const quantityText = item.quantity.trim();
  if (!/^\d{1,14}(?:\.\d{1,4})?$/.test(quantityText)) return null;
  const [whole = '0', fraction = ''] = quantityText.split('.');
  const quantityUnits = BigInt(whole) * 10_000n + BigInt(fraction.padEnd(4, '0'));
  const unitPricePaise = decimalToPaise(item.unitPrice);
  if (quantityUnits <= 0n || unitPricePaise === null || unitPricePaise <= 0n) return null;
  return (quantityUnits * unitPricePaise + 5_000n) / 10_000n;
}
function formatPaise(value: bigint | null) {
  if (value === null) return '—';
  return formatPoMoney(`${value / 100n}.${(value % 100n).toString().padStart(2, '0')}`);
}
const toDraft = (po: PurchaseOrder): PoDraftInput => ({
  poNumber: po.poNumber,
  poDate: po.poDate,
  vendorName: po.vendorName,
  documentTotal: po.documentTotal,
  items: po.items.map(({ sku, description, quantity, unitPrice }) => ({
    sku,
    description,
    quantity,
    unitPrice,
  })),
});
function confirmPurchaseOrderStatus(
  response: unknown,
  status: PoStatus,
  id?: string,
): PurchaseOrder {
  if (
    response &&
    typeof response === 'object' &&
    'id' in response &&
    'status' in response &&
    typeof response.id === 'string' &&
    response.status === status &&
    (!id || response.id === id)
  )
    return response as PurchaseOrder;
  throw new Error(`The server did not confirm that the purchase order is ${status.toLowerCase()}.`);
}

function confirmCreatedDraft(response: unknown, username: string): PurchaseOrder {
  const order = confirmPurchaseOrderStatus(response, 'DRAFT');
  const hasCreatedAction = order.actions?.some(
    (action) => action.action === 'CREATED' && action.toStatus === 'DRAFT',
  );
  if (order.createdBy?.username !== username || !hasCreatedAction)
    throw new Error('The server did not confirm that the draft was created.');
  return order;
}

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
export function PurchaseOrderEditorPage() {
  const { id } = useParams();
  const { session } = useAuth();
  const toast = useToast();
  const isNew = id === 'new';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<PoDraftInput>(blankDraft);
  const [rejectionReason, setRejectionReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [deletingDraft, setDeletingDraft] = useState(false);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [fixingPdf, setFixingPdf] = useState(false);
  const [selectedPdf, setSelectedPdf] = useState<File | null>(null);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [extractionPreview, setExtractionPreview] = useState<PdfExtractionPreview | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [createFailed, setCreateFailed] = useState(false);
  const createStarted = useRef(false);
  const canCreate = session?.user.roles.includes('CREATOR') ?? false;
  const openAiFallback = useQuery({
    queryKey: ['openai-fallback'],
    queryFn: async () =>
      (await apiRequest('/api/purchase-orders/openai-fallback')) as { enabled: boolean },
    enabled: canCreate && !!id && !isNew,
    retry: false,
  });
  const query = useQuery({
    queryKey: ['purchase-order', id],
    queryFn: async () => (await apiRequest(`/api/purchase-orders/${id}`)) as PurchaseOrder,
    enabled: !!id && !isNew,
    // A missing or inaccessible PO is a final 4xx response, not a transient failure.
    retry: (failureCount, failure) =>
      failureCount < 2 &&
      (!(failure instanceof ApiError) || failure.status === 0 || failure.status >= 500),
  });
  useEffect(() => {
    if (query.error) toast.showMany(failureToastMessages(query.error), 'error');
  }, [query.error, toast.showMany]);
  const order = query.data;
  const currentStatus = order?.status ?? 'DRAFT';
  const StatusIcon = statusIcons[currentStatus];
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
      const savedDraft = toDraft(order);
      const hasSavedFields =
        Boolean(order.poNumber || order.poDate || order.vendorName || order.documentTotal) ||
        order.items.length > 0;
      setDraft(
        hasSavedFields || !order.extractionPreview ? savedDraft : order.extractionPreview.fields,
      );
      setExtractionPreview(order.extractionPreview);
    }
  }, [order?.id]);

  function update<K extends keyof PoDraftInput>(key: K, value: PoDraftInput[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) => {
      if (key === 'items')
        return Object.fromEntries(
          Object.entries(current).filter(([field]) => !field.startsWith('items')),
        );
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function updateItem(index: number, key: keyof PoDraftInput['items'][number], value: string) {
    setDraft((current) => ({
      ...current,
      items: current.items.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [key]: value } : item,
      ),
    }));
    setFieldErrors((current) => {
      const next = { ...current };
      delete next[`items.${index}.${key}`];
      delete next.items;
      return next;
    });
  }

  function reportFailure(failure: unknown) {
    toast.showMany(failureToastMessages(failure), 'error');
    setFieldErrors(failure instanceof ApiError ? (failure.fields ?? {}) : {});
  }

  function renderFieldError(path: string) {
    const message = fieldErrors[path];
    return message ? (
      <small className="po-field-error sr-only" id={`po-field-error-${path.replaceAll('.', '-')}`}>
        {message}
      </small>
    ) : null;
  }

  async function createBlank() {
    setBusy(true);
    setCreateFailed(false);
    try {
      const response = await apiRequest('/api/purchase-orders', { method: 'POST' });
      const created = confirmCreatedDraft(response, session?.user.username ?? '');
      await queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      toast.show(backendSuccessMessage(response, 'Draft created.'), 'success');
      navigate(`/purchase-orders/${created.id}`, { replace: true });
    } catch (failure) {
      setCreateFailed(true);
      reportFailure(failure);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!isNew || createStarted.current) return;
    createStarted.current = true;
    void createBlank();
  }, [isNew]);

  async function persistDraft() {
    if (!id || isNew) throw new Error('Create a blank PO first.');
    const response = await apiRequest(`/api/purchase-orders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(draft),
    });
    const result = confirmPurchaseOrderStatus(
      response,
      order?.status === 'REJECTED' ? 'REJECTED' : 'DRAFT',
      id,
    );
    setDraft(toDraft(result));
    await queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
    await queryClient.invalidateQueries({ queryKey: ['purchase-order', id] });
    return result;
  }

  async function uploadPdf(file: File) {
    if (!id || isNew) return;
    setUploadingPdf(true);
    setUploadErrors([]);
    const body = new FormData();
    body.append('file', file);
    try {
      const result = (await apiRequest(`/api/purchase-orders/${id}/upload`, {
        method: 'POST',
        body,
        timeoutMs: 120_000,
      })) as { purchaseOrder: PurchaseOrder; extraction: PdfExtractionPreview };
      if (
        result.purchaseOrder.id !== id ||
        !result.purchaseOrder.originalFile ||
        result.purchaseOrder.extractionStatus !== result.extraction.status
      )
        throw new Error('The server did not confirm that the PDF was attached.');
      setExtractionPreview(result.extraction);
      setUploadErrors([]);
      setDraft({ ...result.extraction.fields });
      setFieldErrors({});
      queryClient.setQueryData(['purchase-order', id], result.purchaseOrder);
      await queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      toast.show(
        backendSuccessMessage(
          result,
          result.extraction.status === 'EXTRACTED'
            ? result.extraction.method === 'OCR'
              ? 'PDF read using OCR. Review the extracted details.'
              : 'PDF uploaded and text extracted.'
            : 'PDF uploaded, but no readable text was found. Fill in the PO details manually.',
        ),
        result.extraction.status === 'EXTRACTED' ? 'success' : 'info',
      );
    } catch (failure) {
      setUploadErrors(failureToastMessages(failure));
      reportFailure(failure);
    } finally {
      setUploadingPdf(false);
    }
  }

  async function fixExtractionWithOpenAi() {
    if (!id || isNew || (!selectedPdf && !order?.originalFile) || !openAiFallback.data?.enabled)
      return;
    setFixingPdf(true);
    setUploadErrors([]);
    const body = new FormData();
    if (selectedPdf) body.append('file', selectedPdf);
    try {
      const result = (await apiRequest(`/api/purchase-orders/${id}/fix-extraction`, {
        method: 'POST',
        body,
        timeoutMs: 90_000,
      })) as { purchaseOrder: PurchaseOrder; extraction: PdfExtractionPreview };
      if (
        result.purchaseOrder.id !== id ||
        !result.purchaseOrder.originalFile ||
        result.purchaseOrder.extractionMethod !== 'OPENAI' ||
        result.extraction.method !== 'OPENAI'
      )
        throw new Error('The server did not confirm the OpenAI extraction.');
      setExtractionPreview(result.extraction);
      setDraft({ ...result.extraction.fields });
      setFieldErrors({});
      queryClient.setQueryData(['purchase-order', id], result.purchaseOrder);
      await queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      toast.show(
        result.extraction.status === 'EXTRACTED'
          ? 'OpenAI extracted a draft. Review every field against the PDF.'
          : 'OpenAI could not find PO details. Fill in the form manually.',
        result.extraction.status === 'EXTRACTED' ? 'success' : 'info',
      );
    } catch (failure) {
      setUploadErrors(failureToastMessages(failure));
      reportFailure(failure);
    } finally {
      setFixingPdf(false);
    }
  }

  const canFixPdf = Boolean(
    openAiFallback.data?.enabled &&
    (selectedPdf || order?.originalFile) &&
    extractionPreview?.method !== 'OPENAI',
  );
  const fixButton = () =>
    canFixPdf ? (
      <button
        className="button"
        type="button"
        aria-label="Fix extraction using OpenAI"
        disabled={fixingPdf || uploadingPdf || busy}
        onClick={() => void fixExtractionWithOpenAi()}
      >
        <Sparkles size={14} aria-hidden="true" />
        {fixingPdf ? 'Fixing…' : 'Fix'}
      </button>
    ) : null;

  const pdfHref = id && !isNew ? `${API_BASE_URL}/api/purchase-orders/${id}/file` : '';

  async function save(event?: FormEvent) {
    event?.preventDefault();
    if (uploadingPdf || fixingPdf) return;
    setBusy(true);
    try {
      const result = await persistDraft();
      toast.show(backendSuccessMessage(result, 'Draft saved.'), 'success');
    } catch (failure) {
      reportFailure(failure);
    } finally {
      setBusy(false);
    }
  }

  async function deleteDraft() {
    if (!id || isNew || order?.status !== 'DRAFT' || !editable) return;
    if (
      !window.confirm(
        'Delete this draft? It will disappear from your workspace. Unsaved changes will be lost; its audit record will be retained.',
      )
    )
      return;
    setBusy(true);
    setDeletingDraft(true);
    try {
      const response = await apiRequest(`/api/purchase-orders/${id}`, { method: 'DELETE' });
      if (
        !response ||
        typeof response !== 'object' ||
        !('id' in response) ||
        response.id !== id ||
        !('deleted' in response) ||
        response.deleted !== true
      )
        throw new Error('The server did not confirm that the draft was deleted.');
      await queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      queryClient.removeQueries({ queryKey: ['purchase-order', id] });
      toast.show('Draft deleted.', 'success');
      navigate('/', { replace: true });
    } catch (failure) {
      reportFailure(failure);
    } finally {
      setDeletingDraft(false);
      setBusy(false);
    }
  }

  async function submit() {
    if (!id || isNew || uploadingPdf || fixingPdf) return;
    const lineAmounts = draft.items.map(calculateLineAmountPaise);
    const documentTotalPaise = decimalToPaise(draft.documentTotal);
    if (
      lineAmounts.length > 0 &&
      documentTotalPaise !== null &&
      lineAmounts.every((amount) => amount !== null)
    ) {
      const lineItemsTotalPaise = lineAmounts.reduce((total, amount) => total + amount!, 0n);
      const difference = lineItemsTotalPaise - documentTotalPaise;
      if (difference > 100n || difference < -100n) {
        setFieldErrors((current) => ({
          ...current,
          documentTotal: 'Adjust the PO total or line items.',
        }));
        toast.show('The line item amounts must match the PO total within ₹1.', 'error');
        return;
      }
    }
    setBusy(true);
    try {
      await persistDraft();
      const response = await apiRequest(`/api/purchase-orders/${id}/submit`, { method: 'POST' });
      confirmPurchaseOrderStatus(response, 'SUBMITTED', id);
      toast.show(
        backendSuccessMessage(response, 'Purchase order submitted for review.'),
        'success',
      );
      await queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      await queryClient.invalidateQueries({ queryKey: ['purchase-order', id] });
      navigate('/', { replace: true });
    } catch (failure) {
      reportFailure(failure);
    } finally {
      setBusy(false);
    }
  }

  async function approve() {
    if (!id || isNew) return;
    setDecisionBusy(true);
    try {
      const response = await apiRequest(`/api/purchase-orders/${id}/approve`, { method: 'POST' });
      confirmPurchaseOrderStatus(response, 'APPROVED', id);
      toast.show(backendSuccessMessage(response, 'Purchase order approved.'), 'success');
      await queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      await queryClient.invalidateQueries({ queryKey: ['purchase-order', id] });
      navigate('/', { replace: true });
    } catch (failure) {
      reportFailure(failure);
    } finally {
      setDecisionBusy(false);
    }
  }

  async function reject() {
    if (!id || isNew || !rejectionReason.trim()) return;
    setDecisionBusy(true);
    try {
      const response = await apiRequest(`/api/purchase-orders/${id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectionReason.trim() }),
      });
      confirmPurchaseOrderStatus(response, 'REJECTED', id);
      toast.show(backendSuccessMessage(response, 'Purchase order rejected.'), 'success');
      await queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      await queryClient.invalidateQueries({ queryKey: ['purchase-order', id] });
      navigate('/', { replace: true });
    } catch (failure) {
      reportFailure(failure);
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
        <section
          className="health-panel start-draft-panel"
          role={createFailed ? undefined : 'status'}
        >
          {!createFailed && <p>Opening a blank purchase order…</p>}
          {createFailed && canCreate && (
            <button
              className="button primary fit-content"
              disabled={busy}
              onClick={() => void createBlank()}
            >
              {busy ? 'Creating draft…' : 'Try again'}
            </button>
          )}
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
          : 'The purchase order could not be loaded. Return to the list and try again.';

    return (
      <main className="po-main po-load-error-main">
        <section className="po-load-error">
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
      <div className="page-heading">
        {draft.poNumber && (
          <div>
            <h1>{draft.poNumber}</h1>
          </div>
        )}
        <span className={`po-state ${currentStatus.toLowerCase()}`}>
          <StatusIcon size={12} aria-hidden="true" />
          {currentStatus}
        </span>
      </div>
      {order && !editable ? (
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
                              {(action.snapshot.items ?? []).map((item) => (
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
                    <span className="po-history-no-snapshot">
                      No saved snapshot for this action
                    </span>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="po-history-empty">No actions recorded.</p>
          )}
        </details>
      ) : null}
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
              <p className="muted small">Line items not checked. No line items were recorded.</p>
            )}
          </div>
          {order?.originalFile && (
            <details className="po-pdf-viewer">
              <summary>Read attached PDF · {order.originalFile.filename}</summary>
              <iframe title="Uploaded purchase order PDF" src={pdfHref} />
            </details>
          )}
          {canApprove && (
            <div className="review-actions">
              <div className="review-decision">
                <label>
                  Reason for rejection
                  <textarea
                    value={rejectionReason}
                    maxLength={2000}
                    onChange={(event) => setRejectionReason(event.target.value)}
                    placeholder="Explain what needs to be corrected"
                  />
                </label>
                <div className="inline-actions">
                  <button
                    className="button"
                    disabled={decisionBusy || !rejectionReason.trim()}
                    onClick={() => void reject()}
                  >
                    {decisionBusy ? 'Saving…' : 'Reject with reason'}
                  </button>
                  <button
                    className="button primary"
                    disabled={decisionBusy}
                    onClick={() => void approve()}
                  >
                    {decisionBusy ? 'Saving…' : 'Approve purchase order'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      ) : (
        <form className="po-editor" onSubmit={(event) => void save(event)}>
          <section className="health-panel editor-section po-upload-section">
            <div className="editor-heading">
              <span className="eyebrow">SOURCE PDF</span>
              <span>PDF extraction + OCR · up to 5 MiB</span>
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
                  disabled={uploadingPdf || fixingPdf || busy}
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    if (file) {
                      setSelectedPdf(file);
                      void uploadPdf(file);
                    }
                    event.currentTarget.value = '';
                  }}
                />
                {uploadingPdf && (
                  <span className="muted small">
                    Reading PDF… Scanned pages may take up to 90 seconds.
                  </span>
                )}
              </label>
            )}
            {uploadErrors.length > 0 && (
              <div className="po-upload-error" role="alert">
                <strong>PDF upload failed</strong>
                <ul>
                  {uploadErrors.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
                {fixButton()}
              </div>
            )}
            {extractionPreview && (
              <div
                className={`po-extraction-preview${extractionPreview.warnings.length ? ' has-warnings' : ''}`}
                role={extractionPreview.warnings.length ? 'alert' : 'status'}
              >
                <div>
                  <strong>
                    {extractionPreview.method === 'OPENAI'
                      ? extractionPreview.status === 'EXTRACTED'
                        ? 'OpenAI extraction'
                        : 'No usable PO details found'
                      : extractionPreview.status === 'EXTRACTED'
                        ? extractionPreview.method === 'OCR'
                          ? 'OCR read'
                          : 'Text layer read'
                        : 'No usable PO details found'}
                  </strong>
                  {extractionPreview.method === 'OPENAI' ? (
                    <span>Review the suggested fields against the PDF</span>
                  ) : (
                    <span>
                      {extractionPreview.pageCount} page
                      {extractionPreview.pageCount === 1 ? '' : 's'} ·{' '}
                      {extractionPreview.textCharacterCount.toLocaleString()} characters
                    </span>
                  )}
                </div>
                {extractionPreview.warnings.length > 0 ? (
                  <ul>
                    {extractionPreview.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                ) : null}
                {!uploadErrors.length &&
                  (extractionPreview.warnings.length > 0 ||
                    extractionPreview.status === 'UNREADABLE') &&
                  fixButton()}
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
                  aria-invalid={Boolean(fieldErrors.poNumber)}
                  aria-describedby={fieldErrors.poNumber ? 'po-field-error-poNumber' : undefined}
                  onChange={(event) => update('poNumber', event.target.value)}
                  placeholder="e.g. PO-2026-001"
                />
                {renderFieldError('poNumber')}
              </label>
              <div className="po-date-field">
                <label htmlFor="po-date">Date</label>
                <DatePicker
                  id="po-date"
                  value={draft.poDate}
                  invalid={Boolean(fieldErrors.poDate)}
                  describedBy={fieldErrors.poDate ? 'po-field-error-poDate' : undefined}
                  onChange={(value) => update('poDate', value)}
                />
                {renderFieldError('poDate')}
              </div>
              <label>
                Vendor
                <input
                  value={draft.vendorName}
                  maxLength={255}
                  aria-invalid={Boolean(fieldErrors.vendorName)}
                  aria-describedby={
                    fieldErrors.vendorName ? 'po-field-error-vendorName' : undefined
                  }
                  onChange={(event) => update('vendorName', event.target.value)}
                  placeholder="Vendor name"
                />
                {renderFieldError('vendorName')}
              </label>
              <label>
                Total (₹)
                <input
                  inputMode="decimal"
                  value={draft.documentTotal}
                  aria-invalid={Boolean(fieldErrors.documentTotal)}
                  aria-describedby={
                    fieldErrors.documentTotal ? 'po-field-error-documentTotal' : undefined
                  }
                  onChange={(event) => update('documentTotal', event.target.value)}
                  placeholder="0.00"
                />
                {renderFieldError('documentTotal')}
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
                    aria-invalid={Boolean(fieldErrors[`items.${index}.sku`])}
                    aria-describedby={
                      fieldErrors[`items.${index}.sku`]
                        ? `po-field-error-items-${index}-sku`
                        : undefined
                    }
                    onChange={(event) => updateItem(index, 'sku', event.target.value)}
                    placeholder="SKU-01"
                  />
                  {renderFieldError(`items.${index}.sku`)}
                </label>
                <label>
                  Description
                  <input
                    value={item.description}
                    maxLength={2000}
                    aria-invalid={Boolean(fieldErrors[`items.${index}.description`])}
                    aria-describedby={
                      fieldErrors[`items.${index}.description`]
                        ? `po-field-error-items-${index}-description`
                        : undefined
                    }
                    onChange={(event) => updateItem(index, 'description', event.target.value)}
                    placeholder="Product or service"
                  />
                  {renderFieldError(`items.${index}.description`)}
                </label>
                <label>
                  Quantity
                  <input
                    inputMode="decimal"
                    value={item.quantity}
                    aria-invalid={Boolean(fieldErrors[`items.${index}.quantity`])}
                    aria-describedby={
                      fieldErrors[`items.${index}.quantity`]
                        ? `po-field-error-items-${index}-quantity`
                        : undefined
                    }
                    onChange={(event) => updateItem(index, 'quantity', event.target.value)}
                    placeholder="1"
                  />
                  {renderFieldError(`items.${index}.quantity`)}
                </label>
                <label>
                  Unit price (₹)
                  <input
                    inputMode="decimal"
                    value={item.unitPrice}
                    aria-invalid={Boolean(fieldErrors[`items.${index}.unitPrice`])}
                    aria-describedby={
                      fieldErrors[`items.${index}.unitPrice`]
                        ? `po-field-error-items-${index}-unitPrice`
                        : undefined
                    }
                    onChange={(event) => updateItem(index, 'unitPrice', event.target.value)}
                    placeholder="0.00"
                  />
                  {renderFieldError(`items.${index}.unitPrice`)}
                </label>
                <div className="po-item-amount-cell">
                  <span>Amount (₹)</span>
                  <output aria-label={`Amount for item ${index + 1}`}>
                    {formatPaise(calculateLineAmountPaise(item))}
                  </output>
                </div>
                <button
                  className="icon-button"
                  type="button"
                  aria-label={`Remove item ${index + 1}`}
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
            {fieldErrors.items && (
              <p className="po-field-error sr-only" id="po-field-error-items">
                {fieldErrors.items}
              </p>
            )}
            <button
              type="button"
              className="add-item"
              onClick={() => update('items', [...draft.items, blankItem()])}
            >
              <Plus size={14} /> Add line item
            </button>
            {!draft.items.length && (
              <p className="po-line-items-not-checked" role="status">
                Line items not checked. The PO total will not be compared with line items.
              </p>
            )}
          </section>
          <p className="po-help">
            When line items are provided, quantities and prices must be positive and their total
            must match the document total within ₹1.
          </p>
          <div className="po-form-actions">
            <button className="button" type="submit" disabled={busy || uploadingPdf || fixingPdf}>
              {busy && !deletingDraft ? 'Saving…' : 'Save draft'}
            </button>
            {!isNew && order?.status === 'DRAFT' && editable && (
              <button
                className="button"
                type="button"
                disabled={busy || uploadingPdf || fixingPdf}
                onClick={() => void deleteDraft()}
              >
                <Trash2 size={14} aria-hidden="true" />
                {deletingDraft ? 'Deleting…' : 'Delete draft'}
              </button>
            )}
            <button
              className="button primary"
              type="button"
              disabled={busy || uploadingPdf || fixingPdf}
              onClick={() => void submit()}
            >
              {busy && !deletingDraft ? 'Submitting…' : 'Submit for approval'}
            </button>
          </div>
        </form>
      )}
    </main>
  );
}
