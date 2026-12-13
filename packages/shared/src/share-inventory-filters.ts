import { shareablePropertyPhotoUrls, shareablePropertyVideoUrls } from './inventory';
import { PROPERTY_GRADES } from './property-grades';
import { INVENTORY_PROPERTY_TYPES } from './property-fields';
export interface ShareInventoryFilters {
  sectors?: string[];
  media?: 'PHOTOS' | 'VIDEOS' | 'BOTH' | 'NONE';
  grades?: string[];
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
  grades: PROPERTY_GRADES,
  purposes: ['RENT', 'SALE'],
  categories: ['RESIDENTIAL', 'COMMERCIAL', 'PLOT', 'LAND'],
  configurations: ['RK', 'STUDIO', '1', '2', '3', '4', '5', '6'],
  propertyTypes: INVENTORY_PROPERTY_TYPES,
  furnishings: ['UNFURNISHED', 'SEMI_FURNISHED', 'FULLY_FURNISHED'],
};
export const SHARE_FILTER_LABELS = {
  grades: 'Property grade',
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
  if (filters.grades?.length) result.detailFilters = JSON.stringify({ propertyGrade: filters.grades });
  return result;
}

export const SHARE_MEDIA_CHOICES = [
  { value: '', label: 'Any media' },
  { value: 'PHOTOS', label: 'With photos' },
  { value: 'VIDEOS', label: 'With videos' },
  { value: 'BOTH', label: 'Photos + videos' },
  { value: 'NONE', label: 'No shareable media' },
] as const;
/** Only the audience-projected photo/video arrays count; a cover never grants gallery access. */
export function matchesSharingMedia(item: { photoUrls?: readonly string[]; videoUrls?: readonly string[] }, media?: ShareInventoryFilters['media']): boolean {
  if (!media) return true;
  const photos = shareablePropertyPhotoUrls(item.photoUrls).length > 0,
    videos = shareablePropertyVideoUrls(item.videoUrls).length > 0;
  return media === 'PHOTOS' ? photos : media === 'VIDEOS' ? videos : media === 'BOTH' ? photos && videos : !photos && !videos;
}
