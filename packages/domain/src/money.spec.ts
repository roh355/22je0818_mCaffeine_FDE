import { describe, expect, it } from 'vitest';
import { formatPaise, parseMoneyToPaise } from './money.js';

describe('shared money normalization', () => {
  it.each(['₹1,24,500.00', 'Rs. 124500', 'INR 1,24,500', '124,500'])('normalizes %s', (input) => {
    expect(parseMoneyToPaise(input)).toBe(12_450_000);
  });
  it('preserves paise exactly', () => {
    expect(parseMoneyToPaise('INR 245.50')).toBe(24_550);
    expect(parseMoneyToPaise('0.29')).toBe(29);
  });
  it.each(['1,2,3', 'NaN', '1e6', '-20', '12.345', '9007199254740992', 'INR nope'])(
    'rejects %s',
    (input) => {
      expect(parseMoneyToPaise(input)).toBeNull();
    },
  );
  it('uses Indian currency grouping for display', () => {
    expect(formatPaise(12_450_000)).toBe('₹1,24,500.00');
  });
});
