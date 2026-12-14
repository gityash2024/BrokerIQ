import { NativeProductTour } from '@/components/product-tour';
import { workspaceIcon } from '@/lib/workspace-icon';
import { NativeFormContext, useNativeForm } from '@/lib/native-form';
import { cloneElement, isValidElement } from 'react';
import { FilterDensityContext, useCompactFilters } from '@/lib/filter-density';
import { DateEntryInput } from '@/components/date-entry-input';
import { BudgetInput } from '@/components/budget-input';
import { AreaInput } from '@/components/area-input';
import { InlineLoader, LoadingArtwork } from '@/components/request-loader';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { NotificationBell } from '@/components/notification-bell';
import { useState } from 'react';
import {
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type PressableProps,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { ScrollView } from '@/components/keyboard-scroll-view';
import Animated, {
  FadeInDown,
  FadeOutUp,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  useReducedMotion,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { goBack } from '@/lib/navigation';
import * as Haptics from 'expo-haptics';
import { AlertTriangle, ArrowLeft, CircleCheck, Info, Inbox, Settings2, X, XCircle } from 'lucide-react-native';
import { initials } from '@brokeriq/shared';
import { ApiError, errorMessage, img, useSession } from '../lib/api';
import { elevation, fonts, palette, radius, useTheme } from '../lib/theme';
import { toast, useToasts } from '../lib/toast';
import { translateChildren, useT, useTextDir } from '../lib/i18n';

// ------------------------------------------------------------------ Text
type Variant = 'display' | 'h1' | 'h2' | 'h3' | 'title' | 'body' | 'bodyStrong' | 'small' | 'caption' | 'label' | 'prose';
const V: Record<Variant, TextStyle> = {
  display: { fontFamily: fonts.display, fontSize: 27, lineHeight: 34, letterSpacing: -0.6 },
  h1: { fontFamily: fonts.display, fontSize: 23, lineHeight: 29, letterSpacing: -0.4 },
  h2: { fontFamily: fonts.displayBold, fontSize: 20, lineHeight: 26, letterSpacing: -0.3 },
  h3: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 23 },
  title: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22 },
  body: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  bodyStrong: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20 },
  small: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  caption: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 17 },
  prose: { fontFamily: fonts.body, fontSize: 17, lineHeight: 26 },
  label: { fontFamily: fonts.bold, fontSize: 11, lineHeight: 14, letterSpacing: 0.2 },
};
export function Txt({
  translate = true,
  v = 'body',
  color,
  style,
  children,
  ...p
}: TextProps & { translate?: boolean; v?: Variant; color?: 'fg' | 'muted' | 'subtle' | 'brand' | 'white' | 'danger' | 'success' | 'accent' | string }) {
  const { c } = useTheme();
  const t = useT();
  const dir = useTextDir();
  const col = color === 'white' ? '#fff' : color && color in c ? (c as any)[color] : (color ?? c.fg);
  const { width, fontScale } = useWindowDimensions();
  return (
    <Text key={`${width}:${fontScale}`} {...p} style={[V[v], { color: col }, dir, style]}>
      {translate ? translateChildren(t, children) : children}
    </Text>
  );
}

// ------------------------------------------------------------------ Layout
export function Screen({
  children,
  scroll = true,
  refreshing,
  onRefresh,
  padded = true,
  edges = ['top'],
  style,
  contentStyle,
  keyboard,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  padded?: boolean;
  edges?: ('top' | 'bottom')[];
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  keyboard?: boolean;
}) {
  const { c } = useTheme();
  const body = scroll ? (
    <ScrollView
      contentContainerStyle={[padded && { padding: 12, paddingBottom: 110 }, contentStyle]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={!!refreshing}
            onRefresh={onRefresh}
            tintColor="transparent"
            colors={['transparent']}
            progressBackgroundColor="transparent"
          />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1 }, padded && { padding: 12 }, contentStyle]}>{children}</View>
  );
  return (
    <NativeFormContext.Provider value>
      <SafeAreaView edges={edges} style={[{ flex: 1, backgroundColor: c.bg }, style]}>
        {keyboard && !scroll ? (
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={'padding'}>
            {body}
          </KeyboardAvoidingView>
        ) : (
          body
        )}
      </SafeAreaView>
    </NativeFormContext.Provider>
  );
}

