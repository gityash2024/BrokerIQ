import { LaunchCover } from '@/components/launch-cover';
import { AssistantButton } from '@/components/assistant';
import { RequestLoader } from '@/components/request-loader';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import '@/lib/background-shift-tracking';
import { useEffect, useState } from 'react';
import { AppState, Linking, View } from 'react-native';
import { SCREEN_CAPTURE_PROTECTION } from '@brokeriq/shared';
import { Stack } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { addPushTokenListener, type DevicePushToken } from 'expo-notifications';
import Constants from 'expo-constants';
import { QueryClientProvider } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { Download, Wrench } from 'lucide-react-native';
import { authStore, useSession } from '@/lib/api';
import { refreshCurrentUser } from '@/lib/auth';
import { cmpVersion, useConfig } from '@/lib/config';
import { registerPush, reconcileLocalReminders } from '@/lib/push';
import { useRealtime } from '@/lib/realtime';
import { useTheme } from '@/lib/theme';
import { Button, Toaster, Txt } from '@/ui';
import { DraftPump } from '@/launch/draft-pump';
import { NativeScreenLayout } from '@/launch/module-gate';
import { LanguageSuggestion } from '@/components/language';
import { loadLang } from '@/lib/lang';
import { installGlobalErrorHandler } from '@/lib/report-error';
import { AppErrorBoundary } from '@/components/error-boundary';
import { NotificationNavigation } from '@/components/notification-navigation';
import { useScreenCaptureProtection } from '@/lib/screen-capture-protection';

/** A crashing screen shows a friendly retry screen and is reported to Admin → Health. */
export { AppErrorBoundary as ErrorBoundary };
export const unstable_settings = { initialRouteName: 'index' };

SplashScreen.preventAutoHideAsync().catch(() => undefined);
import { queryClient as qc } from '@/lib/query';

function Gate({ children }: { children: React.ReactNode }) {
  const { c } = useTheme();
  const { app, flags, loaded, refetch } = useConfig();
  useScreenCaptureProtection(flags[SCREEN_CAPTURE_PROTECTION] !== false, refetch);
  const version = Constants.expoConfig?.version ?? '1.0.0';
  const blocked = loaded && app.mobile?.minVersion && cmpVersion(version, app.mobile.minVersion) < 0;
  if (loaded && app.maintenance?.enabled)
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 }}>
        <Wrench size={48} color={c.brand} />
        <Txt v="h1" style={{ textAlign: 'center' }}>
          थोड़ी देर में वापस आएँ
        </Txt>
        <Txt color="muted" style={{ textAlign: 'center' }}>
          {app.maintenance.message || 'हम app को बेहतर बना रहे हैं।'}
        </Txt>
      </View>
    );
  if (blocked)
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 }}>
        <Download size={48} color={c.brand} />
        <Txt v="h1" style={{ textAlign: 'center' }}>
          नया version उपलब्ध है
        </Txt>
        <Txt color="muted" style={{ textAlign: 'center' }}>
          {app.mobile.forceUpdateMessage || 'जारी रखने के लिए app update करें।'}
        </Txt>
        {!!app.playStoreUrl && <Button title="Update करें" onPress={() => Linking.openURL(app.playStoreUrl)} />}
      </View>
    );
  return <>{children}</>;
}

