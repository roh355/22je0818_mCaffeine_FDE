import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { AuthSession } from '@po/contracts';
import { AuthContext } from '../auth/auth-context.js';
import { ToastProvider } from '../../components/toast.js';
import { ApiError } from '../../lib/http.js';
import { PurchaseOrderEditorPage } from './purchase-order-editor-page.js';

const { apiRequest } = vi.hoisted(() => ({ apiRequest: vi.fn() }));

vi.mock('../../lib/http.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/http.js')>()),
  // Capability lookups should not consume mocked PO loads or upload responses.
  apiRequest: (path: string, options?: RequestInit) =>
    path === '/api/purchase-orders/openai-fallback'
      ? Promise.resolve({ enabled: false })
      : apiRequest(path, options),
}));

const session: AuthSession = {
  user: {
    id: '10000000-0000-4000-8000-000000000001',
    username: 'creator1',
    displayName: 'Creator One',
    roles: ['CREATOR'],
    status: 'ACTIVE',
  },
  accessExpiresAt: '2026-11-29T12:00:00.000Z',
  sessionExpiresAt: '2026-11-29T20:00:00.000Z',
};

const snapshot = {
  poNumber: 'PO-2026-001',
  poDate: '2026-11-28',
  vendorName: 'Acme Supplies',
  documentTotalPaise: '12345',
  currency: 'INR',
};

type SnapshotItem = {
  position: number;
  sku: string | null;
  description: string | null;
  quantity: string;
  unitPricePaise?: string;
  lineTotalPaise?: string;
};

type MockAction = {
  id: string;
  action: 'APPROVED';
  actor: { username: string; displayName: string };
  fromStatus: 'SUBMITTED';
  toStatus: 'APPROVED';
  remark: string | null;
  occurredAt: string;
  revisionNumber: number;
  snapshot: (typeof snapshot & { items?: SnapshotItem[] }) | null;
};

const baseAction: MockAction = {
  id: 'action-1',
  action: 'APPROVED',
  actor: { username: 'reviewer1', displayName: 'Reviewer One' },
  fromStatus: 'SUBMITTED',
  toStatus: 'APPROVED',
  remark: null,
  occurredAt: '2026-11-28T10:00:00.000Z',
  revisionNumber: 2,
  snapshot: { ...snapshot, items: [] },
};

function makeOrder({
  status = 'APPROVED',
  actions,
}: { status?: 'APPROVED' | 'DRAFT'; actions?: MockAction[] } = {}) {
  const orderActions: MockAction[] = actions ?? [baseAction];
  return {
    id: '20000000-0000-4000-8000-000000000002',
    status,
    version: 2,
    poNumber: 'PO-2026-001',
    poDate: '2026-11-28',
    vendorName: 'Acme Supplies',
    documentTotal: '123.45',
    items: [],
    createdBy: { username: 'creator1', displayName: 'Creator One' },
    extractionStatus: 'EXTRACTED',
    extractionMethod: 'MANUAL',
    extractionPreview: null,
    originalFile: null,
    actions: orderActions,
  };
}

function renderOrder(order: ReturnType<typeof makeOrder>) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <AuthContext.Provider
          value={{
            session,
            loading: false,
            verificationError: null,
            verificationWarning: null,
            checking: false,
            checkSession: async () => {},
            login: async () => {},
            logout: async () => {},
          }}
        >
          <MemoryRouter initialEntries={['/purchase-orders/20000000-0000-4000-8000-000000000002']}>
            <Routes>
              <Route path="/purchase-orders/:id" element={<PurchaseOrderEditorPage />} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function renderNewOrder() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <AuthContext.Provider
          value={{
            session,
            loading: false,
            verificationError: null,
            verificationWarning: null,
            checking: false,
            checkSession: async () => {},
            login: async () => {},
            logout: async () => {},
          }}
        >
          <MemoryRouter initialEntries={['/purchase-orders/new']}>
            <Routes>
              <Route path="/purchase-orders/:id" element={<PurchaseOrderEditorPage />} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