export function Header({
  title,
  subtitle,
  right,
  back = true,
  backFallback,
}: {
  title?: string;
  subtitle?: string;
  right?: React.ReactNode;
  back?: boolean;
  backFallback?: import('expo-router').Href;
}) {
  const { c } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
        minHeight: 68,
        marginBottom: 8,
        backgroundColor: c.bg,
      }}
    >
      {back && (
        <IconBtn accessibilityLabel="Back" onPress={() => goBack(backFallback)}>
          <ArrowLeft size={22} color={c.fg} />
        </IconBtn>
      )}
      <View style={{ flex: 1, paddingHorizontal: back ? 0 : 4 }}>
        {!!title && (
          <Txt v="h3" numberOfLines={2}>
            {title}
          </Txt>
        )}
        {!!subtitle && (
          <Txt v="small" color="muted" numberOfLines={1}>
            {subtitle}
          </Txt>
        )}
      </View>
      <NativeProductTour />
      <NotificationBell />
      {right}
    </View>
  );
}

export function Row({
  children,
  gap = 8,
  style,
  wrap,
  justify,
  align = 'center',
}: {
  children: React.ReactNode;
  gap?: number;
  style?: StyleProp<ViewStyle>;
  wrap?: boolean;
  justify?: 'flex-start' | 'flex-end' | 'center' | 'space-between' | 'space-around';
  align?: 'flex-start' | 'flex-end' | 'center' | 'stretch';
}) {
  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: align,
          justifyContent: justify,
          gap,
          flexWrap: wrap ? 'wrap' : 'nowrap',
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export type IconTone = 'brand' | 'people' | 'opportunity' | 'success' | 'danger' | 'neutral';
export function IconTile({ icon, tone = 'brand', size = 44, style }: { icon: React.ReactNode; tone?: IconTone; size?: number; style?: StyleProp<ViewStyle> }) {
  const { c, isDark } = useTheme();
  const colors = {
    brand: [c.brandSoft, c.brand],
    people: [c.peopleSoft, c.info],
    opportunity: [c.opportunitySoft, c.opportunity],
    success: [c.successSoft, c.success],
    danger: [c.dangerSoft, c.danger],
    neutral: [c.surface2, c.muted],
  }[tone];
  return (
    <View
      accessible={false}
      style={[
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.3),
          backgroundColor: colors[0],
          alignItems: 'center',
          justifyContent: 'center',
          ...elevation.control,
          shadowOpacity: isDark ? 0 : 0.06,
        },
        style,
      ]}
    >
      {isValidElement<{ color?: string }>(icon) ? cloneElement(icon, { color: colors[1] }) : icon}
    </View>
  );
}

export function SectionTitle({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  const { c } = useTheme();
  const Icon = workspaceIcon(title);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 16, marginBottom: 8, gap: 8 }}>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <IconTile size={40} icon={<Icon size={22} color={c.brand} strokeWidth={2.1} />} />
          <Txt v="h2" style={{ flex: 1 }}>
            {title}
          </Txt>
        </View>
        {!!subtitle && (
          <Txt v="small" color="muted">
            {subtitle}
          </Txt>
        )}
      </View>
      {action}
    </View>
  );
}

// ------------------------------------------------------------------ Pressables
/**
 * For screens whose dark hero scrolls under a light-icon status bar: fades in a solid bar behind the
 * status icons once the hero has scrolled away, so content never collides with the clock/battery.
 * Usage: const scrim = useStatusScrim(); <Animated.ScrollView onScroll={scrim.onScroll} scrollEventThrottle={16}> … {scrim.view}
 */
export function useStatusScrim(color = '#1E1B4B', fadeFrom = 60) {
  const insets = useSafeAreaInsets();
  const y = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    y.value = e.contentOffset.y;
  });
  const style = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [fadeFrom, fadeFrom + 60], [0, 1], 'clamp') }));
  const view = (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: color }, style]} />
  );
  return { onScroll, view };
}

