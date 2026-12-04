import { useEffect, useState } from 'react';
import { AccessibilityInfo, AppState, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useTheme } from '@/lib/theme';

/** Low-contrast canvas texture; opaque records and controls remain above it. */
export function NativeBackdrop() {
  const { isDark } = useTheme();
  const [motion, setMotion] = useState(false);
  const drift = useSharedValue(0);
  useEffect(() => {
    let mounted = true;
    let reduce = true;
    const update = () => { if (mounted) setMotion(!reduce && AppState.currentState === 'active'); };
    AccessibilityInfo.isReduceMotionEnabled().then((value) => { reduce = value; update(); }).catch(() => undefined);
    const accessibility = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => { reduce = value; update(); });
    const state = AppState.addEventListener('change', update);
    return () => { mounted = false; accessibility.remove(); state.remove(); };
  }, []);
  useEffect(() => {
    cancelAnimation(drift);
    drift.value = motion ? withRepeat(withTiming(1, { duration: 18000, easing: Easing.inOut(Easing.ease) }), -1, true) : 0;
    return () => cancelAnimation(drift);
  }, [motion, drift]);
  const animated = useAnimatedStyle(() => ({ transform: [{ translateY: drift.value * 5 }] }));
  return <Animated.View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { top: -8, bottom: -8, opacity: isDark ? 0.7 : 0.65 }, animated]}>
    <LinearGradient colors={isDark ? ['#18152F', '#0B0D17', '#0B0D17'] : ['#EEE9FF', '#FAFAFF', '#FAFAFF']} locations={[0, 0.42, 1]} style={StyleSheet.absoluteFill} />
    <Image source={require('../../assets/backgrounds/brokeriq-dust-v1.webp')} contentFit="cover" style={[StyleSheet.absoluteFill, { opacity: isDark ? 0.35 : 0.5 }]} accessible={false} />
  </Animated.View>;
}