async function openSnapshot() {
  await screen.findByRole('heading', { name: 'PO-2026-001' });
  fireEvent.click(screen.getByText(/View snapshot/));
}

beforeEach(() => {
  vi.mocked(apiRequest).mockReset();
});

afterEach(cleanup);

describe('purchase order action history', () => {
  it('renders a saved snapshot when its legacy payload has no items field', async () => {
    const order = makeOrder({
      actions: [
        {
          ...baseAction,
          snapshot,
        },
      ],
    });
    vi.mocked(apiRequest).mockResolvedValue(order);
    const { container } = renderOrder(order);

    await openSnapshot();

    const fields = container.querySelector('.po-snapshot-fields');
    const rows = container.querySelectorAll('.po-snapshot-table tbody tr');
    expect(fields).not.toBeNull();
    expect(within(fields as HTMLElement).getByText('Acme Supplies')).toBeDefined();
    expect(rows).toHaveLength(0);
  });

  it('shows line items in a snapshot when they are present', async () => {
    const order = makeOrder({
      actions: [
        {
          ...baseAction,
          snapshot: {
            ...snapshot,
            items: [
              {
                position: 1,
                sku: 'SKU-1',
                description: 'Widget A',
                quantity: '2',
                unitPricePaise: '5000',
                lineTotalPaise: '10000',
              },
            ],
          },
        },
      ],
    });
    vi.mocked(apiRequest).mockResolvedValue(order);
    const { container } = renderOrder(order);

    await openSnapshot();

    expect(screen.getByText('Widget A')).toBeDefined();
    expect(container.querySelectorAll('.po-snapshot-table tbody tr')).toHaveLength(1);
  });

  it('shows the fallback when an action has no snapshot', async () => {
    const order = makeOrder({ actions: [{ ...baseAction, snapshot: null }] });
    vi.mocked(apiRequest).mockResolvedValue(order);
    renderOrder(order);

    expect(await screen.findByText('No saved snapshot for this action')).toBeDefined();
  });

  it('shows an empty-history message when there are no actions', async () => {
    const order = makeOrder({ actions: [] });
    vi.mocked(apiRequest).mockResolvedValue(order);
    renderOrder(order);

    expect(await screen.findByText('No actions recorded.')).toBeDefined();
  });

  it('keeps action history hidden while the creator edits a draft', async () => {
    const order = makeOrder({ status: 'DRAFT' });
    vi.mocked(apiRequest).mockResolvedValue(order);
    renderOrder(order);

    await screen.findByRole('heading', { name: 'PO-2026-001' });

    expect(screen.queryByText('Action history')).toBeNull();
  });
});

describe('purchase order creation confirmation', () => {
  it('only confirms a draft after the API returns its persisted CREATED action', async () => {
    const createdDraft = {
      ...makeOrder({ status: 'DRAFT', actions: [] }),
      actions: [
        {
          ...baseAction,
          action: 'CREATED' as const,
          fromStatus: null,
          toStatus: 'DRAFT' as const,
        },
      ],
    };
    vi.mocked(apiRequest).mockResolvedValueOnce(createdDraft).mockResolvedValueOnce(createdDraft);

    renderNewOrder();

    expect(await screen.findByRole('heading', { name: 'PO-2026-001' })).toBeDefined();
    expect(await screen.findByText('Draft created.')).toBeDefined();
    expect(apiRequest).toHaveBeenNthCalledWith(1, '/api/purchase-orders', { method: 'POST' });
  });

  it('shows an error instead of success if the API response does not confirm creation', async () => {
    const unconfirmedDraft = makeOrder({ status: 'DRAFT', actions: [] });
    vi.mocked(apiRequest).mockResolvedValueOnce(unconfirmedDraft);

    renderNewOrder();

    expect(
      await screen.findByText('The server did not confirm that the draft was created.'),
    ).toBeDefined();
    expect(screen.queryByText('Draft created.')).toBeNull();
    expect(apiRequest).toHaveBeenCalledTimes(1);
  });
});