/** Style keys that size/position the element inside its parent — they must live on the Pressable itself. */
const OUTER_KEYS = [
  'flex',
  'flexGrow',
  'flexShrink',
  'flexBasis',
  'width',
  'minWidth',
  'maxWidth',
  'alignSelf',
  'position',
  'top',
  'left',
  'right',
  'bottom',
  'zIndex',
  'margin',
  'marginHorizontal',
  'marginVertical',
  'marginTop',
  'marginBottom',
  'marginLeft',
  'marginRight',
  'marginStart',
  'marginEnd',
] as const;

function splitPressStyle(style: StyleProp<ViewStyle>) {
  const flat = { ...(StyleSheet.flatten(style) ?? {}) } as Record<string, unknown>;
  const outer: Record<string, unknown> = {};
  for (const k of OUTER_KEYS) {
    if (flat[k] !== undefined) {
      outer[k] = flat[k];
      delete flat[k];
    }
  }
  // A flex item's size comes from its parent row, so let the animated body fill it (equal-height rows).
  // Only for flex items: in unbounded containers (horizontal lists) flexGrow would collapse the body.
  if (outer.flex !== undefined || outer.flexGrow !== undefined) flat.flexGrow = 1;
  return { outer: outer as ViewStyle, inner: flat as ViewStyle };
}

export function PressableScale({
  children,
  style,
  onPress,
  haptic = true,
  disabled,
  ...p
}: PressableProps & { style?: StyleProp<ViewStyle>; haptic?: boolean; children: React.ReactNode }) {
  const reducedMotion = useReducedMotion();
  const s = useSharedValue(1);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  const { outer, inner } = splitPressStyle(style);
  return (
    <Pressable
      {...p}
      accessibilityRole={p.accessibilityRole ?? 'button'}
      style={outer}
      disabled={disabled}
      onPressIn={() => (s.value = withTiming(reducedMotion ? 1 : 0.985, { duration: reducedMotion ? 0 : 100 }))}
      onPressOut={() => (s.value = withTiming(1, { duration: reducedMotion ? 0 : 140 }))}
      onPress={(e) => {
        if (haptic) Haptics.selectionAsync().catch(() => undefined);
        onPress?.(e);
      }}
    >
      <Animated.View style={[inner, a, disabled && { opacity: 0.5 }]}>{children}</Animated.View>
    </Pressable>
  );
}

export function IconBtn({
  access = true,
  disabled,
  children,
  onPress,
  style,
  badge,
  accessibilityLabel,
}: {
  access?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  badge?: number;
  accessibilityLabel?: string;
}) {
  const { c } = useTheme();
  return (
    <PressableScale
      disabled={disabled}
      onPress={access ? onPress : () => toast.info('Ask your Broker Admin for permission to use this action.')}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      style={[
        {
          width: 48,
          height: 48,
          borderRadius: 24,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: c.surface,
          borderWidth: 1,
          borderColor: c.line,
          ...elevation.control,
        },
        style,
      ]}
      hitSlop={6}
    >
      {children}
      {!!badge && (
        <View
          style={{
            position: 'absolute',
            top: 4,
            right: 4,
            minWidth: 17,
            height: 17,
            borderRadius: 9,
            backgroundColor: c.danger,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 3,
          }}
        >
          <Text style={{ color: '#fff', fontSize: 10, fontFamily: fonts.bold }}>{badge > 9 ? '9+' : badge}</Text>
        </View>
      )}
    </PressableScale>
  );
}

