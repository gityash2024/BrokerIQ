import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { allowScreenCaptureAsync, preventScreenCaptureAsync } from 'expo-screen-capture';

const KEY = 'brokeriq-platform';

export function useScreenCaptureProtection(enabled: boolean, refresh: () => Promise<unknown>) {
  const pending = useRef(Promise.resolve());
  useEffect(() => {
    if (__DEV__ || (Platform.OS !== 'android' && Platform.OS !== 'ios')) return;

    const apply = () => {
      pending.current = pending.current.then(() => (enabled ? preventScreenCaptureAsync(KEY) : allowScreenCaptureAsync(KEY))).catch(() => undefined);
    };
    apply();

    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      apply();
      void refresh();
    });
    return () => subscription.remove();
  }, [enabled, refresh]);
}
