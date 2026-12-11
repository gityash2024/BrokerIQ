/** Stable notification category: a new event category, never a versioned/reset channel. */
export const PROPERTY_ACCESS_CHANNEL = 'brokeriq_property_access';
export const PROPERTY_ACCESS_SOUND = 'brokeriq_property_access.wav';
export const PROPERTY_ACCESS_SOUND_SHA256 = '708f4b07d687e997956e1f970d97a51b4dda7b5de3e4d01a96c4dd4af80fb8e5';
export const propertyAccessNotification = (kind: unknown) =>
  typeof kind === 'string' && ['INVENTORY_ACCESS_REQUESTED', 'INVENTORY_ACCESS_APPROVED', 'INVENTORY_ACCESS_REJECTED'].includes(kind);

/** Stored on the token's existing platform string; legacy tokens remain unchanged. */
export function pushDevicePlatform(platform: string, capabilities?: { richImages?: boolean; propertyAccessSound?: boolean }, sessionId?: string) {
  return ['android', 'ios'].includes(platform) && capabilities
    ? `${platform}:preview${capabilities.richImages === true ? 1 : 0}:access${capabilities.propertyAccessSound === true ? 1 : 0}${sessionId ? ':' + sessionId : ''}`
    : platform;
}
export function pushDeviceCapabilities(platform: string) {
  const match = /^(android|ios):preview([01]):access([01])(?::([A-Za-z0-9_-]{1,100}))?$/.exec(platform);
  return { platform: match?.[1] ?? platform, richImages: match?.[2] === '1', propertyAccessSound: match?.[3] === '1', sessionId: match?.[4] };
}
