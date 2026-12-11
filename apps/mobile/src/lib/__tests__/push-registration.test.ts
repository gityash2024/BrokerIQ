import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { api, authStore } from '../api';
import { registerPush, unregisterPush, scheduleReminder, usePushRegistration, saveDeviceAlertPreferences, readDeviceAlertPreferences } from '../push';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
jest.mock('expo-device', () => ({ isDevice: true }));
jest.mock('../api', () => ({ api: jest.fn(), authStore: { get: jest.fn() }, registerSessionReset: jest.fn() }));
jest.mock('../i18n', () => ({ tr: (s: string) => s }));
jest.mock('../report-error', () => ({ reportAppError: jest.fn() }));
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  getNotificationChannelAsync: jest.fn(),
  AndroidNotificationVisibility: { PRIVATE: 0 },
  AndroidImportance: { HIGH: 4 },
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getDevicePushTokenAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
  getAllScheduledNotificationsAsync: jest.fn(),
  cancelScheduledNotificationAsync: jest.fn(),
  getPresentedNotificationsAsync: jest.fn(),
  dismissNotificationAsync: jest.fn(),
  setBadgeCountAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
  SchedulableTriggerInputTypes: { DATE: 'date' },
}));

const session = { user: { id: 'phone-owner', role: 'BROKER_AGENT' }, accessToken: 'isolated-local-test-token' } as any;
beforeEach(() => {
  jest.clearAllMocks();
  (authStore.get as jest.Mock).mockReturnValue(session);
  (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted' });
  (Notifications.getDevicePushTokenAsync as jest.Mock).mockResolvedValue({ type: 'android', data: 'local-device-token' });
  (Notifications.getAllScheduledNotificationsAsync as jest.Mock).mockResolvedValue([]);
  (Notifications.getPresentedNotificationsAsync as jest.Mock).mockResolvedValue([]);
  (api as jest.Mock).mockResolvedValue({ ok: true });
});

it('creates both Android channels with the system sound and keeps their existing ids', async () => {
  const platform = jest.replaceProperty(Platform, 'OS', 'android');
  try {
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValueOnce({ status: 'denied' });
    (Notifications.requestPermissionsAsync as jest.Mock).mockResolvedValueOnce({ status: 'denied' });
    expect(await registerPush()).toBeNull();
    const calls = jest.mocked(Notifications.setNotificationChannelAsync).mock.calls;
    expect(calls.map(([id]) => id)).toEqual(['default', 'brokeriq_notifications']);
    for (const [, options] of calls) expect(options).not.toHaveProperty('sound');
  } finally {
    platform.restore();
  }
});

it('cleans up a persisted registration after process restart and only removes this account reminders', async () => {
  jest.spyOn(SecureStore, 'getItemAsync').mockResolvedValueOnce(JSON.stringify({ userId: session.user.id, token: 'ExponentPushToken[persisted]' }));
  (authStore.get as jest.Mock).mockReturnValue(null);
  (Notifications.getAllScheduledNotificationsAsync as jest.Mock).mockResolvedValue([
    { identifier: 'own', content: { data: { recipientUserId: session.user.id } } },
    { identifier: 'another', content: { data: { recipientUserId: 'other' } } },
  ]);
  await unregisterPush(session.accessToken, session.user.id);
  expect(api).toHaveBeenCalledWith(
    '/me/push-tokens/ExponentPushToken%5Bpersisted%5D',
    expect.objectContaining({ method: 'DELETE', auth: false, headers: { Authorization: 'Bearer ' + session.accessToken } }),
  );
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(1);
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('own');
});

it('does not register a late token response under a different logged-in account', async () => {
  let finish!: (value: { data: string }) => void;
  (Notifications.getExpoPushTokenAsync as jest.Mock).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pending = registerPush();
  // Permission lookup precedes the OS token request.
  for (let i = 0; i < 8 && !finish; i++) await Promise.resolve();
  (authStore.get as jest.Mock).mockReturnValue({ user: { id: 'different-owner' } });
  finish({ data: 'ExponentPushToken[late]' });
  expect(await pending).toBeNull();
  expect(api).not.toHaveBeenCalled();
});

it('distinguishes OS token failure from Expo failure and registers on recovery', async () => {
  (Notifications.getDevicePushTokenAsync as jest.Mock).mockRejectedValueOnce(new Error('Firebase unavailable'));
  expect(await registerPush(false)).toBeNull();
  expect(usePushRegistration.getState().status).toBe('device');
  (Notifications.getExpoPushTokenAsync as jest.Mock)
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce({ data: 'ExponentPushToken[recovered]' });
  expect(await registerPush(false)).toBeNull();
  expect(usePushRegistration.getState().status).toBe('expo');
  jest.spyOn(SecureStore, 'setItemAsync').mockResolvedValueOnce(undefined);
  expect(await registerPush(false)).toBe('ExponentPushToken[recovered]');
  expect(usePushRegistration.getState().status).toBe('ready');
});

it('still cancels local alerts and OS previews when token removal is offline', async () => {
  jest.spyOn(SecureStore, 'getItemAsync').mockResolvedValueOnce(JSON.stringify({ userId: session.user.id, token: 'ExponentPushToken[offline]' }));
  (api as jest.Mock).mockRejectedValueOnce(new Error('Offline'));
  (Notifications.getAllScheduledNotificationsAsync as jest.Mock).mockResolvedValue([
    { identifier: 'own-offline', content: { data: { recipientUserId: session.user.id } } },
  ]);
  (Notifications.getPresentedNotificationsAsync as jest.Mock).mockResolvedValue([
    { request: { identifier: 'shown-offline', content: { data: { recipientUserId: session.user.id } } } },
  ]);
  await unregisterPush(session.accessToken, session.user.id);
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('own-offline');
  expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('shown-offline');
});

it('local reminders carry account and lead identity; logged-out scheduling creates nothing', async () => {
  const due = new Date(Date.now() + 3600_000);
  await scheduleReminder({ id: 'task-1', kind: 'FOLLOW_UP', leadId: 'lead-1', at: due.toISOString() }, 15);
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
    expect.objectContaining({
      content: expect.objectContaining({
        data: expect.objectContaining({ localReminder: true, recipientUserId: session.user.id, leadId: 'lead-1', taskId: 'task-1' }),
      }),
    }),
  );
  (Notifications.scheduleNotificationAsync as jest.Mock).mockClear();
  (authStore.get as jest.Mock).mockReturnValue(null);
  await scheduleReminder({ id: 'task-1', kind: 'FOLLOW_UP', leadId: 'lead-1', at: due.toISOString() }, 15);
  expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
});

