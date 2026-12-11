import test from 'node:test';
import assert from 'node:assert/strict';
import { propertyAccessNotification, pushDeviceCapabilities, pushDevicePlatform, PROPERTY_ACCESS_CHANNEL, PROPERTY_ACCESS_SOUND } from '../notification-push';
test('legacy push registrations retain their platform and default behavior', () => {
  assert.equal(pushDevicePlatform('android'), 'android');
  assert.deepEqual(pushDeviceCapabilities('android'), { platform: 'android', richImages: false, propertyAccessSound: false, sessionId: undefined });
  assert.equal(pushDevicePlatform('web', { richImages: true, propertyAccessSound: true }), 'web');
});
test('device capabilities are opt-in and bound to the authenticating session', () => {
  const value = pushDevicePlatform('android', { richImages: true, propertyAccessSound: true }, 'session_813');
  assert.deepEqual(pushDeviceCapabilities(value), { platform: 'android', richImages: true, propertyAccessSound: true, sessionId: 'session_813' });
  assert.equal(pushDeviceCapabilities('android:preview9:access1:session').propertyAccessSound, false);
  assert.equal(PROPERTY_ACCESS_CHANNEL, 'brokeriq_property_access');
  assert.equal(PROPERTY_ACCESS_SOUND, 'brokeriq_property_access.wav');
});
test('only property access events choose the dedicated category', () => {
  for (const kind of ['INVENTORY_ACCESS_REQUESTED', 'INVENTORY_ACCESS_APPROVED', 'INVENTORY_ACCESS_REJECTED'])
    assert.equal(propertyAccessNotification(kind), true);
  for (const kind of ['NEW_MESSAGE', 'LEAD_ASSIGNED', 'INVENTORY_UPDATED', null]) assert.equal(propertyAccessNotification(kind), false);
});