type BtnVariant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger' | 'success' | 'whatsapp' | 'dark';
export function Button({
  translate = true,
  access = true,
  title,
  accessibilityLabel,
  accessibilityState,
  onPress,
  variant = 'primary',
  size: requestedSize,
  loading,
  disabled,
  icon,
  style,
  full,
  color,
}: {
  translate?: boolean;
  access?: boolean;
  color?: string;
  title?: string;
  accessibilityLabel?: string;
  accessibilityState?: import('react-native').AccessibilityState;
  onPress?: () => void;
  variant?: BtnVariant;
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  full?: boolean;
}) {
  const { c, isDark } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const t = useT();
  const dir = useTextDir();
  const bg = {
    primary: c.primary,
    accent: c.accent,
    secondary: c.surface,
    ghost: 'transparent',
    danger: c.danger,
    success: c.success,
    whatsapp: palette.whatsapp,
    dark: '#0F172A',
  }[variant];
  const fg =
    color ??
    (variant === 'primary'
      ? c.onPrimary
      : variant === 'danger'
        ? c.onDanger
        : variant === 'success'
          ? c.onSuccess
          : variant === 'secondary' || variant === 'ghost'
            ? c.fg
            : variant === 'accent'
              ? '#171535'
              : variant === 'whatsapp'
                ? '#08331B'
                : '#fff');
  const compact = useCompactFilters();
  const size = requestedSize ?? (compact ? 'sm' : 'md');
  const h = { sm: 48, md: 48, lg: 52 }[size];
  const buttonRadius = StyleSheet.flatten(style)?.borderRadius ?? 14;
  return (
    <PressableScale
      onPress={access ? onPress : () => toast.info('Ask your Broker Admin for permission to use this action.')}
      accessibilityHint={!access ? 'Broker Admin permission required' : undefined}
      accessibilityRole="button"
      accessibilityState={{ ...accessibilityState, disabled: !!disabled || !!loading, busy: !!loading }}
      accessibilityLabel={accessibilityLabel || title ? (translate ? t(accessibilityLabel || title!) : accessibilityLabel || title) : undefined}
      hitSlop={size === 'sm' ? 4 : 2}
      disabled={disabled || loading}
      style={[
        {
          minHeight: h,
          paddingVertical: size === 'sm' ? 6 : 8,
          borderRadius: buttonRadius,
          backgroundColor: bg,
          overflow: 'hidden',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          paddingHorizontal: size === 'sm' ? 12 : 16,
        },
        variant === 'secondary' && {
          borderWidth: 1,
          borderColor: c.line,
          shadowColor: '#0f172a',
          shadowOpacity: isDark ? 0 : 0.055,
          shadowRadius: 5,
          shadowOffset: { width: 0, height: 2 },
          elevation: 1,
        },
        variant === 'primary' && { ...elevation.control, shadowOpacity: isDark ? 0 : 0.12 },
        !access && { opacity: 0.6 },
        full && { alignSelf: 'stretch' },
        style,
      ]}
    >
      {variant === 'primary' && (
        <LinearGradient
          pointerEvents="none"
          accessible={false}
          colors={['#7C3AED', c.primaryEnd]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      )}
      {loading ? (
        <InlineLoader size={22} color={fg} />
      ) : variant === 'primary' && isValidElement<{ color?: string }>(icon) ? (
        cloneElement(icon, { color: fg })
      ) : (
        icon
      )}
      {!!title && (
        <Text
          key={`${width}:${fontScale}`}
          style={[{ color: fg, fontFamily: fonts.semibold, fontSize: size === 'sm' ? 13 : 14, flexShrink: 1, textAlign: 'center' }, dir]}
        >
          {translate ? t(title) : title}
        </Text>
      )}
    </PressableScale>
  );
}

// ------------------------------------------------------------------ Inputs
export function Input({
  dateMode,
  budget,
  budgetPurpose,
  area,
  areaUnit,
  label,
  icon,
  trailing,
  error,
  hint,
  style,
  containerStyle,
  ...p
}: TextInputProps & {
  label?: string;
  dateMode?: 'date' | 'month' | 'datetime-local';
  budget?: boolean;
  budgetPurpose?: string;
  area?: boolean;
  areaUnit?: string | null;
  icon?: React.ReactNode;
  trailing?: React.ReactNode;
  error?: string | null;
  hint?: string;
  containerStyle?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  const nativeForm = useNativeForm();
  const compactFilter = useCompactFilters();
  const paired = !!StyleSheet.flatten(containerStyle)?.flex;
  const nativeRow = nativeForm && !compactFilter && !!label && !paired && !p.multiline && !icon && !trailing;
  const nativeLabel = nativeRow ? label?.replace(/\s*\([^)]*\)/g, '').trim() : label;
  const nativeHint = nativeRow ? label?.match(/\(([^)]+)\)/)?.[1] : undefined;
  const displayLabel = nativeLabel === 'Preferred localities' ? 'Localities' : nativeLabel;
  const [focus, setFocus] = useState(false);
  const t = useT();
  if (dateMode)
    return (
      <View style={containerStyle}>
        <DateEntryInput {...p} label={label} dateMode={dateMode} />
      </View>
    );
  if (budget)
    return (
      <View style={containerStyle}>
        <BudgetInput {...p} label={label} purpose={budgetPurpose} />
      </View>
    );
  if (area)
    return (
      <View style={containerStyle}>
        <AreaInput {...p} label={label} unit={areaUnit ?? undefined} />
      </View>
    );
  return (
    <View style={containerStyle}>
      {!!label && !nativeRow && (
        <Txt v="caption" color="muted" style={{ marginBottom: 4, fontFamily: fonts.semibold, fontSize: 12 }}>
          {label}
        </Txt>
      )}
      <View
        style={{
          flexDirection: 'row',
          alignItems: p.multiline ? 'flex-start' : 'center',
          borderWidth: 1,
          borderColor: error ? c.danger : focus ? c.brand : c.line,
          borderRadius: 14,
          backgroundColor: c.surface,
          paddingHorizontal: 12,
          minHeight: 48,
        }}
      >
        {nativeRow && (
          <View style={{ width: '42%', paddingRight: 10 }}>
            <Txt v="small" color="muted" style={{ fontSize: 13, lineHeight: 18 }}>
              {displayLabel}
            </Txt>
            {!!nativeHint && !hint && (
              <Txt v="caption" color="subtle" style={{ fontSize: 10, lineHeight: 14 }}>
                {nativeHint}
              </Txt>
            )}
          </View>
        )}
        {icon && <View style={{ marginRight: 10, marginTop: p.multiline ? 14 : 0 }}>{icon}</View>}
        <TextInput
          placeholderTextColor={c.subtle}
          {...p}
          numberOfLines={p.multiline ? p.numberOfLines : 1}
          accessibilityLabel={p.accessibilityLabel ?? (label ? t(label) : undefined)}
          placeholder={p.placeholder ? t(p.placeholder) : nativeRow ? t('Enter') : undefined}
          onFocus={(e) => (setFocus(true), p.onFocus?.(e))}
          onBlur={(e) => (setFocus(false), p.onBlur?.(e))}
          style={[
            {
              flex: 1,
              minWidth: 0,
              color: c.fg,
              fontFamily: fonts.body,
              fontSize: 14,
              lineHeight: 20,
              paddingVertical: 8,
              includeFontPadding: false,
              textAlignVertical: p.multiline ? 'top' : 'center',
            },
            p.multiline && { minHeight: 72, textAlignVertical: 'top' },
            style,
          ]}
        />
        {trailing}
      </View>
      {!!(error || hint) && (
        <Txt v="caption" color={error ? 'danger' : 'subtle'} style={{ marginTop: 5 }}>
          {error || hint}
        </Txt>
      )}
    </View>
  );
}

