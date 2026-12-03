/** Compact BrokerIQ identity. Values are shared by web, marketing and native adapters. */
export const BRAND = { primary: '#0F766E', accent: '#F59E0B', ink: '#102C2B', paper: '#EEF5F4', surface: '#FBFEFD', line: '#C9DDDA' } as const;
export const DESIGN = {
  spacing: [0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80],
  radius: { sm: 8, md: 10, lg: 12, xl: 16 },
  motion: { fast: 140, normal: 220, reveal: 480 },
  touchTarget: 44,
} as const;
export function floorLabel(value: string | null | undefined): string {
  if (value == null || value === '') return 'Floor not recorded';
  if (value === '0' || value === 'GF') return 'Ground floor';
  if (value === 'FF') return '1st floor';
  if (value === 'SF') return '2nd floor';
  if (value === 'TF' || value === 'TOP') return 'Top floor';
  if (/^\d+$/.test(value)) return `${value}${value === '1' ? 'st' : value === '2' ? 'nd' : value === '3' ? 'rd' : 'th'} floor`;
  return value.replace(/_/g, ' ');
}
/** Extension-only stacks are external; any mixed/app/unknown frame remains first-party. */
export function errorOrigin(stack?: string | null): 'FIRST_PARTY' | 'BROWSER_EXTENSION' {
  const frames = (stack ?? '').split('\n').filter((line) => /^\s*at\s/.test(line));
  return frames.length > 0 && frames.every((line) => /\b(?:chrome|moz|safari-web)-extension:\/\//.test(line) && !/https?:\/\//.test(line))
    ? 'BROWSER_EXTENSION'
    : 'FIRST_PARTY';
}
