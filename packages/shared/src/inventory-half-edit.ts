/** Numeric fields that can be edited without revealing contact/address/source/media data. */
export const HALF_PROPERTY_NUMBERS = [
  ['monthlyRent', 'Monthly rent ₹'],
  ['totalSalePrice', 'Total sale price ₹'],
  ['securityDeposit', 'Deposit ₹'],
  ['area', 'Area'],
  ['bhk', 'BHK / number of rooms'],
] as const;

export function halfPropertyNumberPatch(values: Record<string, unknown>, baseline: Record<string, unknown>) {
  const patch: Record<string, number | null> = {};
  for (const [key] of HALF_PROPERTY_NUMBERS) {
    const raw = values[key];
    const value = raw === '' || raw == null ? null : Number(raw);
    if (value !== null && (!Number.isFinite(value) || value < 0 || (key === 'bhk' && (!Number.isInteger(value) || value < 1 || value > 100))))
      throw new Error('Enter a valid value for ' + HALF_PROPERTY_NUMBERS.find(([field]) => field === key)![1]);
    const old = baseline[key] == null || baseline[key] === '' ? null : Number(baseline[key]);
    if (value !== old) patch[key] = value;
  }
  return patch;
}
