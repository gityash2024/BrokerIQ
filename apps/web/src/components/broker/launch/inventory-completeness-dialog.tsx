'use client';

import { useEffect, useRef, useState } from 'react';
import { incompleteInventoryCopy } from '@brokeriq/shared';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';

/** Resolve only an explicit Continue; closing/editing/unmounting performs no write. */
export function useInventoryCompletenessDialog() {
  const { t } = useI18n();
  const [request, setRequest] = useState<{ fields: string[]; availability: boolean } | null>(null);
  const pending = useRef<((confirmed: boolean) => void) | null>(null);
  useEffect(() => () => pending.current?.(false), []);
  function finish(confirmed: boolean) {
    const resolve = pending.current;
    pending.current = null;
    setRequest(null);
    resolve?.(confirmed);
  }
  function confirm(fields: string[], availability = false) {
    if (!fields.length) return Promise.resolve(true);
    pending.current?.(false);
    setRequest({ fields, availability });
    return new Promise<boolean>((resolve) => {
      pending.current = resolve;
    });
  }
  const dialog = (
    <Dialog open={!!request} onOpenChange={(open) => !open && finish(false)} title={t(incompleteInventoryCopy.title)}>
      <p className="text-sm text-muted">{t(incompleteInventoryCopy.description)}</p>
      <ul className="mt-3 list-disc space-y-1 ps-5 text-sm">
        {request?.fields.map((field) => (
          <li key={field}>{t(field)}</li>
        ))}
      </ul>
      {request?.availability && <p className="mt-3 text-sm text-muted">{t(incompleteInventoryCopy.availability)}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => finish(false)}>
          {t(incompleteInventoryCopy.edit)}
        </Button>
        <Button type="button" onClick={() => finish(true)}>
          {t(incompleteInventoryCopy.continue)}
        </Button>
      </div>
    </Dialog>
  );
  return { confirm, dialog };
}
