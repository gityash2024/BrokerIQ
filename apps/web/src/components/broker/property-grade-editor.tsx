'use client';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { PROPERTY_GRADES, canEditPropertyGrade, propertyGradeLabel, type LedgerItem } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { api, captureAccountContext, assertAccountContext, errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { toast } from 'sonner';

export function PropertyGradeEditor({ item }: { item: LedgerItem }) {
  const { user } = useAuth();
  const scope = JSON.stringify([user?.id, user?.organization?.id, user?.role, user?.rolePermissions, user?.delegatedPermissions]);
  return canEditPropertyGrade(user) && item.canEdit !== false ? <ScopedGradeEditor key={scope + item.id} item={item} /> : null;
}
function ScopedGradeEditor({ item }: { item: LedgerItem }) {
  const qc = useQueryClient();
  const mounted = useRef(true);
  const locked = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [snapshot, setSnapshot] = useState<LedgerItem | null>(null);
  const [grade, setGrade] = useState<string | null>(null);
  const [owner] = useState(captureAccountContext);
  const invalidate = () => Promise.all(['inventory-folder-items', 'ledger-item', 'ledger'].map((key) => qc.invalidateQueries({ queryKey: [key] })));
  async function begin() {
    if (locked.current) return;
    locked.current = true;
    setOpen(true);
    setBusy(true);
    setSnapshot(null);
    try {
      const fresh = await api<LedgerItem>(`/inventory/${encodeURIComponent(item.id)}`, { ownerContext: owner });
      if (!mounted.current) return;
      assertAccountContext(owner);
      if (fresh.canEdit === false || !Number.isInteger(fresh.revision)) throw new Error('Property access changed. Reopen the list.');
      setSnapshot(fresh);
      setGrade(propertyGradeLabel(fresh.details));
    } catch (error) {
      if (!mounted.current) return;
      toast.error(errorMessage(error));
      setOpen(false);
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function save() {
    if (!snapshot || locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      await api(`/inventory/${encodeURIComponent(snapshot.id)}/grade`, {
        method: 'PATCH',
        body: { grade, expectedRevision: snapshot.revision },
        ownerContext: owner,
      });
      if (!mounted.current) return;
      assertAccountContext(owner);
      setOpen(false);
      await invalidate();
      if (mounted.current) toast.success('Property grade updated');
    } catch (error) {
      if (!mounted.current) return;
      toast.error(errorMessage(error));
      setOpen(false);
      await invalidate();
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <>
      <Button size="sm" variant="ghost" aria-label="Edit property grade" onClick={() => void begin()}>
        <Pencil className="size-3.5" aria-hidden /> Grade
      </Button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
        title="Property grade"
        description="Internal quality label for your firm. Clients do not see this grade."
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy || !snapshot} loading={busy} onClick={() => void save()}>
              Save grade
            </Button>
          </>
        }
      >
        <fieldset disabled={busy || !snapshot} className="grid gap-2">
          <legend className="sr-only">Choose a property grade</legend>
          {[...PROPERTY_GRADES, null].map((value) => (
            <label key={value ?? 'none'} className="flex min-h-11 items-center gap-3 rounded-xl border border-line px-3 py-2">
              <input type="radio" name="property-grade" value={value ?? ''} checked={grade === value} onChange={() => setGrade(value)} />
              {value ?? 'Not recorded'}
            </label>
          ))}
        </fieldset>
      </Dialog>
    </>
  );
}
