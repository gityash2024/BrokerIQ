import { z } from 'zod';
import { INVENTORY_PROPERTY_TYPES } from './property-fields';
import type { InventoryInput } from './inventory';

export const inventoryMonthSchema = z.string().regex(/^(?:19|20|21)\d{2}-(?:0[1-9]|1[0-2])$/, 'Choose a year and month');
export const inventoryDateSchema = z.iso.date();
export const inventoryFolderModeSchema = z.enum(['AVAILABLE', 'RENTED', 'REVIEW', 'SURVEY']);
export const availableInventoryGroups = ['RENT', 'SALE', 'COMMERCIAL'] as const;
export function isAvailableInventoryGroup(key: string | undefined): key is (typeof availableInventoryGroups)[number] {
  return availableInventoryGroups.some((group) => group === key);
}

export type InventoryFolderMode = z.infer<typeof inventoryFolderModeSchema>;
export type InventoryFolder = { key: string; label: string; count: number; kind?: 'SECTOR' | 'CUSTOM' };
export const createInventoryFolderSchema = z.object({ kind: z.enum(['SECTOR', 'CUSTOM']), label: z.string().trim().min(1).max(100) });
export type InventoryFolderDefinition = { id: string; kind: 'SECTOR' | 'CUSTOM'; label: string };
export type InventoryPhotoCounts = { withPhotos: number; withoutPhotos: number };
export type InventoryFolders = {
  surveyCounts?: { pending: number; noAnswer: number };
  folders: InventoryFolder[];
  extraFolders?: InventoryFolder[];
  years: string[];
  photoCounts?: InventoryPhotoCounts;
};

export function inventoryDate(date = new Date()): string {
  return new Date(date.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

export function inventoryMonth(date = new Date()): string {
  return inventoryDate(date).slice(0, 7);
}

export function inventoryMonthLabel(month: string): string {
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
}

export function inventoryDateLabel(date: string): string {
  return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
}

type FolderProperty = {
  sector?: string | null;
  address?: string | null;
  houseNo?: string | null;
  unitLabel?: string | null;
  floor?: string | null;
  purpose?: string | null;
  category?: string | null;
  propertyType?: string | null;
  furnishing?: string | null;
  bhk?: number | null;
  roomKind?: string | null;
  area?: unknown;
  areaUnit?: string | null;
  monthlyRent?: unknown;
  rent?: unknown;
  totalSalePrice?: unknown;
};

export function missingInventoryFolderFields(item: FolderProperty): string[] {
  const rooms = item.category === 'RESIDENTIAL';
  const building = rooms || item.category === 'COMMERCIAL';
  const amount = item.purpose === 'RENT' ? (item.monthlyRent ?? item.rent) : item.totalSalePrice;
  const fields: [boolean, string][] = [
    [!!item.sector?.trim(), 'Sector / locality'],
    [!!(item.address?.trim() || item.houseNo?.trim()), 'Address or house / plot number'],
    [item.purpose === 'RENT' || item.purpose === 'SALE', 'Transaction'],
    [!!item.category, 'Category'],
    [!!item.propertyType, 'Property type'],
    [!rooms || item.roomKind === 'STUDIO' || item.roomKind === 'RK' || (item.roomKind === 'BHK' && Number(item.bhk) > 0), 'Room configuration'],
    [!building || !!item.furnishing, 'Furnishing'],
    [item.propertyType !== 'BUILDER_FLOOR' || !!(item.floor?.trim() || item.unitLabel?.trim()), 'Floor or unit'],
    [Number(item.area) > 0 && !!item.areaUnit, 'Area and unit'],
    [Number(amount) > 0, item.purpose === 'SALE' ? 'Total sale price' : 'Monthly rent'],
  ];
  return fields.flatMap(([present, label]) => (present ? [] : [label]));
}

export const NAMED_INVENTORY_TYPES = ['PENTHOUSE', 'BUILDER_FLOOR', 'INDEPENDENT_HOUSE', 'APARTMENT', 'VILLA'] as const;

export function inventoryRoomFolder(item: Pick<FolderProperty, 'roomKind' | 'bhk' | 'propertyType'>): string {
  if (NAMED_INVENTORY_TYPES.some((type) => type === item.propertyType)) return `TYPE:${item.propertyType}`;
  if (item.roomKind === 'STUDIO') return 'STUDIO';
  if (item.roomKind === 'RK') return 'RK';
  if (item.bhk && (item.roomKind === 'BHK' || !item.roomKind)) return `BHK:${item.bhk}`;
  return item.propertyType ? `TYPE:${item.propertyType}` : 'OTHER';
}

export function inventoryFolderDefaults(
  room?: string | null,
  furnishing?: string | null,
): Pick<InventoryInput, 'roomKind' | 'bhk' | 'category' | 'propertyType' | 'furnishing'> {
  const bedrooms = /^BHK:([1-9][0-9]?|100)$/.exec(room ?? '');
  const otherType = /^TYPE:([A-Z_]+)$/.exec(room ?? '');
  return {
    ...(bedrooms ? { roomKind: 'BHK' as const, bhk: Number(bedrooms[1]), category: 'RESIDENTIAL' as const } : {}),
    ...(room === 'RK' || room === 'STUDIO' ? { roomKind: room, category: 'RESIDENTIAL' as const } : {}),
    ...(otherType && INVENTORY_PROPERTY_TYPES.includes(otherType[1]) ? { propertyType: otherType[1] } : {}),
    ...(furnishing === 'UNFURNISHED' || furnishing === 'SEMI_FURNISHED' || furnishing === 'FULLY_FURNISHED' ? { furnishing } : {}),
  };
}

/** Survey sector folders can exist before the first property or a public directory entry. */
export function surveySectors(localities: readonly string[]) {
  return [...new Set([...localities, 'Sector 27'].map(canonicalInventorySector))].sort((a, b) => a.localeCompare(b, 'en-IN', { numeric: true }));
}

export function canonicalInventorySector(input: string) {
  const name = input.trim().replace(/\s+/g, ' ');
  const match = /^(?:(?:sec(?:tor)?[.\s-]*)+)?0*(\d{1,3}[a-z]?)(?:\s*[/ -]\s*(?:part\s*)?(\d{1,2}))?\.?$/i.exec(name);
  return match ? 'Sector ' + match[1].toUpperCase() + (match[2] ? '/' + Number(match[2]) : '') : name;
}
