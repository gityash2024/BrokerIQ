import { NextResponse, type NextRequest } from 'next/server';
import { API_URL } from '@/lib/utils';

const REFRESH_INTERVAL_MS = 5_000;
let policy: { enabled: boolean; expiresAt: number } | undefined;
let refreshing: Promise<boolean> | undefined;

function screenCaptureIsProtected() {
  if (policy && policy.expiresAt > Date.now()) return Promise.resolve(policy.enabled);

  refreshing ??= (async () => {
    let enabled = true;
    try {
      const base = process.env.API_INTERNAL_URL || API_URL;
      const response = await fetch(`${base}/api/public/screen-capture-protection`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(800),
      });
      if (response.ok) enabled = (await response.json())?.enabled !== false;
    } catch {
      // Retain protection if the API is temporarily unavailable.
    }
    policy = { enabled, expiresAt: Date.now() + REFRESH_INTERVAL_MS };
    return enabled;
  })().finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}

export async function proxy(request: NextRequest) {
  const response = NextResponse.next();
  const destination = request.headers.get('sec-fetch-dest');
  const document = destination === 'document' || destination === 'iframe' || (!destination && request.headers.get('accept')?.includes('text/html'));
  if (document && (await screenCaptureIsProtected())) {
    response.headers.set('Permissions-Policy', 'display-capture=()');
  }
  return response;
}

export const config = {
  matcher: '/((?!api/|_next/|downloads/|release\\.json$|robots\\.txt$|sitemap\\.xml$).*)',
};
