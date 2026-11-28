import { Decimal } from 'decimal.js';

export const PAISE_PER_RUPEE = 100;
export const MATH_TOLERANCE_PAISE = 100;

const amountPattern = /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/;

/** Parse supported nonnegative currency strings without floating-point arithmetic. */
export function parseMoneyToPaise(input: string): number | null {
  const amount = input.trim().replace(/^(?:₹\s*|(?:INR|Rs\.?)\s*)/i, '');
  if (!amountPattern.test(amount)) return null;
  const paise = new Decimal(amount.replaceAll(',', '')).times(PAISE_PER_RUPEE);
  return paise.lte(Number.MAX_SAFE_INTEGER) ? paise.toNumber() : null;
}

export function formatPaise(paise: number): string {
  if (!Number.isSafeInteger(paise) || paise < 0) throw new RangeError('Invalid paise amount');
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(
    paise / PAISE_PER_RUPEE,
  );
}
