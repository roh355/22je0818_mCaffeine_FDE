import { BadRequestException } from '@nestjs/common';
import type { PoDraftInput } from '@po/contracts';

export function amountToPaise(value: string, field: string, required = false): bigint | null {
  if (!value) {
    if (required)
      throw new BadRequestException({
        message: 'Complete the purchase order before submitting.',
        fields: { [field]: 'This field is required.' },
      });
    return null;
  }
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

function quantityUnits(value: string): bigint | null {
  if (!value) return null;
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 10_000n + BigInt(fraction.padEnd(4, '0'));
}

function quantityValue(units: bigint): string {
  const whole = units / 10_000n;
  const fraction = (units % 10_000n).toString().padStart(4, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

function calculateLineTotal(quantity: bigint, unitPrice: bigint): bigint {
  return (quantity * unitPrice + 5_000n) / 10_000n;
}

export function mapDraftItems(input: PoDraftInput, requireComplete: boolean) {
  let itemsTotal = 0n;
  const items = input.items.map((item, index) => {
    const prefix = `items.${index}`;
    const sku = item.sku || null;
    const description = item.description || null;
    const quantity = quantityUnits(item.quantity);
    const unitPricePaise = amountToPaise(item.unitPrice, `${prefix}.unitPrice`, requireComplete);
    const complete =
      !!sku &&
      !!description &&
      quantity !== null &&
      unitPricePaise !== null &&
      quantity > 0n &&
      unitPricePaise > 0n;
    if (requireComplete && !complete) {
      const field = !sku
        ? 'sku'
        : !description
          ? 'description'
          : quantity === null || quantity <= 0n
            ? 'quantity'
            : 'unitPrice';
      throw new BadRequestException({
        message: 'Complete every line item before submitting.',
        fields: { [`${prefix}.${field}`]: 'This line item needs a valid value.' },
      });
    }
    if (quantity !== null && (quantity < 0n || quantity >= 1_000_000_000_000_000_000n))
      throw new BadRequestException({
        message: 'Check the submitted fields.',
        fields: { [`${prefix}.quantity`]: 'Enter a valid quantity.' },
      });
    const lineTotalPaise = complete ? calculateLineTotal(quantity!, unitPricePaise!) : null;
    if (lineTotalPaise !== null && lineTotalPaise > BigInt(Number.MAX_SAFE_INTEGER))
      throw new BadRequestException({
        message: 'Check the submitted fields.',
        fields: { [`${prefix}.unitPrice`]: 'This line item amount is too large.' },
      });
    if (lineTotalPaise !== null) itemsTotal += lineTotalPaise;
    return {
      position: index + 1,
      sku,
      description,
      quantity: quantity === null ? null : quantityValue(quantity),
      unitPricePaise,
      lineTotalPaise,
    };
  });
  return { items, itemsTotal };
}

export function validateSubmission(input: PoDraftInput) {
  const fields: Record<string, string> = {};
  const poNumber = input.poNumber.trim().toUpperCase();
  if (!poNumber) fields.poNumber = 'Enter a PO number.';
  if (!input.poDate) fields.poDate = 'Choose a PO date.';
  if (!input.vendorName) fields.vendorName = 'Enter a vendor.';
  const documentTotal = amountToPaise(input.documentTotal, 'documentTotal', true)!;
  if (documentTotal <= 0n) fields.documentTotal = 'The total must be greater than zero.';
  if (Object.keys(fields).length)
    throw new BadRequestException({
      message: 'Complete the required purchase order fields.',
      fields,
    });
  const mapped = mapDraftItems(input, true);
  if (mapped.items.length && mapped.items.some((item) => (item.lineTotalPaise ?? 0n) <= 0n))
    throw new BadRequestException({
      message: 'Line item values must be greater than zero.',
      fields: { items: 'Enter a positive quantity and unit price.' },
    });
  if (
    mapped.items.length &&
    (mapped.itemsTotal > documentTotal + 100n || mapped.itemsTotal + 100n < documentTotal)
  )
    throw new BadRequestException({
      message: 'The line item totals must match the PO total within ₹1.',
      fields: { documentTotal: 'Adjust the PO total or line items.' },
    });
  return { poNumber, documentTotal, ...mapped };
}
