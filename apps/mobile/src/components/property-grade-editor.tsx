import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { PROPERTY_GRADES, canEditPropertyGrade, propertyGradeLabel, type LedgerItem } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { api, captureAccountContext, assertAccountContext, errorMessage } from '@/lib/api';
import { Button, Sheet, Txt, Chip } from '@/ui';
import { toast } from '@/lib/toast';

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
      <Button
        style={{ alignSelf: 'flex-start' }}
        size="sm"
        variant="ghost"
        title="Grade"
        accessibilityLabel="Edit property grade"
        onPress={() => void begin()}
      />
      <Sheet
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        title="Property grade"
      >
        <Txt color="muted">Internal quality label for your firm. Clients do not see this grade.</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingVertical: 12 }}>
          {[...PROPERTY_GRADES, null].map((value) => (
            <Chip key={value ?? 'none'} label={value ?? 'Not recorded'} active={grade === value} disabled={busy || !snapshot} onPress={() => setGrade(value)} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button title="Cancel" variant="secondary" disabled={busy} onPress={() => setOpen(false)} />
          <Button title="Save grade" disabled={busy || !snapshot} loading={busy} onPress={() => void save()} />
        </View>
      </Sheet>
    </>
  );
}
