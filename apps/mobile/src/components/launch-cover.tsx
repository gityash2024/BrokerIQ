import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import * as SplashScreen from 'expo-splash-screen';

/** Native launch hands off to bundled artwork while local session/fonts initialize. */
export function LaunchCover({ ready, onComplete }: { ready: boolean; onComplete?: () => void }) {
  const [imageReady, setImageReady] = useState(false);
  const [laidOut, setLaidOut] = useState(false);
  const opacity = useRef(new Animated.Value(1)).current;
  const complete = useRef(onComplete);
  complete.current = onComplete;
  useEffect(() => {
    if (imageReady && laidOut) void SplashScreen.hideAsync().catch(() => undefined);
  }, [imageReady, laidOut]);
  useEffect(() => {
    if (!ready || !imageReady || !laidOut) return;
    let active = true;
    let animation: Animated.CompositeAnimation | undefined;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => true)
      .then((reduced) => {
        if (!active) return;
        animation = Animated.timing(opacity, { toValue: 0, duration: reduced ? 0 : 240, useNativeDriver: true });
        animation.start(({ finished }) => {
          if (finished && active) complete.current?.();
        });
      });
    return () => {
      active = false;
      animation?.stop();
    };
  }, [imageReady, laidOut, opacity, ready]);
  return (
    <Animated.View
      pointerEvents={ready ? 'none' : 'auto'}
      accessible
      accessibilityLabel="BrokerIQ"
      accessibilityState={{ busy: !ready }}
      onLayout={() => setLaidOut(true)}
      style={[StyleSheet.absoluteFill, { backgroundColor: '#10043D', zIndex: 100, opacity }]}
    >
      <View style={{ flex: 1 }}>
        <Image
          source={require('../../assets/splash.png')}
          contentFit="cover"
          onLoad={() => setImageReady(true)}
          onError={() => setImageReady(true)}
          style={StyleSheet.absoluteFill}
          accessible={false}
        />
      </View>
    </Animated.View>
  );
}
