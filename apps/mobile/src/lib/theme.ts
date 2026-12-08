import { BRAND, DESIGN } from '@brokeriq/shared';
import { useColorScheme } from 'react-native';
import { create } from './store';

export const palette = {
  brand: {
    50: '#EEF2FF',
    100: '#E0E7FF',
    200: '#C7D2FE',
    300: '#A5B4FC',
    400: '#818CF8',
    500: '#6366F1',
    600: '#4F46E5',
    700: '#4338CA',
    800: '#3730A3',
    900: '#312E81',
    950: '#1E1B4B',
  },
  saffron: { 300: '#FCD34D', 400: '#FBBF24', 500: '#F59E0B', 600: '#D97706' },
  emerald: '#10B981',
  rose: '#F43F5E',
  sky: '#0EA5E9',
  amber: '#F59E0B',
  whatsapp: '#25D366',
};

const light = {
  bg: '#F6F3FF',
  surface: '#FFFFFF',
  surface2: '#F0EBFC',
  line: '#E4DDF7',
  fg: '#171535',
  muted: '#57516E',
  subtle: '#6D6682',
  brand: '#6D28D9',
  brandSoft: '#EEE5FF',
  primary: '#6D28D9',
  primaryEnd: '#4C22C7',
  onPrimary: '#FFFFFF',
  onBrand: '#FFFFFF',
  onDanger: '#FFFFFF',
  onSuccess: '#FFFFFF',
  nav: '#FFFFFF',
  navText: '#171535',
  navMuted: '#57516E',
  accent: String(BRAND.accent),
  success: '#15803D',
  danger: '#DC2626',
  warning: '#B45309',
  info: '#2563EB',
  peopleSoft: '#EAF1FF',
  opportunitySoft: '#FFF0E4',
  successSoft: '#EAF8EC',
  dangerSoft: '#FFF0F2',
  opportunity: '#EA580C',
  overlay: 'rgba(23,21,53,0.42)',
};
const dark: typeof light = {
  bg: '#131027',
  surface: '#211B3A',
  surface2: '#2B2348',
  line: '#44375F',
  fg: '#F8F5FF',
  muted: '#C9BFDB',
  subtle: '#B1A4C8',
  brand: '#C4A7FF',
  brandSoft: '#3A265E',
  primary: '#7C3AED',
  primaryEnd: '#5B21B6',
  onPrimary: '#FFFFFF',
  onBrand: '#FFFFFF',
  onDanger: '#431426',
  onSuccess: '#123729',
  nav: '#211B3A',
  navText: '#F8F5FF',
  navMuted: '#C9BFDB',
  accent: '#FBBF24',
  success: '#86EFAC',
  danger: '#FDA4AF',
  warning: '#FCD34D',
  info: '#93C5FD',
  peopleSoft: '#233754',
  opportunitySoft: '#4A2D25',
  successSoft: '#1B3D33',
  dangerSoft: '#4A2538',
  opportunity: '#FDBA74',
  overlay: 'rgba(5,3,16,0.7)',
};
export type Colors = typeof light;

export const fonts = {
  display: 'Inter_700Bold',
  displayBold: 'Inter_700Bold',
  body: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
};

export const radius = { ...DESIGN.radius, sm: 12, md: 16, lg: 20, xl: 28, full: 999 };
export const elevation = {
  card: { shadowColor: '#2C195A', shadowOpacity: 0.075, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 2 },
  control: { shadowColor: '#2C195A', shadowOpacity: 0.07, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
};
export const space = (n: number) => n * 4;

type Mode = 'system' | 'light' | 'dark';
export const useThemeMode = create<{ mode: Mode; setMode: (m: Mode) => void }>((set) => ({ mode: 'system', setMode: (mode) => set({ mode }) }));

export function useTheme() {
  const scheme = useColorScheme();
  const mode = useThemeMode((s) => s.mode);
  const isDark = mode === 'dark' || (mode === 'system' && scheme === 'dark');
  return { c: isDark ? dark : light, isDark };
}
