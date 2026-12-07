/** Shape validation only; the API verifies signature, live grants, approval and expiry. */
export function isPropertyGalleryToken(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 9000 && (/^[a-f0-9]{48}$/.test(value) || /^h\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(value));
}
