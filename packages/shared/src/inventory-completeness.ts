import { missingInventoryFolderFields } from './inventory-folders';
import type { InventoryInput } from './inventory';

/** Advisory completeness for a save, using the existing purpose/category checklist.
 * Publication and explicit Available/Rented confirmations keep their own strict rules.
 */
export function missingInventorySaveFields(
  item: Omit<Partial<InventoryInput>, 'directoryMonth'> & { directoryMonth?: string | null },
  options: { halfAccess?: boolean; survey?: boolean } = {},
): string[] {
  // Half editors must never be asked for contacts/address or other hidden facts.
  if (options.halfAccess) return [];
  const missing = missingInventoryFolderFields(item);
  if (options.survey && !item.houseNo?.trim() && !missing.includes('Address or house / plot number')) missing.push('House / plot no.');
  return missing;
}

export function missingSurveyCaptureFields(item: { sector?: string | null; houseNo?: string | null; contacts?: readonly { phone?: string | null }[] }) {
  return [
    !item.sector?.trim() && 'Sector / locality',
    !item.houseNo?.trim() && 'House / plot no.',
    !item.contacts?.some((contact) => contact.phone?.trim()) && 'Owner phone',
  ].filter((field): field is string => Boolean(field));
}

export const incompleteInventoryCopy = {
  title: 'Save with missing details?',
  description: 'These details are not filled. You can save now and update them later.',
  continue: 'Continue saving',
  edit: 'Edit details',
  availability: 'This saves the partial property only. Availability is not confirmed.',
} as const;
