'use client';
import { useState } from 'react';
import { HALF_PROPERTY_NUMBERS, halfPropertyNumberPatch, type InventoryInput, type LedgerItem } from '@brokeriq/shared';
import { Field, Input } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/api';

export function HalfPropertyForm({
  initial,
  onSave,
  onDirty,
}: {
  initial: LedgerItem;
  onSave: (input: InventoryInput) => Promise<void>;
  onDirty?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form
      className="space-y-4"
      onChange={onDirty}
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const values = Object.fromEntries(new FormData(event.currentTarget));
        setBusy(true);
        setError('');
        try {
          await onSave({ ...halfPropertyNumberPatch(values, initial as unknown as Record<string, unknown>), expectedRevision: initial.revision });
        } catch (e) {
          setError(errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="text-sm text-muted">Edit the visible property values. Owner contacts, exact address, notes and media require Full access.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {HALF_PROPERTY_NUMBERS.map(([key, label]) => (
          <Field key={key} label={label}>
            <Input
              className="min-h-11"
              type="number"
              min={key === 'bhk' ? 1 : 0}
              step={key === 'bhk' ? 1 : 'any'}
              name={key}
              defaultValue={initial[key] ?? ''}
              disabled={busy}
            />
          </Field>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      <Button className="min-h-11" loading={busy}>
        Save property
      </Button>
    </form>
  );
}
