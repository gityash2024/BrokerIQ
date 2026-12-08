'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
export function FormDraftNotice({
  draft,
  details,
}: {
  draft: { ready: boolean; savedDraft: unknown; error: string; stale: boolean; restore: () => void; discard: () => Promise<void> };
  details?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (!draft.ready)
    return (
      <p role="status" className="text-sm text-muted">
        Loading saved draft…
      </p>
    );
  if (draft.error)
    return (
      <p role="alert" className="text-sm text-danger">
        {draft.error}
      </p>
    );
  if (!draft.savedDraft) return null;
  return (
    <section className="space-y-2 rounded-xl border border-line bg-surface-2 p-3">
      <p className="font-semibold">Saved draft available</p>
      {draft.stale && <p className="text-sm text-muted">Saved draft is based on an older revision. Review the latest record before saving.</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={draft.stale} onClick={draft.restore}>
          Restore draft
        </Button>
        {draft.stale && (
          <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
            Saved draft details
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => void draft.discard().catch(() => undefined)}>
          Discard draft
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen} title="Saved draft details">
        {details}
      </Dialog>
    </section>
  );
}
