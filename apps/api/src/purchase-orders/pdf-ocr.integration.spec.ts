import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { fixturePdf, rasterizePage } from '../../test/pdf-fixture.js';
import { PdfExtractionService } from './pdf-extraction.service.js';
import { PdfOcrService } from './pdf-ocr.service.js';

describe('local OCR with the bundled English model', () => {
  it('recovers the fourth sample despite its garbled text layer and different boxed layout', async () => {
    const source = readFileSync(
      new URL('../../../../samples/sample_4_garbled.pdf', import.meta.url),
    );
    const ocr = new PdfOcrService();
    const result = await new PdfExtractionService(ocr).extract(source);
    expect(result.status).toBe('EXTRACTED');
    expect(result.method).toBe('OCR');
    expect(result.fields).toEqual({
      poNumber: 'PO-2026-005',
      poDate: '2026-11-22',
      vendorName: 'Green Leaf Naturals',
      documentTotal: '191400.00',
      items: [
        {
          sku: 'HY-305',
          description: 'Niacinamide Face Toner 150ml',
          quantity: '600',
          unitPrice: '88.00',
        },
        {
          sku: 'HY-311',
          description: 'Ceramide Moisturiser 50g',
          quantity: '450',
          unitPrice: '132.00',
        },
        {
          sku: 'MC-042',
          description: 'Coffee Lip Balm 4.5g',
          quantity: '1200',
          unitPrice: '28.50',
        },
        {
          sku: 'HY-320',
          description: 'Hyaluronic Sheet Mask 25ml',
          quantity: '1000',
          unitPrice: '45.00',
        },
      ],
    });
    expect(result.warnings).toEqual([
      'Some fields were read using OCR. Check the values against the PDF before submitting.',
    ]);
  }, 120_000);
  it('reads header fields and line items from an image-only copy of the digital sample', async () => {
    const source = readFileSync(
      new URL('../../../../samples/sample_2_mismatch.pdf', import.meta.url),
    );
    const scan = fixturePdf([await rasterizePage(source)]);
    const loading = getDocument({ data: new Uint8Array(scan) });
    try {
      const pdf = await loading.promise;
      expect((await (await pdf.getPage(1)).getTextContent()).items).toHaveLength(0);
    } finally {
      await loading.destroy();
    }
    const ocr = new PdfOcrService();
    const result = await new PdfExtractionService(ocr).extract(scan);
    expect(result.method).toBe('OCR');
    expect(result.status).toBe('EXTRACTED');
    expect(result.fields).toMatchObject({
      poNumber: 'PO-2026-003',
      poDate: '2026-11-20',
      vendorName: 'XYZ Cosmetics LLP',
      documentTotal: '142500.00',
    });
    expect(result.fields.items).toHaveLength(3);
    expect(result.fields.items.map(({ quantity, unitPrice }) => [quantity, unitPrice])).toEqual([
      ['500', '120.00'],
      ['300', '95.00'],
      ['200', '180.00'],
    ]);
    expect(result.warnings).toContain(
      'The extracted line items do not match the printed PO total. Review the amounts.',
    );
    expect(result.warnings.some((warning) => warning.includes('using OCR'))).toBe(true);
  }, 120_000);
});