export function Chip({
  translate = true,
  access = true,
  label,
  active,
  disabled,
  onPress,
  icon,
  color,
  style,
  textStyle,
}: {
  translate?: boolean;
  access?: boolean;
  label: string;
  active?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  icon?: React.ReactNode;
  color?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}) {
  const { c } = useTheme();
  const t = useT();
  const dir = useTextDir();
  return (
    <PressableScale
      onPress={access ? onPress : () => toast.info('Ask your Broker Admin for permission to use this action.')}
      accessibilityRole="button"
      accessibilityLabel={translate ? t(label) : label}
      disabled={disabled}
      accessibilityState={{ selected: !!active, disabled: !!disabled }}
      hitSlop={4}
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          maxWidth: '100%',
          paddingHorizontal: 12,
          minHeight: 48,
          paddingVertical: 8,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: active ? (color ?? c.brand) : c.line,
          backgroundColor: active ? (color ? `${color}22` : c.brandSoft) : c.surface,
        },
        style,
      ]}
    >
      {icon}
      <Text style={[{ minWidth: 0, flexShrink: 1, fontFamily: fonts.semibold, fontSize: 13, color: active ? (color ?? c.brand) : c.muted }, dir, textStyle]}>
        {translate ? t(label) : label}
      </Text>
    </PressableScale>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; count?: number; icon?: React.ReactNode }[];
}) {
  const { c } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const t = useT();
  const dir = useTextDir();
  const fitted = options.length <= 3;
  const Container = fitted ? View : ScrollView;
  return (
    <Container
      {...(fitted ? {} : { horizontal: true, showsHorizontalScrollIndicator: true, contentContainerStyle: { flexGrow: 1, gap: 6, padding: 3 } })}
      style={{ flexGrow: 0, flexDirection: 'row', gap: 4, padding: fitted ? 3 : 0, backgroundColor: c.surface2, borderRadius: 16 }}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <PressableScale
            key={o.value}
            accessibilityLabel={t(o.label)}
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={{
              flexGrow: fitted
                ? Math.max(
                    ...t(o.label)
                      .split(/\s+/)
                      .map((word) => word.length),
                    4,
                  )
                : 1,
              flexBasis: fitted ? 0 : undefined,
              minWidth: 0,
              paddingHorizontal: fitted ? 6 : 14,
              paddingVertical: 5,
              minHeight: 48,
              borderRadius: 13,
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'row',
              gap: 6,
              backgroundColor: on ? c.brandSoft : 'transparent',
              shadowColor: '#000',
              shadowOpacity: on ? 0.06 : 0,
              shadowRadius: 6,
              elevation: on ? 1 : 0,
            }}
          >
            {o.icon}
            <Text
              key={`${width}:${fontScale}`}
              style={[
                { fontFamily: fonts.semibold, fontSize: fitted ? 12 : 13, lineHeight: 17, textAlign: 'center', flexShrink: 1, color: on ? c.fg : c.muted },
                dir,
              ]}
            >
              {t(o.label)}
            </Text>
            {!!o.count && (
              <Text key={`count:${width}:${fontScale}`} style={{ fontFamily: fonts.bold, fontSize: 11, color: c.brand }}>
                {o.count}
              </Text>
            )}
          </PressableScale>
        );
      })}
    </Container>
  );
}

