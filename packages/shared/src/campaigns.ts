/** Approved body-template placeholders are numeric and must be consecutive. */
export function campaignTemplateSlots(body: string | null | undefined): number {
  const positions = [...new Set(Array.from((body ?? '').matchAll(/\{\{(\d+)\}\}/g), (m) => Number(m[1])))].sort((a, b) => a - b);
  if (positions.length > 10 || positions.some((position, index) => position !== index + 1))
    throw new Error('Template placeholders must run from {{1}} to {{n}} (maximum10)');
  return positions.length;
}
export function campaignMessagePreview(text: string | null | undefined, name = 'Client', propertyUrl?: string) {
  const value = (text ?? '').replace(/\{name\}/gi, name.trim().split(/\s+/)[0] || 'Client');
  return propertyUrl === undefined ? value : value.replace(/\{properties\}/gi, propertyUrl);
}
export function campaignTemplatePreview(body: string | null | undefined, params: string[], propertyUrl?: string) {
  return (body ?? '').replace(/\{\{(\d+)\}\}/g, (token, index) =>
    params[Number(index) - 1] ? campaignMessagePreview(params[Number(index) - 1], 'Client', propertyUrl) : token,
  );
}
export type CampaignPropertySelection = { id: string; url: string; expiresAt: string; properties: import('./inventory-client-links').ClientLinkProperty[] };

/** Form datetime values use the device timezone; API values always carry UTC. */
export function campaignScheduleValue(iso: string | null | undefined) {
  if (!iso) return '';
  const date = new Date(iso);
  if (!Number.isFinite(date.valueOf())) return '';
  return new Date(date.valueOf() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export function campaignScheduleIso(value: string) {
  if (!value.trim()) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.valueOf())) throw new Error('Valid campaign date and time are required');
  return date.toISOString();
}

/** Manual firm allowance, never an inferred provider price. */
export function campaignMoneyMinor(value: string): number | null {
  if (!value.trim()) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim())) throw new Error('Enter rupees with up to two decimal places');
  const minor = Math.round(Number(value) * 100);
  if (!Number.isSafeInteger(minor) || minor < 1 || minor > 1000000000) throw new Error('Enter a positive paid allowance within the supported limit');
  return minor;
}
export function campaignMoneyLabel(minor: number | null | undefined) {
  return minor == null ? 'Not set' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(minor / 100);
}