export default function RootLayout() {
  const reducedMotion = useReducedMotion();
  const [launchComplete, setLaunchComplete] = useState(false);
  const [fontsLoaded] = useFonts({
    Inter_400Regular: require('../assets/fonts/Inter-Regular.ttf'),
    Inter_500Medium: require('../assets/fonts/Inter-Medium.ttf'),
    Inter_600SemiBold: require('../assets/fonts/Inter-SemiBold.ttf'),
    Inter_700Bold: require('../assets/fonts/Inter-Bold.ttf'),
    // Legacy callers retain their font keys while adopting the new product face.
    Montserrat_400Regular: require('../assets/fonts/Inter-Regular.ttf'),
    Montserrat_500Medium: require('../assets/fonts/Inter-Medium.ttf'),
    Montserrat_600SemiBold: require('../assets/fonts/Inter-SemiBold.ttf'),
  });
  const ready = useSession((s) => s.ready);
  const loggedInUserId = useSession((s) => s.session?.user.id);
  const assistantScope = useSession((s) => {
    const user = s.session?.user;
    return JSON.stringify([user?.id, user?.role, user?.organization?.id, user?.delegatedPermissions, user?.rolePermissions]);
  });
  const { c, isDark } = useTheme();
  useEffect(() => {
    installGlobalErrorHandler();
    authStore.load();
    loadLang();
  }, []);
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(c.bg).catch(() => undefined);
  }, [c.bg]);
  useEffect(() => {
    if (!loggedInUserId) return;
    let registering = false;
    let registered = false;
    let promptPending = true;
    let refreshedToken: DevicePushToken | undefined;
    const register = async () => {
      if (registering || AppState.currentState !== 'active' || (registered && !refreshedToken)) return;
      registering = true;
      const token = refreshedToken;
      refreshedToken = undefined;
      try {
        const prompt = promptPending;
        promptPending = false;
        registered = Boolean(await registerPush(prompt, token));
      } catch {
        // Retry on foreground or after a temporary network failure.
      } finally {
        registering = false;
      }
    };
    void register();
    const tokenChanges = addPushTokenListener((token) => {
      refreshedToken = token;
      void register();
    });
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        registered = false;
        void register();
      }
    });
    const timer = setInterval(() => void register(), 60_000);
    return () => {
      foreground.remove();
      tokenChanges.remove();
      clearInterval(timer);
    };
  }, [loggedInUserId]);
  useEffect(() => {
    if (!loggedInUserId) return;
    const refresh = () => {
      if (AppState.currentState === 'active') void reconcileLocalReminders().catch(() => undefined);
    };
    refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    const timer = setInterval(refresh, 60_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [loggedInUserId]);
  const agentId = useSession((state) => (state.session?.user.role === 'BROKER_AGENT' ? state.session.user.id : undefined));
  const agentChatEnabled = useSession((state) => state.session?.user.agentChatEnabled);
  useEffect(() => {
    if (agentId) void qc.invalidateQueries({ queryKey: ['notifications'] });
  }, [agentId, agentChatEnabled]);
  useRealtime('agent.chat_access_changed', () => {
    if (agentId) void refreshCurrentUser().catch(() => undefined);
  });
  useRealtime('firm.permissions_changed', () => {
    if (loggedInUserId) void refreshCurrentUser().catch(() => undefined);
  });
  useRealtime('connect', () => {
    if (loggedInUserId) void refreshCurrentUser().catch(() => undefined);
  });
  useEffect(() => {
    if (!loggedInUserId) return;
    const refresh = () => {
      if (AppState.currentState === 'active') void refreshCurrentUser().catch(() => undefined);
    };
    refresh();
    const subscription = AppState.addEventListener('change', refresh);
    const timer = setInterval(refresh, 60_000);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, [loggedInUserId]);

  useRealtime<any>('notification', (notice) => {
    qc.invalidateQueries({ queryKey: ['notifications'] });
    if (['LEAD_ASSIGNED', 'LEAD_ASSIGNMENT_ACCEPTED', 'LEAD_ASSIGNMENT_DECLINED'].includes(notice?.kind)) {
      void qc.invalidateQueries({ queryKey: ['leads'] });
      if (notice.leadId) void qc.invalidateQueries({ queryKey: ['lead', notice.leadId] });
    }
    if (typeof notice?.kind === 'string' && notice.kind.startsWith('INVENTORY_ACCESS_')) {
      for (const key of ['ledger', 'ledger-item', 'inventory-folder-items', 'inventory-access']) void qc.invalidateQueries({ queryKey: [key] });
    }
  });
  if (!fontsLoaded || !ready)
    return (
      <View style={{ flex: 1, backgroundColor: '#10043D' }}>
        <StatusBar style="light" />
        <LaunchCover ready={false} />
      </View>
    );
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <KeyboardProvider preload={false}>
          <QueryClientProvider client={qc}>
            <StatusBar style={!launchComplete || isDark ? 'light' : 'dark'} />
            <Gate>
              <Stack
                screenLayout={NativeScreenLayout}
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: c.bg },
                  animation: reducedMotion ? 'none' : 'slide_from_right',
                  animationDuration: 220,
                }}
              >
                <Stack.Screen name="index" />
                <Stack.Screen name="onboarding" options={{ animation: reducedMotion ? 'none' : 'fade' }} />
                <Stack.Screen name="login" options={{ animation: reducedMotion ? 'none' : 'slide_from_bottom' }} />
                <Stack.Screen name="data-consent" options={{ animation: reducedMotion ? 'none' : 'slide_from_bottom', gestureEnabled: false }} />
                <Stack.Screen name="(user)" options={{ animation: reducedMotion ? 'none' : 'fade' }} />
                <Stack.Screen name="(broker)" options={{ animation: reducedMotion ? 'none' : 'fade' }} />
                <Stack.Screen
                  name="agent-assignments/[id]"
                  options={{
                    presentation: 'transparentModal',
                    animation: reducedMotion ? 'none' : 'slide_from_bottom',
                    contentStyle: { backgroundColor: 'transparent' },
                  }}
                />
              </Stack>
              <AssistantButton key={assistantScope} />
            </Gate>
            <NotificationNavigation />
            <DraftPump />
            <LanguageSuggestion />
            <Toaster />
            <RequestLoader />
          </QueryClientProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
      {!launchComplete && <LaunchCover ready onComplete={() => setLaunchComplete(true)} />}
    </GestureHandlerRootView>
  );
}