// ------------------------------------------------------------------ Display
export function Card({ children, style, onPress }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const { c, isDark } = useTheme();
  const s: StyleProp<ViewStyle> = [
    {
      backgroundColor: c.surface,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: c.line,
      ...elevation.card,
      shadowOpacity: isDark ? 0 : elevation.card.shadowOpacity,
      elevation: isDark ? 0 : elevation.card.elevation,
    },
    style,
  ];
  return onPress ? (
    <PressableScale accessibilityRole="button" onPress={onPress} style={s}>
      {children}
    </PressableScale>
  ) : (
    <View style={s}>{children}</View>
  );
}

export function Badge({ label, color, icon, solid }: { label: string; color?: string; icon?: React.ReactNode; solid?: boolean }) {
  const { c } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const t = useT();
  const dir = useTextDir();
  const col = color ?? c.muted;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        alignSelf: 'flex-start',
        maxWidth: '100%',
        flexShrink: 1,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 999,
        backgroundColor: solid ? col : `${col}1f`,
      }}
    >
      {icon}
      <Text key={`${width}:${fontScale}`} style={[{ fontFamily: fonts.bold, fontSize: 11, flexShrink: 1, color: solid ? '#fff' : col }, dir]}>
        {t(label)}
      </Text>
    </View>
  );
}

const AV = ['#4F46E5', '#0EA5E9', '#10B981', '#F59E0B', '#E11D48', '#8B5CF6', '#6366F1'];
export function Avatar({ name, uri, size = 40 }: { name?: string | null; uri?: string | null; size?: number }) {
  const bg = AV[[...(name ?? '?')].reduce((a, ch) => a + ch.charCodeAt(0), 0) % AV.length];
  if (uri)
    return <Image source={{ uri: img(uri, size * 3) }} style={{ width: size, height: size, borderRadius: size / 2 }} contentFit="cover" transition={200} />;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontFamily: fonts.bold, fontSize: size * 0.38 }}>{initials(name ?? '?')}</Text>
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return <View style={[{ height: StyleSheet.hairlineWidth, backgroundColor: c.line, marginVertical: 12 }, style]} />;
}

