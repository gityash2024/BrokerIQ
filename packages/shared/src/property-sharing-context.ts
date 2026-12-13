import { areaSqft } from './inventory';
import { canonicalInventorySector } from './inventory-folders';
import type { LedgerItem } from './inventory';

export type SharingRequirement = {
  purpose?: string | null;
  propertyTypes?: readonly string[];
  localityNames?: readonly string[];
  minBudget?: number | null;
  maxBudget?: number | null;
  bedrooms?: readonly number[];
  furnishing?: string | null;
  minArea?: number | null;
  maxArea?: number | null;
};
export type RequirementMatch = { score: number | null; matched: number; total: number; reasons: string[]; differences: string[]; unknown: string[] };
/** Deterministic saved-requirement comparison, with missing facts kept explicitly unknown. */
export function propertyRequirementMatch(requirement: SharingRequirement | null, item: Partial<LedgerItem>): RequirementMatch {
  const result: RequirementMatch = { score: null, matched: 0, total: 0, reasons: [], differences: [], unknown: [] };
  if (!requirement) return result;
  function check(label: string, known: boolean, matches: boolean) {
    result.total++;
    if (!known) result.unknown.push(label);
    else if (matches) {
      result.matched++;
      result.reasons.push(label);
    } else result.differences.push(label);
  }
  if (requirement.purpose) check('Rent / Sale', !!item.purpose, requirement.purpose === item.purpose);
  if (requirement.propertyTypes?.length) check('Property type', !!item.propertyType, requirement.propertyTypes.includes(item.propertyType ?? ''));
  if (requirement.localityNames?.length)
    check(
      'Locality',
      !!item.sector,
      requirement.localityNames.some(
        (name) => canonicalInventorySector(name).toLocaleLowerCase('en-IN') === canonicalInventorySector(item.sector ?? '').toLocaleLowerCase('en-IN'),
      ),
    );
  if (requirement.bedrooms?.length) check('BHK', item.bhk != null, requirement.bedrooms.includes(Number(item.bhk)));
  if (requirement.furnishing) check('Furnishing', !!item.furnishing, requirement.furnishing === item.furnishing);
  if (requirement.minBudget != null || requirement.maxBudget != null) {
    const price = item.purpose === 'RENT' ? (item.monthlyRent ?? item.rent) : item.purpose === 'SALE' ? item.totalSalePrice : null;
    check(
      'Budget',
      price != null,
      price != null && (requirement.minBudget == null || price >= requirement.minBudget) && (requirement.maxBudget == null || price <= requirement.maxBudget),
    );
  }
  if (requirement.minArea != null || requirement.maxArea != null) {
    const size = item.area != null && item.areaUnit ? areaSqft(item.area, item.areaUnit) : null;
    check(
      'Area',
      size != null,
      size != null && (requirement.minArea == null || size >= requirement.minArea) && (requirement.maxArea == null || size <= requirement.maxArea),
    );
  }
  result.score = result.total ? Math.round((100 * result.matched) / result.total) : null;
  return result;
}
export type PropertySharingContext = {
  items: {
    id: string;
    lastSharedAt: string | null;
    lastSharedMessageId?: string | null;
    status: 'SENT' | 'DELIVERED' | 'READ' | null;
    channel: string | null;
    match: RequirementMatch;
  }[];
  hasRequirement: boolean;
  historyLimit: number;
  historyLimited: boolean;
};

export async function readPropertySharingContext(
  fetcher: (path: string) => Promise<PropertySharingContext>,
  conversationId: string,
  ids: readonly string[],
): Promise<PropertySharingContext> {
  const unique = [...new Set(ids)];
  const result: PropertySharingContext = { items: [], hasRequirement: false, historyLimit: 1000, historyLimited: false };
  for (let offset = 0; offset < unique.length; offset += 100) {
    const page = await fetcher(
      `/inventory/sharing-context?conversationId=${encodeURIComponent(conversationId)}&ids=${encodeURIComponent(unique.slice(offset, offset + 100).join(','))}`,
    );
    result.items.push(...page.items);
    result.hasRequirement ||= page.hasRequirement;
    result.historyLimited ||= page.historyLimited;
  }
  return result;
}
export class PropertySharingReviewRequired extends Error {}
export type SharingReviewState = { repeated: number; unavailable: boolean; acknowledged: boolean; historyLimited: boolean };
/** Account-owned UI state only. Acknowledgement never overrides property access or delivery permission. */
export class PropertySharingReview {
  private records: Record<string, string | null> = {};
  private acknowledgements: Record<string, string> = {};
  private unavailable = false;
  private unknownAcknowledged = false;
  private limited = false;
  reset() {
    this.records = {};
    this.acknowledgements = {};
    this.unavailable = false;
    this.unknownAcknowledged = false;
    this.limited = false;
  }
  acknowledge(value: boolean) {
    this.acknowledgements = value ? Object.fromEntries(Object.entries(this.records).filter((entry): entry is [string, string] => !!entry[1])) : {};
    this.unknownAcknowledged = value;
  }
  snapshot(): SharingReviewState {
    const repeated = Object.entries(this.records).filter(([, date]) => !!date);
    return {
      repeated: repeated.length,
      unavailable: this.unavailable,
      acknowledged: (!this.unavailable || this.unknownAcknowledged) && repeated.every(([id, date]) => this.acknowledgements[id] === date),
      historyLimited: this.limited,
    };
  }
  async refresh(fetcher: (path: string) => Promise<PropertySharingContext>, conversationId: string, ids: readonly string[], requireAcknowledgement: boolean) {
    let current: PropertySharingContext | null = null;
    try {
      current = await readPropertySharingContext(fetcher, conversationId, ids);
    } catch (error) {
      const status = (error as { status?: number })?.status;
      if (status && status < 500) throw error;
      this.unavailable = true;
    }
    if (current) {
      const byId = new Map(current.items.map((item) => [item.id, item]));
      if (ids.some((id) => !byId.has(id))) throw new Error('Property access changed. Reopen the selection before sharing.');
      this.unavailable = false;
      this.limited ||= current.historyLimited;
      for (const id of ids) this.records[id] = byId.get(id)!.lastSharedAt ? `${byId.get(id)!.lastSharedAt}|${byId.get(id)!.lastSharedMessageId ?? ''}` : null;
    }
    if (
      requireAcknowledgement &&
      ((this.unavailable && !this.unknownAcknowledged) || ids.some((id) => this.records[id] && this.acknowledgements[id] !== this.records[id]))
    ) {
      throw new PropertySharingReviewRequired(
        this.unavailable
          ? 'Sharing history is unavailable. Review manually and confirm before continuing.'
          : 'This client already received a selected property. Confirm sharing it again.',
      );
    }
  }
}
