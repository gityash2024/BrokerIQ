import { PROPERTY_ACCESS_CHANNEL, PROPERTY_ACCESS_SOUND } from '@brokeriq/shared';
import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { api, authStore } from './api';
import { create } from './store';
import { reportAppError } from './report-error';
import { tr } from './i18n';

let lastRegistration: { userId: string; token: string } | null = null;
const TOKEN_KEY = 'biq.push-registration';
export type DeviceAlertPreferences = { imagePreviews: boolean; propertyAccessSound: boolean };
const PREFERENCES_KEY = 'biq.device-alert-preferences.';
const defaultAlertPreferences: DeviceAlertPreferences = { imagePreviews: true, propertyAccessSound: true };
export async function readDeviceAlertPreferences(userId: string): Promise<DeviceAlertPreferences> {
  try {
    const raw = await SecureStore.getItemAsync(PREFERENCES_KEY + userId);
    const value = raw ? JSON.parse(raw) : {};
    return {
      imagePreviews: typeof value.imagePreviews === 'boolean' ? value.imagePreviews : true,
      propertyAccessSound: typeof value.propertyAccessSound === 'boolean' ? value.propertyAccessSound : true,
    };
  } catch {
    return { ...defaultAlertPreferences };
  }
}
export async function saveDeviceAlertPreferences(userId: string, value: DeviceAlertPreferences) {
  if (authStore.get()?.user.id !== userId) return;
  // Only refresh this token's capabilities. No local notification or sound replay.
  const registration =
    lastRegistration?.userId === userId
      ? lastRegistration
      : await SecureStore.getItemAsync(TOKEN_KEY + '.' + userId)
          .then((raw) => (raw ? (JSON.parse(raw) as { userId: string; token: string }) : null))
          .catch(() => null);
  if (authStore.get()?.user.id !== userId) return;
  if (registration?.userId === userId)
    await api('/me/push-tokens', {
      method: 'POST',
      body: {
        token: registration.token,
        platform: Platform.OS,
        capabilities: {
          richImages: Platform.OS === 'android' && value.imagePreviews,
          propertyAccessSound: Constants.expoConfig?.extra?.propertyAccessSoundBundled === true && value.propertyAccessSound,
        },
      },
      ownerId: userId,
    });
  if (authStore.get()?.user.id === userId) await SecureStore.setItemAsync(PREFERENCES_KEY + userId, JSON.stringify(value));
}

type PushStatus = 'permission' | 'channel' | 'device' | 'expo' | 'server' | 'ready';
export const usePushRegistration = create<{ userId: string | null; status: PushStatus | null }>(() => ({ userId: null, status: null }));

async function waitForProvider<T>(request: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Push registration timed out')), 20_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const recipient = notification.request.content.data?.recipientUserId;
    const visible = !!authStore.get() && (!recipient || recipient === authStore.get()?.user.id);
    return { shouldShowBanner: visible, shouldShowList: visible, shouldPlaySound: visible, shouldSetBadge: visible };
  },
});

