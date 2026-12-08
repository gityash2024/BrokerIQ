import { useEffect } from 'react';
import { Pressable, Text, View, useColorScheme } from 'react-native';
import type { ErrorBoundaryProps } from 'expo-router';
import { reportAppError } from '@/lib/report-error';

/**
 * Screen shown when a route crashes. Rendered outside the app's providers (theme, fonts may be missing),
 * so it uses plain React Native views and system appearance. The error goes to Admin → Health → Errors.
 */
export function AppErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const dark = useColorScheme() === 'dark';
  useEffect(() => {
    reportAppError(error, 'error-boundary');
  }, [error]);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: dark ? '#080b16' : '#FFFFFF' }}>
      <Text style={{ fontSize: 44 }}>⚠️</Text>
      <Text style={{ marginTop: 12, fontSize: 22, fontWeight: '600', color: dark ? '#FFFFFF' : '#0f172a', textAlign: 'center' }}>कुछ गड़बड़ हो गई</Text>
      <Text style={{ marginTop: 8, fontSize: 15, lineHeight: 22, color: dark ? '#A3ADC4' : '#475569', textAlign: 'center' }}>
        यह screen ठीक से नहीं खुल पाई। हमारी team को अपने-आप खबर मिल गई है।
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => retry()}
        style={{
          marginTop: 20,
          minHeight: 48,
          justifyContent: 'center',
          backgroundColor: '#4F46E5',
          paddingHorizontal: 20,
          paddingVertical: 12,
          borderRadius: 10,
        }}
      >
        <Text style={{ color: '#fff', fontWeight: '600', fontSize: 15 }}>दोबारा कोशिश करें</Text>
      </Pressable>
    </View>
  );
}