it('does not reset existing Android channels or their custom mute settings', async () => {
  const platform = jest.replaceProperty(Platform, 'OS', 'android');
  const previous = Constants.expoConfig;
  Object.defineProperty(Constants, 'expoConfig', { configurable: true, value: { extra: { propertyAccessSoundBundled: true } } });
  (Notifications.getNotificationChannelAsync as jest.Mock).mockImplementation(async (id) => ({ id, importance: 4, sound: null }));
  try {
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValueOnce({ status: 'denied', canAskAgain: false });
    await registerPush(false);
    expect(Notifications.setNotificationChannelAsync).not.toHaveBeenCalled();
  } finally {
    platform.restore();
    Object.defineProperty(Constants, 'expoConfig', { configurable: true, value: previous });
    (Notifications.getNotificationChannelAsync as jest.Mock).mockReset();
  }
});
it('creates the stable property category once and inherits an existing default-channel mute', async () => {
  const platform = jest.replaceProperty(Platform, 'OS', 'android');
  const previous = Constants.expoConfig;
  Object.defineProperty(Constants, 'expoConfig', { configurable: true, value: { extra: { propertyAccessSoundBundled: true } } });
  (Notifications.getNotificationChannelAsync as jest.Mock).mockImplementation(async (id) =>
    id === 'default' ? { id, importance: 4, sound: null, enableVibrate: false } : null,
  );
  try {
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValueOnce({ status: 'denied', canAskAgain: false });
    await registerPush(false);
    expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith(
      'brokeriq_property_access',
      expect.objectContaining({ sound: null, enableVibrate: false, bypassDnd: false, lockscreenVisibility: 0 }),
    );
    expect(Notifications.setNotificationChannelAsync).not.toHaveBeenCalledWith('default', expect.anything());
  } finally {
    platform.restore();
    Object.defineProperty(Constants, 'expoConfig', { configurable: true, value: previous });
    (Notifications.getNotificationChannelAsync as jest.Mock).mockReset();
  }
});
it('keeps preview preferences account scoped and does not apply a late save to a switched account', async () => {
  jest.spyOn(SecureStore, 'getItemAsync').mockResolvedValueOnce(JSON.stringify({ imagePreviews: false, propertyAccessSound: false }));
  expect(await readDeviceAlertPreferences('owner-a')).toEqual({ imagePreviews: false, propertyAccessSound: false });
  const count = (api as jest.Mock).mock.calls.length;
  await saveDeviceAlertPreferences('different-owner', { imagePreviews: true, propertyAccessSound: true });
  expect((api as jest.Mock).mock.calls).toHaveLength(count);
});
it('updates a persisted token capability after restart without re-registering or replaying a notification', async () => {
  jest.spyOn(SecureStore, 'getItemAsync').mockResolvedValueOnce(JSON.stringify({ userId: session.user.id, token: 'ExponentPushToken[preferences]' }));
  await saveDeviceAlertPreferences(session.user.id, { imagePreviews: false, propertyAccessSound: false });
  expect(api).toHaveBeenCalledWith(
    '/me/push-tokens',
    expect.objectContaining({
      body: expect.objectContaining({ token: 'ExponentPushToken[preferences]', capabilities: { richImages: false, propertyAccessSound: false } }),
    }),
  );
  expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
  expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
});
it('does not report an offline capability change as a saved device preference', async () => {
  jest.spyOn(SecureStore, 'getItemAsync').mockResolvedValueOnce(JSON.stringify({ userId: session.user.id, token: 'ExponentPushToken[offline-preferences]' }));
  (api as jest.Mock).mockRejectedValueOnce(new Error('Offline'));
  await expect(saveDeviceAlertPreferences(session.user.id, { imagePreviews: false, propertyAccessSound: false })).rejects.toThrow('Offline');
  expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
});
