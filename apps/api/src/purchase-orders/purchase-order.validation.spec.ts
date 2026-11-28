import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { PoDraftInput } from '@po/contracts';
import { validateSubmission } from './purchase-order.validation.js';

const validDraft: PoDraftInput = {
  poNumber: ' po-100 ',
  poDate: '2026-11-28',
  vendorName: 'Example vendor',
  documentTotal: '100.00',
  items: [{ sku: 'SKU-1', description: 'Example item', quantity: '1', unitPrice: '100.00' }],
};

function thrownFields(run: () => unknown) {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return (error as BadRequestException).getResponse() as {
      fields?: Record<string, string>;
      message?: string;
    };
  }
  throw new Error('Expected submission validation to fail');
}

describe('purchase order submission validation', () => {
  it('normalizes the PO number and calculates exact paise line totals', () => {
    const result = validateSubmission({
      ...validDraft,
      documentTotal: '250.00',
      items: [{ ...validDraft.items[0]!, quantity: '2.5', unitPrice: '100.00' }],
    });
    expect(result.poNumber).toBe('PO-100');
    expect(result.documentTotal).toBe(25_000n);
    expect(result.itemsTotal).toBe(25_000n);
    expect(result.items[0]).toMatchObject({
      quantity: '2.5',
      unitPricePaise: 10_000n,
      lineTotalPaise: 25_000n,
    });
  });

  it('accepts a line item total within ₹1 and rejects differences above ₹1', () => {
    expect(() => validateSubmission({ ...validDraft, documentTotal: '101.00' })).not.toThrow();
    const error = thrownFields(() =>
      validateSubmission({ ...validDraft, documentTotal: '101.01' }),
    );
    expect(error.fields).toHaveProperty('documentTotal');
    expect(error.message).toContain('within ₹1');
  });

  it('requires each header field and reports the fields for correction', () => {
    const error = thrownFields(() =>
      validateSubmission({ ...validDraft, poNumber: '', poDate: '', vendorName: '' }),
    );
    expect(error.fields).toMatchObject({
      poNumber: expect.any(String),
      poDate: expect.any(String),
      vendorName: expect.any(String),
    });
  });

  it('skips PO math transparently when no line items are present', () => {
    const result = validateSubmission({ ...validDraft, items: [] });
    expect(result.items).toEqual([]);
    expect(result.itemsTotal).toBe(0n);
  });

  it('requires provided items to have a positive quantity and unit price', () => {
    const zeroQuantity = thrownFields(() =>
      validateSubmission({ ...validDraft, items: [{ ...validDraft.items[0]!, quantity: '0' }] }),
    );
    expect(zeroQuantity.fields).toHaveProperty('items.0.quantity');
    const zeroPrice = thrownFields(() =>
      validateSubmission({
        ...validDraft,
        items: [{ ...validDraft.items[0]!, unitPrice: '0.00' }],
      }),
    );
    expect(zeroPrice.fields).toHaveProperty('items.0.unitPrice');
  });
});
