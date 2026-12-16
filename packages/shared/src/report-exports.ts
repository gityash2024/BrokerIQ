export const REPORT_OPERATIONAL_EXPORTS = {
  leads: { label: 'CRM pipeline', permission: 'leads' },
  inventory: { label: 'Inventory availability', permission: 'inventory' },
  rentals: { label: 'Recorded rent receipts', permission: 'owners' },
} as const;

export type OperationalReportKind = keyof typeof REPORT_OPERATIONAL_EXPORTS;

export function isOperationalReport(value: unknown): value is OperationalReportKind {
  return typeof value === 'string' && Object.hasOwn(REPORT_OPERATIONAL_EXPORTS, value);
}
