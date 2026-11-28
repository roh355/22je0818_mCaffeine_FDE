export function formatPoMoney(value: string) {
  if (!value) return '—';
  const [whole = '0', fraction = '00'] = value.split('.');
  return `₹${new Intl.NumberFormat('en-IN').format(BigInt(whole))}.${fraction.padEnd(2, '0')}`;
}

export function formatPoDate(value: string) {
  if (!value) return '—';
  const [year, month, day] = value.split('-');
  return `${day}-${month}-${year}`;
}
