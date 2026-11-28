import type { PoStatus, Role } from '@po/contracts';

export const seedUsers: {
  id: string;
  username: string;
  displayName: string;
  roles: Role[];
}[] = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    username: 'creator1',
    displayName: 'Demo Creator One',
    roles: ['CREATOR'],
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    username: 'creator2',
    displayName: 'Demo Creator Two',
    roles: ['CREATOR'],
  },
  {
    id: '10000000-0000-4000-8000-000000000003',
    username: 'approver1',
    displayName: 'Demo Approver',
    roles: ['APPROVER'],
  },
  {
    id: '10000000-0000-4000-8000-000000000004',
    username: 'lead1',
    displayName: 'Demo Team Lead',
    roles: ['CREATOR', 'APPROVER'],
  },
  {
    id: '10000000-0000-4000-8000-000000000005',
    username: 'admin1',
    displayName: 'Demo Administrator',
    roles: ['ADMIN'],
  },
];

export interface SeedLineItem {
  sku: string;
  description: string;
  quantity: number;
  unitPricePaise: number;
}

export interface SeedPurchaseOrder {
  id: string;
  poNumber: string;
  poDate: string;
  vendorName: string;
  creatorUsername: 'creator1' | 'creator2' | 'lead1';
  status: PoStatus;
  sampleFile: 'sample_1_digital.pdf' | 'sample_2_mismatch.pdf' | 'sample_4_garbled.pdf';
  printedTotalPaise?: number;
  rejectionReason?: string;
  lineItems: SeedLineItem[];
}

// Synthetic, manually populated demo records. PDFs are the supplied attachments;
// their printed fields are not represented as the source of these fixture values.
export const seedPurchaseOrders: SeedPurchaseOrder[] = [
  {
    id: '20000000-0000-4000-8000-000000000001',
    poNumber: 'DEMO-2026-001',
    poDate: '2026-11-15',
    vendorName: 'Demo Packaging Supplies',
    creatorUsername: 'creator1',
    status: 'DRAFT',
    sampleFile: 'sample_1_digital.pdf',
    lineItems: [
      {
        sku: 'PKG-001',
        description: 'Corrugated shipping cartons',
        quantity: 500,
        unitPricePaise: 2800,
      },
      {
        sku: 'PKG-002',
        description: 'Paper cushioning rolls',
        quantity: 40,
        unitPricePaise: 32000,
      },
      { sku: 'PKG-003', description: 'Printed packing tape', quantity: 100, unitPricePaise: 8500 },
    ],
  },
  {
    id: '20000000-0000-4000-8000-000000000002',
    poNumber: 'DEMO-2026-002',
    poDate: '2026-11-16',
    vendorName: 'Demo Personal Care Wholesale',
    creatorUsername: 'creator2',
    status: 'DRAFT',
    sampleFile: 'sample_2_mismatch.pdf',
    printedTotalPaise: 14250000,
    lineItems: [
      { sku: 'CARE-001', description: 'Body wash 200 ml', quantity: 500, unitPricePaise: 12000 },
      {
        sku: 'CARE-002',
        description: 'Face cleanser 100 ml',
        quantity: 300,
        unitPricePaise: 15000,
      },
      {
        sku: 'CARE-003',
        description: 'Travel body lotion 50 ml',
        quantity: 300,
        unitPricePaise: 6500,
      },
    ],
  },
  {
    id: '20000000-0000-4000-8000-000000000003',
    poNumber: 'DEMO-2026-003',
    poDate: '2026-11-17',
    vendorName: 'Demo Office Essentials',
    creatorUsername: 'creator1',
    status: 'SUBMITTED',
    sampleFile: 'sample_1_digital.pdf',
    lineItems: [
      { sku: 'OFF-001', description: 'A4 paper reams', quantity: 80, unitPricePaise: 27500 },
      { sku: 'OFF-002', description: 'Black printer toner', quantity: 12, unitPricePaise: 185000 },
      {
        sku: 'OFF-003',
        description: 'Archival document folders',
        quantity: 200,
        unitPricePaise: 3500,
      },
    ],
  },
  {
    id: '20000000-0000-4000-8000-000000000004',
    poNumber: 'DEMO-2026-004',
    poDate: '2026-11-18',
    vendorName: 'Demo Display Works',
    creatorUsername: 'creator2',
    status: 'REJECTED',
    sampleFile: 'sample_1_digital.pdf',
    rejectionReason:
      'Please confirm the display dimensions and correct the item description before resubmitting.',
    lineItems: [
      {
        sku: 'DSP-001',
        description: 'Counter display stand',
        quantity: 25,
        unitPricePaise: 245000,
      },
      { sku: 'DSP-002', description: 'Shelf label strips', quantity: 150, unitPricePaise: 4200 },
      {
        sku: 'DSP-003',
        description: 'Product information inserts',
        quantity: 1000,
        unitPricePaise: 650,
      },
    ],
  },
  {
    id: '20000000-0000-4000-8000-000000000005',
    poNumber: 'DEMO-2026-005',
    poDate: '2026-11-19',
    vendorName: 'Demo Warehouse Equipment',
    creatorUsername: 'lead1',
    status: 'SUBMITTED',
    sampleFile: 'sample_4_garbled.pdf',
    lineItems: [
      {
        sku: 'WH-001',
        description: 'Stackable storage bins',
        quantity: 120,
        unitPricePaise: 18500,
      },
      { sku: 'WH-002', description: 'Steel shelving units', quantity: 8, unitPricePaise: 625000 },
      {
        sku: 'WH-003',
        description: 'Warehouse location labels',
        quantity: 500,
        unitPricePaise: 1800,
      },
    ],
  },
  {
    id: '20000000-0000-4000-8000-000000000006',
    poNumber: 'DEMO-2026-006',
    poDate: '2026-11-20',
    vendorName: 'Demo Label and Print',
    creatorUsername: 'lead1',
    status: 'APPROVED',
    sampleFile: 'sample_1_digital.pdf',
    lineItems: [
      { sku: 'LBL-001', description: 'Product label sheets', quantity: 2000, unitPricePaise: 450 },
      { sku: 'LBL-002', description: 'Shipping label rolls', quantity: 60, unitPricePaise: 17500 },
      {
        sku: 'LBL-003',
        description: 'Thermal printer ribbons',
        quantity: 30,
        unitPricePaise: 32000,
      },
    ],
  },
];
