'use client';

import { apiBlob, assertAccountContext, type AccountContext } from './api';

/** Download the unchanged source, even when the player is showing a compatibility rendition. */
export async function downloadInboxOriginal(path: string, owner: AccountContext) {
  assertAccountContext(owner);
  const originalPath = path.split('?')[0];
  if (!/^\/media\/f\/(chat|whatsappattachment|scan)\//.test(originalPath)) throw new Error('Untrusted attachment download');
  const blob = await apiBlob(originalPath);
  assertAccountContext(owner);
  const url = URL.createObjectURL(blob);
  try {
    assertAccountContext(owner);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'whatsapp-attachment';
    link.click();
  } finally {
    // Let the browser consume the download before releasing the private object URL.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
