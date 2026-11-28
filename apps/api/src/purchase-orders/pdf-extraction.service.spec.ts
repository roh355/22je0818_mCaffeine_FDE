import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fixturePdf } from '../../test/pdf-fixture.js';
import { PdfOcrService, type OcrResult } from './pdf-ocr.service.js';
import {
  normalizeExtractedMoney,
  parsePoDate,
  PdfExtractionService,
} from './pdf-extraction.service.js';

const sample = (name: string) =>
  readFileSync(new URL(`../../../../samples/${name}`, import.meta.url));

describe('purchase order PDF extraction regression samples', () => {
  const recognize = vi.fn<PdfOcrService['recognize']>();
  const extraction = new PdfExtractionService({ recognize } as unknown as PdfOcrService);
  beforeEach(() => recognize.mockReset().mockResolvedValue({ pages: [], warnings: [] }));

  it('extracts header fields, Indian currency, line items, and DMY date from the digital sample', async () => {
    const result = await extraction.extract(sample('sample_1_digital.pdf'));
    expect(result.status).toBe('EXTRACTED');
    expect(result.method).toBe('TEXT_LAYER');
    expect(recognize).not.toHaveBeenCalled();
    expect(result.fields).toMatchObject({
      poNumber: 'PO-2026-001',
      poDate: '2026-11-15',
      vendorName: 'ABC Industries',
      documentTotal: '254200.00',
    });
    expect(result.fields.items).toHaveLength(5);
    expect(result.fields.items[3]?.description).toContain('Walnut Shell 250g');
    expect(result.warnings).not.toContain(
      'Some text in the line item table could not be read. Review the source PDF.',
    );
  });

  it('flags the printed total mismatch in the second sample', async () => {
    const result = await extraction.extract(sample('sample_2_mismatch.pdf'));
    expect(result.fields).toMatchObject({
      poNumber: 'PO-2026-003',
      poDate: '2026-11-20',
      vendorName: 'XYZ Cosmetics LLP',
      documentTotal: '142500.00',
    });
    expect(result.fields.items).toHaveLength(3);
    expect(
      result.fields.items.reduce(
        (sum, item) => sum + Number(item.quantity) * Number(item.unitPrice),
        0,
      ),
    ).toBe(124_500);
    expect(result.warnings).toContain(
      'The extracted line items do not match the printed PO total. Review the amounts.',
    );
  });

  it('recognizes the resent PDF as the same PO number and parses its text date', async () => {
    const original = await extraction.extract(sample('sample_1_digital.pdf'));
    const resent = await extraction.extract(sample('sample_3_resent.pdf'));
    expect(resent.fields.poNumber).toBe(original.fields.poNumber);
    expect(resent.fields.poDate).toBe('2026-11-15');
    expect(resent.fields.items).toHaveLength(5);
  });

  it('falls back to manual entry if OCR cannot recover the garbled sample', async () => {
    const result = await extraction.extract(sample('sample_4_garbled.pdf'));
    expect(result.status).toBe('UNREADABLE');
    expect(recognize).toHaveBeenCalledWith(expect.anything(), [1]);
    expect(result.method).toBe('MANUAL');
    expect(result.fields).toEqual({
      poNumber: '',
      poDate: '',
      vendorName: '',
      documentTotal: '',
      items: [],
    });
    expect(result.warnings).toContain(
      'No usable PO fields could be read. Fill in the PO manually.',
    );
    expect(result.warnings.some((warning) => warning.startsWith('Line items not checked'))).toBe(
      true,
    );
  });

  it('preserves native fields when a scanned continuation page cannot be read', async () => {
    recognize.mockResolvedValue({
      pages: [],
      warnings: ['OCR could not finish. Review or enter the PO details manually.'],
    });
    const pdf = fixturePdf([
      'BT /F1 12 Tf 50 750 Td (PO Number: PO-99) Tj 0 -25 Td (Vendor: Acme Supplies) Tj ET',
      '',
    ]);
    const result = await extraction.extract(pdf);
    expect(recognize).toHaveBeenCalledWith(expect.anything(), [2]);
    expect(result.fields).toMatchObject({ poNumber: 'PO-99', vendorName: 'Acme Supplies' });
    expect(result.method).toBe('TEXT_LAYER');
    expect(result.warnings).toContain(
      'OCR could not finish. Review or enter the PO details manually.',
    );
  });

  it('keeps a short but recognized native PO number instead of replacing it with OCR', async () => {
    const result = await extraction.extract(
      fixturePdf(['BT /F1 12 Tf 50 750 Td (PO Number: PO-1) Tj ET']),
    );
    expect(result.fields.poNumber).toBe('PO-1');
    expect(result.method).toBe('TEXT_LAYER');
    expect(recognize).not.toHaveBeenCalled();
  });

  it('parses OCR words by position, including split column labels and low confidence warnings', async () => {
    const rows: [number, [number, string][]][] = [
      [
        40,
        [
          [30, 'PO'],
          [52, 'Number:'],
          [110, 'PO-42'],
        ],
      ],
      [
        65,
        [
          [30, 'PO'],
          [52, 'Date:'],
          [100, '15-11-2026'],
        ],
      ],
      [
        90,
        [
          [30, 'Vendor:'],
          [100, 'Acme'],
          [140, 'Supplies'],
        ],
      ],
      [
        140,
        [
          [30, 'SKU'],
          [130, 'Description'],
          [300, 'Qty'],
          [360, 'Unit'],
          [390, 'Price'],
          [480, 'Amount'],
        ],
      ],
      [
        165,
        [
          [30, 'A1'],
          [130, 'Widgets'],
          [300, '2'],
          [360, '50.00'],
          [480, '100.00'],
        ],
      ],
      [
        195,
        [
          [30, 'PO'],
          [52, 'Total:'],
          [110, '100.00'],
        ],
      ],
    ];
    const ocr: OcrResult = {
      pages: [
        {
          pageNumber: 1,
          scale: 1,
          confidence: 62,
          words: rows.flatMap(([y, words]) =>
            words.map(([x, text]) => ({
              text,
              bbox: { x0: x, x1: x + text.length * 5, y0: y, y1: y + 10 },
            })),
          ),
        },
      ],
      warnings: [],
    };
    recognize.mockResolvedValue(ocr);
    const result = await extraction.extract(fixturePdf(['']));
    expect(result.status).toBe('EXTRACTED');
    expect(result.method).toBe('OCR');
    expect(result.fields).toEqual({
      poNumber: 'PO-42',
      poDate: '2026-11-15',
      vendorName: 'Acme Supplies',
      documentTotal: '100.00',
      items: [{ sku: 'A1', description: 'Widgets', quantity: '2', unitPrice: '50.00' }],
    });
    expect(result.warnings.some((warning) => warning.includes('confidence is low on page 1'))).toBe(
      true,
    );
  });

  it.each([
    ['15-11-2026', '2026-11-15'],
    ['15/11/2026', '2026-11-15'],
    ['15.11.2026', '2026-11-15'],
    ['15 Nov 2026', '2026-11-15'],
  ])('parses day-month-year input %s', (input, expected) => {
    expect(parsePoDate(input)).toBe(expected);
  });

  it('rejects impossible calendar dates', () => {
    expect(parsePoDate('31-02-2026')).toBeNull();
  });

  it.each([
    ['₹1,24,500.00', '124500.00'],
    ['Rs. 124500', '124500'],
    ['INR 1,24,500', '124500'],
    ['124,500', '124500'],
  ])('normalizes extracted amount %s', (input, expected) => {
    expect(normalizeExtractedMoney(input)).toBe(expected);
  });
});