/** Registers the Expo push token with the API (no-op on simulators / when denied). */
export async function registerPush(requestPermission = true, refreshedToken?: Notifications.DevicePushToken) {
  const session = authStore.get();
  if (!session) return null;
  if (!Device.isDevice && Platform.OS !== 'android') return null;
  const setStatus = (status: PushStatus) => {
    if (authStore.get()?.user.id === session.user.id) usePushRegistration.setState({ userId: session.user.id, status });
  };
  let stage: PushStatus = 'permission';
  try {
    let channel: Notifications.NotificationChannel | null = null;
    if (Platform.OS === 'android') {
      // Existing OS channel settings are authoritative. Never recreate/reset a channel.
      channel = await Notifications.getNotificationChannelAsync('default');
      channel ??= await Notifications.setNotificationChannelAsync('default', {
        name: 'Default',
        importance: Notifications.AndroidImportance.HIGH,
        lightColor: '#4F46E5',
        vibrationPattern: [0, 250, 250, 250],
      });
      if (!(await Notifications.getNotificationChannelAsync('brokeriq_notifications')))
        await Notifications.setNotificationChannelAsync('brokeriq_notifications', {
          name: 'BrokerIQ Alerts',
          importance: Notifications.AndroidImportance.HIGH,
          lightColor: '#4F46E5',
          vibrationPattern: [0, 250, 250, 250],
        });
      if (Constants.expoConfig?.extra?.propertyAccessSoundBundled === true && !(await Notifications.getNotificationChannelAsync(PROPERTY_ACCESS_CHANNEL))) {
        await Notifications.setNotificationChannelAsync(PROPERTY_ACCESS_CHANNEL, {
          name: tr('Property access'),
          importance: channel?.importance ?? Notifications.AndroidImportance.HIGH,
          sound: channel?.sound === null ? null : PROPERTY_ACCESS_SOUND,
          lightColor: '#4F46E5',
          enableVibrate: channel?.enableVibrate ?? true,
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
          bypassDnd: false,
        });
      }
    }
    let permission = await Notifications.getPermissionsAsync();
    if (permission.status !== 'granted' && requestPermission && permission.canAskAgain !== false) permission = await Notifications.requestPermissionsAsync();
    if (permission.status !== 'granted') {
      setStatus('permission');
      return null;
    }
    if (channel && channel.importance === Notifications.AndroidImportance.NONE) {
      setStatus('channel');
      return null;
    }
    stage = 'device';
    const devicePushToken = refreshedToken ?? (await waitForProvider(Notifications.getDevicePushTokenAsync()));
    if (authStore.get()?.user.id !== session.user.id) return null;
    stage = 'expo';
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? 'a92f8cc4-87c0-476c-aaae-513bfa29ad08';
    const { data } = await waitForProvider(Notifications.getExpoPushTokenAsync({ projectId, devicePushToken }));
    if (authStore.get()?.user.id !== session.user.id) return null;
    stage = 'server';
    const preferences = await readDeviceAlertPreferences(session.user.id);
    if (authStore.get()?.user.id !== session.user.id) return null;
    await api('/me/push-tokens', {
      method: 'POST',
      body: {
        token: data,
        platform: Platform.OS,
        capabilities: {
          richImages: Platform.OS === 'android' && preferences.imagePreviews,
          propertyAccessSound: Constants.expoConfig?.extra?.propertyAccessSoundBundled === true && preferences.propertyAccessSound,
        },
      },
      ownerId: session.user.id,
    });
    if (authStore.get()?.user.id !== session.user.id) {
      await api(`/me/push-tokens/${encodeURIComponent(data)}`, {
        method: 'DELETE',
        auth: false,
        headers: { Authorization: `Bearer ${session.accessToken}` },
      }).catch(() => undefined);
      return null;
    }
    const registration = { userId: session.user.id, token: data };
    await SecureStore.setItemAsync(TOKEN_KEY + '.' + session.user.id, JSON.stringify(registration));
    if (authStore.get()?.user.id !== session.user.id) {
      await SecureStore.deleteItemAsync(TOKEN_KEY + '.' + session.user.id);
      await api(`/me/push-tokens/${encodeURIComponent(data)}`, {
        method: 'DELETE',
        auth: false,
        headers: { Authorization: `Bearer ${session.accessToken}` },
      }).catch(() => undefined);
      return null;
    }
    lastRegistration = registration;
    setStatus('ready');
    return data;
  } catch {
    setStatus(stage);
    // Provider errors can include tokens or response bodies. Report only the failed step.
    reportAppError(new Error('Device push setup failed at ' + stage), '/notifications');
    return null;
  }
}

export async function unregisterPush(accessToken?: string, ownerId?: string) {
  if (!ownerId) return;
  const key = TOKEN_KEY + '.' + ownerId;
  const persisted = await SecureStore.getItemAsync(key)
    .then((value) => (value ? (JSON.parse(value) as { token: string }) : null))
    .catch(() => null);
  const token = lastRegistration?.userId === ownerId ? lastRegistration.token : persisted?.token;
  if (lastRegistration?.userId === ownerId) lastRegistration = null;
  await SecureStore.deleteItemAsync(key);
  if (token)
    await api(`/me/push-tokens/${encodeURIComponent(token)}`, {
      method: 'DELETE',
      ...(accessToken ? { auth: false, headers: { Authorization: `Bearer ${accessToken}` } } : {}),
    }).catch(() => undefined);
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled.filter((n) => n.content.data?.recipientUserId === ownerId).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
  );
  const displayed = await Notifications.getPresentedNotificationsAsync();
  await Promise.all(
    displayed.filter((n) => n.request.content.data?.recipientUserId === ownerId).map((n) => Notifications.dismissNotificationAsync(n.request.identifier)),
  );
  await Notifications.setBadgeCountAsync(0);
}

export { scheduleReminder, reconcileLocalReminders } from './local-reminders';