export function Empty({ title, text, icon, action }: { title: string; text?: string; icon?: React.ReactNode; action?: React.ReactNode }) {
  const { c } = useTheme();
  return (
    <Animated.View entering={FadeInDown.duration(400)} style={{ alignItems: 'center', paddingVertical: 48, paddingHorizontal: 24, gap: 8 }}>
      <View style={{ width: 64, height: 64, borderRadius: 22, backgroundColor: c.brandSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 6 }}>
        {icon ?? <Inbox size={28} color={c.brand} />}
      </View>
      {/* alignSelf: stretch — Android under-measures centred Devanagari and clips the last word otherwise */}
      <Txt v="h3" style={{ textAlign: 'center', alignSelf: 'stretch' }}>
        {title}
      </Txt>
      {!!text && (
        <Txt v="small" color="muted" style={{ textAlign: 'center', alignSelf: 'stretch' }}>
          {text}
        </Txt>
      )}
      {action && <View style={{ marginTop: 10 }}>{action}</View>}
    </Animated.View>
  );
}

/** Error block — "integration not configured" errors explain which admin/broker setting is missing. */
export function ErrorView({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { c } = useTheme();
  const nc = error instanceof ApiError && error.isNotConfigured ? error.body : null;
  const role = useSession((state) => state.session?.user.role);
  const canFix = nc?.integration?.scope === 'organization' && role === 'BROKER_ADMIN';
  return (
    <View
      style={{
        margin: 16,
        padding: 16,
        borderRadius: 10,
        backgroundColor: nc ? `${c.warning}18` : `${c.danger}14`,
        borderWidth: 1,
        borderColor: nc ? `${c.warning}55` : `${c.danger}44`,
        gap: 8,
      }}
    >
      <Row>
        {nc ? <Settings2 size={20} color={c.warning} /> : <AlertTriangle size={20} color={c.danger} />}
        <Txt v="title" style={{ flex: 1 }}>
          {nc ? `${nc.integration?.name ?? 'Integration'} setup बाकी है` : 'कुछ गड़बड़ हुई'}
        </Txt>
      </Row>
      <Txt v="small" color="muted">
        {errorMessage(error)}
      </Txt>
      {nc && (
        <Txt v="caption" color="subtle">
          {role === 'BROKER_AGENT'
            ? 'अपनी firm के Broker Admin से integration configure करवाएँ। आपका draft सुरक्षित है।'
            : nc.integration?.scope === 'organization'
              ? 'Broker app → More → Lead connectors में जोड़ें।'
              : 'Super Admin → Settings → Credentials center (website) में जोड़ें।'}
        </Txt>
      )}
      {canFix && (
        <Button
          title="Connectors खोलें"
          size="sm"
          variant="secondary"
          onPress={() => router.push({ pathname: '/connectors', params: { key: nc!.integration!.key } })}
        />
      )}
      {onRetry && <Button title="फिर कोशिश करें" size="sm" variant="secondary" onPress={onRetry} style={{ alignSelf: 'flex-start', marginTop: 4 }} />}
    </View>
  );
}

export function Stat({ label, value, icon, tint }: { label: string; value: React.ReactNode; icon?: React.ReactNode; tint?: string }) {
  const { c } = useTheme();
  return (
    <Card style={{ flex: 1, padding: 14, gap: 8, minWidth: 140 }}>
      <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: `${tint ?? c.brand}1f` }}>
        {icon}
      </View>
      <Txt v="h2">{value}</Txt>
      <Txt v="caption" color="muted">
        {label}
      </Txt>
    </Card>
  );
}

