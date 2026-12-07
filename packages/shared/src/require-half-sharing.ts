import { inventoryAccessCapabilitiesSchema } from './inventory-access';

export const HALF_SHARING_CHECKING = 'Checking Half-access support…';
export const HALF_SHARING_UNSUPPORTED = 'Half access is not supported by this server yet. Full access remains available.';
export const HALF_SHARING_UNVERIFIED = 'Half access could not be verified. Refresh and try again before sharing.';

/**
 * Must run immediately before every Half grant/approval POST, without using query cache.
 * Older servers may strip accessMode and silently create Full access; fail closed instead.
 * The caller binds the read and subsequent write to the same authenticated account context.
 */
export async function requireHalfSharing(readCapabilities: () => Promise<unknown>): Promise<true> {
  let value: unknown;
  try {
    value = await readCapabilities();
  } catch (error) {
    const missing = error !== null && typeof error === 'object' && 'status' in error && error.status === 404;
    throw new Error(missing ? HALF_SHARING_UNSUPPORTED : HALF_SHARING_UNVERIFIED);
  }
  const parsed = inventoryAccessCapabilitiesSchema.safeParse(value);
  if (!parsed.success || parsed.data.version !== 1 || !parsed.data.accessModes.includes('HALF') || parsed.data.halfMediaReview !== true)
    throw new Error(HALF_SHARING_UNSUPPORTED);
  return true;
}
