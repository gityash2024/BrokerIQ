import { useEffect, useSyncExternalStore } from 'react';
import { ActivityIndicator, AppState, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { requestActivity } from '@/lib/api';
import { tr } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';

function useLoadingPulse(enabled = true) {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(1);
  useEffect(() => {
    const update = (active: boolean) => {
      cancelAnimation(opacity);
      opacity.value = 1;
      if (active && enabled && !reduced) opacity.value = withRepeat(withTiming(0.55, { duration: 1000, easing: Easing.inOut(Easing.quad) }), -1, true);
    };
    update(AppState.currentState === 'active');
    const subscription = AppState.addEventListener('change', (state) => update(state === 'active'));
    return () => {
      subscription.remove();
      cancelAnimation(opacity);
    };
  }, [enabled, opacity, reduced]);
  return useAnimatedStyle(() => ({ opacity: opacity.value }));
}

export function InlineLoader({ size = 22, style, color }: { size?: number; style?: StyleProp<ViewStyle>; color?: string } = {}) {
  const { c } = useTheme();
  const reduced = useReducedMotion();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={tr('Loading…')}
      accessibilityState={{ busy: true }}
      style={[{ alignItems: 'center', justifyContent: 'center' }, style]}
    >
      <ActivityIndicator size={Math.max(16, Math.min(32, size))} color={color ?? c.brand} animating={!reduced} hidesWhenStopped={false} />
    </View>
  );
}

export function RequestLoader() {
  const { c } = useTheme();
  const visible = useSyncExternalStore(requestActivity.subscribe, requestActivity.getVisibility);
  const pulse = useLoadingPulse(visible);
  return visible ? (
    <View
      pointerEvents="none"
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={tr('Loading…')}
      accessibilityState={{ busy: true }}
      style={{ position: 'absolute', zIndex: 50, top: 0, left: 0, right: 0, height: 2, backgroundColor: c.line }}
    >
      <Animated.View style={[{ height: 2, backgroundColor: c.brand }, pulse]} />
    </View>
  ) : null;
}

type SkeletonVariant = 'rows' | 'form' | 'metrics' | 'media';

export function LoadingArtwork({
  h,
  w,
  style,
  variant = 'rows',
}: { h?: number; w?: number | `${number}%`; style?: StyleProp<ViewStyle>; variant?: SkeletonVariant } = {}) {
  const { c } = useTheme();
  const pulse = useLoadingPulse();
  const dimensions = h == null && !style ? { flex: 1, minHeight: 200 } : { height: h, width: w ?? ('100%' as const) };
  const specifiedHeight = StyleSheet.flatten(style)?.height;
  const height = typeof specifiedHeight === 'number' ? specifiedHeight : h;
  const block = (extra: ViewStyle) => <View style={[{ backgroundColor: c.line, borderRadius: 4 }, extra]} />;
  const compact = height != null && height < 36;
  const count = height == null ? 4 : Math.max(1, Math.min(4, Math.floor(height / 64)));
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={tr('Loading…')}
      accessibilityState={{ busy: true }}
      style={[{ overflow: 'hidden', alignSelf: 'stretch' }, dimensions, style]}
    >
      <Animated.View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          {
            flex: 1,
            justifyContent: 'space-around',
            paddingHorizontal: compact || variant === 'media' ? 0 : 16,
            gap: compact ? 0 : 12,
            paddingVertical: compact || variant === 'media' ? 0 : 12,
          },
          pulse,
        ]}
      >
        {compact || variant === 'media' ? (
          block({ flex: 1, borderRadius: compact ? 4 : 10 })
        ) : variant === 'metrics' ? (
          <View style={{ flexDirection: 'row', gap: 16, flex: 1 }}>
            {[0, 1].map((key) => (
              <View key={key} style={{ flex: 1, gap: 12, justifyContent: 'center' }}>
                {block({ height: 10, width: '70%' })}
                {block({ height: 26, width: '45%' })}
                {block({ height: 8, width: '85%' })}
              </View>
            ))}
          </View>
        ) : (
          Array.from({ length: count }, (_, key) =>
            variant === 'form' ? (
              <View key={key} style={{ gap: 8 }}>
                {block({ height: 10, width: '30%' })}
                {block({ height: 38, width: '100%', borderRadius: 8 })}
              </View>
            ) : (
              <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 40 }}>
                {block({ width: 40, height: 40, borderRadius: 10 })}
                <View style={{ flex: 1, gap: 10 }}>
                  {block({ height: 11, width: key % 2 ? '52%' : '68%' })}
                  {block({ height: 8, width: '85%' })}
                </View>
              </View>
            ),
          )
        )}
      </Animated.View>
    </View>
  );
}