describe('purchase order PDF upload feedback', () => {
  it('populates OCR fields and shows the review warning and OCR success toast', async () => {
    const order = makeOrder({ status: 'DRAFT', actions: [] });
    const extraction = {
      status: 'EXTRACTED',
      method: 'OCR',
      fields: {
        poNumber: 'PO-OCR-1',
        poDate: '2026-11-28',
        vendorName: 'Scanned Vendor',
        documentTotal: '100.00',
        items: [],
      },
      warnings: [
        'Some fields were read using OCR. Check the values against the PDF before submitting.',
      ],
      pageCount: 1,
      textCharacterCount: 100,
    };
    vi.mocked(apiRequest)
      .mockResolvedValueOnce(order)
      .mockResolvedValueOnce({
        purchaseOrder: {
          ...order,
          extractionMethod: 'OCR',
          extractionStatus: 'EXTRACTED',
          originalFile: {
            filename: 'scan.pdf',
            sizeBytes: 100,
            uploadedAt: '2026-11-28T10:00:00.000Z',
          },
        },
        extraction,
      });
    const { container } = renderOrder(order);
    const input = await screen.findByLabelText('Upload a purchase order PDF');
    fireEvent.change(input, {
      target: { files: [new File(['%PDF-'], 'scan.pdf', { type: 'application/pdf' })] },
    });
    expect(await screen.findByText('OCR read')).toBeDefined();
    expect(screen.getByDisplayValue('PO-OCR-1')).toBeDefined();
    expect(screen.getByDisplayValue('Scanned Vendor')).toBeDefined();
    expect(screen.getByText(extraction.warnings[0]!)).toBeDefined();
    expect(container.querySelector('.app-toast.success p')?.textContent).toBe(
      'PDF read using OCR. Review the extracted details.',
    );
    expect(vi.mocked(apiRequest).mock.calls[1]?.[1]).toMatchObject({ timeoutMs: 120_000 });
  });

  it('shows upload errors in a red alert and the replacement toast', async () => {
    const order = makeOrder({ status: 'DRAFT', actions: [] });
    vi.mocked(apiRequest)
      .mockResolvedValueOnce(order)
      .mockRejectedValueOnce(new ApiError(400, 'The selected file is not a PDF.'));
    const { container } = renderOrder(order);

    const input = await screen.findByLabelText('Upload a purchase order PDF');
    fireEvent.change(input, {
      target: { files: [new File(['invalid'], 'purchase-order.pdf', { type: 'application/pdf' })] },
    });

    expect(await screen.findByText('PDF upload failed')).toBeDefined();
    expect(container.querySelector('.po-upload-error')).not.toBeNull();
    expect(container.querySelector('.app-toast.error[role="alert"] p')?.textContent).toBe(
      'The selected file is not a PDF.',
    );
  });

  it('marks extraction warnings as a red alert', async () => {
    const order = makeOrder({ status: 'DRAFT', actions: [] });
    vi.mocked(apiRequest)
      .mockResolvedValueOnce(order)
      .mockResolvedValueOnce({
        purchaseOrder: {
          ...order,
          originalFile: {
            filename: 'purchase-order.pdf',
            sizeBytes: 64,
            uploadedAt: '2026-11-28T10:00:00.000Z',
          },
          extractionStatus: 'EXTRACTED',
        },
        extraction: {
          status: 'EXTRACTED',
          method: 'TEXT_LAYER',
          fields: {
            poNumber: '',
            poDate: '',
            vendorName: '',
            documentTotal: '',
            items: [],
          },
          warnings: ['The extracted line amounts do not match the printed PO total.'],
          pageCount: 1,
          textCharacterCount: 120,
        },
      });
    const { container } = renderOrder(order);

    const input = await screen.findByLabelText('Upload a purchase order PDF');
    fireEvent.change(input, {
      target: { files: [new File(['%PDF-'], 'purchase-order.pdf', { type: 'application/pdf' })] },
    });

    expect(
      await screen.findByText('The extracted line amounts do not match the printed PO total.'),
    ).toBeDefined();
    expect(
      container.querySelector('.po-extraction-preview.has-warnings[role="alert"]'),
    ).not.toBeNull();
  });
});
