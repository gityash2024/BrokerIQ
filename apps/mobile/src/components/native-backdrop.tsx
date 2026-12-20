import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '@/lib/theme';

/** Low-contrast canvas texture; opaque records and controls remain above it. */
export function NativeBackdrop() {
  const { isDark } = useTheme();
  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { top: -8, bottom: -8, opacity: isDark ? 0.7 : 0.65 }]}
    >
      <LinearGradient
        colors={isDark ? ['#18152F', '#0B0D17', '#0B0D17'] : ['#EEE9FF', '#FAFAFF', '#FAFAFF']}
        locations={[0, 0.42, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          width: 400,
          height: 400,
          borderRadius: 200,
          top: -275,
          right: -120,
          backgroundColor: isDark ? 'rgba(129,140,248,0.07)' : 'rgba(122,78,231,0.075)',
        }}
      />
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          width: 320,
          height: 320,
          borderRadius: 160,
          bottom: -235,
          left: -180,
          borderWidth: 34,
          borderColor: isDark ? 'rgba(129,140,248,0.07)' : 'rgba(122,78,231,0.06)',
        }}
      />
      <Image
        source={require('../../assets/backgrounds/brokeriq-dust-v1.webp')}
        contentFit="cover"
        style={[StyleSheet.absoluteFill, { opacity: isDark ? 0.04 : 0.5 }]}
        accessible={false}
      />
    </View>
  );
}
