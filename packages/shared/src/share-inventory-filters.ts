import { INVENTORY_PROPERTY_TYPES } from './property-fields';
export interface ShareInventoryFilters {
  sectors?: string[];
  purposes?: string[];
  categories?: string[];
  configurations?: string[];
  propertyTypes?: string[];
  furnishings?: string[];
  floor?: string;
  minBudget?: string;
  maxBudget?: string;
  minArea?: string;
  maxArea?: string;
  areaUnit?: string;
}
export const SHARE_FILTER_CHOICES = {
  purposes: ['RENT', 'SALE'],
  categories: ['RESIDENTIAL', 'COMMERCIAL', 'PLOT', 'LAND'],
  configurations: ['RK', 'STUDIO', '1', '2', '3', '4', '5', '6'],
  propertyTypes: INVENTORY_PROPERTY_TYPES,
  furnishings: ['UNFURNISHED', 'SEMI_FURNISHED', 'FULLY_FURNISHED'],
};
export const SHARE_FILTER_LABELS = {
  purposes: 'Transaction',
  categories: 'Category',
  configurations: 'BHK / configuration',
  propertyTypes: 'Property type',
  furnishings: 'Furnishing',
};
export function shareInventoryFilterQuery(filters: ShareInventoryFilters): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of ['purposes', 'categories', 'configurations', 'propertyTypes', 'furnishings'] as const)
    if (filters[key]?.length) result[key] = filters[key]!.join(',');
  if (filters.sectors?.length) result.selectedSectors = filters.sectors.join(',');
  for (const key of ['floor', 'minBudget', 'maxBudget', 'minArea', 'maxArea', 'areaUnit'] as const) if (filters[key]) result[key] = filters[key]!;
  return result;
}