// ------------------------------------------------------------------ Sheet
export function Sheet({
  open,
  onClose,
  title,
  icon,
  children,
  full,
  footer,
  inline = false,
  compact: compactProp,
  fillContent = false,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  full?: boolean;
  footer?: React.ReactNode;
  inline?: boolean;
  compact?: boolean;
  /** Lets a child list own scrolling and use the full sheet height. */
  fillContent?: boolean;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const compact = compactProp ?? true;
  const window = useWindowDimensions();
  // Use the available height so the footer stays above Android navigation.
  const content = (
    <KeyboardAvoidingView behavior={'padding'} style={fillContent ? { width: window.width, height: window.height } : { flex: 1 }}>
      <Pressable style={{ flex: 1, backgroundColor: c.overlay }} onPress={onClose} />
      {open && (
        <View
          style={{
            backgroundColor: c.surface,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            borderWidth: 1,
            borderColor: c.line,
            paddingBottom: insets.bottom + 12,
            maxHeight: full ? '94%' : '88%',
            ...(fillContent ? { height: full ? ('94%' as const) : ('88%' as const) } : {}),
          }}
        >
          <View style={{ alignItems: 'center', paddingTop: fillContent ? 6 : 10 }}>
            <View style={{ width: 38, height: 4, borderRadius: 3, backgroundColor: c.subtle, opacity: 0.55 }} />
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingHorizontal: 16,
              paddingVertical: fillContent ? 4 : 10,
              flexShrink: 0,
              backgroundColor: c.surface,
              borderBottomWidth: 1,
              borderBottomColor: c.line,
            }}
          >
            {icon && <IconTile icon={icon} size={36} />}
            <Txt v="h3" style={{ flex: 1, minWidth: 0 }}>
              {title}
            </Txt>
            <IconBtn
              accessibilityLabel="Close"
              onPress={onClose}
              style={fillContent ? { width: 44, height: 44, borderWidth: 0, elevation: 0, shadowOpacity: 0 } : undefined}
            >
              <X size={20} color={c.muted} />
            </IconBtn>
          </View>
          <FilterDensityContext.Provider value={compact}>
            {fillContent ? (
              <View style={{ flex: 1, minHeight: 0, paddingHorizontal: 12, paddingTop: 8 }}>{children}</View>
            ) : (
              <ScrollView
                style={{ flexShrink: 1 }}
                contentContainerStyle={{ padding: compact ? 16 : 20, gap: compact ? 12 : 16 }}
                keyboardShouldPersistTaps="handled"
              >
                {children}
              </ScrollView>
            )}
          </FilterDensityContext.Provider>
          {footer && <View style={{ flexShrink: 0, paddingHorizontal: 16, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.line }}>{footer}</View>}
        </View>
      )}
    </KeyboardAvoidingView>
  );
  if (inline)
    return open ? (
      <View accessibilityViewIsModal style={{ flex: 1 }}>
        {content}
      </View>
    ) : null;
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      {content}
    </Modal>
  );
}

// ------------------------------------------------------------------ Toaster
export function Toaster() {
  const { c } = useTheme();
  const items = useToasts((s) => s.items);
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 8, left: 12, right: 12, gap: 8 }}>
      {items.map((t) => {
        const col = t.type === 'success' ? c.success : t.type === 'error' ? c.danger : c.info;
        const Icon = t.type === 'success' ? CircleCheck : t.type === 'error' ? XCircle : Info;
        return (
          <Animated.View
            key={t.id}
            entering={FadeInDown.springify()}
            exiting={FadeOutUp}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              backgroundColor: c.surface,
              borderRadius: 16,
              padding: 14,
              borderWidth: 1,
              borderColor: c.line,
              shadowColor: '#000',
              shadowOpacity: 0.15,
              shadowRadius: 16,
              elevation: 8,
            }}
          >
            <Icon size={20} color={col} />
            <Txt v="small" style={{ flex: 1, fontFamily: fonts.medium }}>
              {t.text}
            </Txt>
            {t.action && <Button title={t.action.label} size="sm" variant="secondary" onPress={t.action.onPress} />}
          </Animated.View>
        );
      })}
    </View>
  );
}

export function Loader() {
  return <LoadingArtwork />;
}
