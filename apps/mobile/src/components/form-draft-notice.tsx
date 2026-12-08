import { useState } from 'react';
import { View } from 'react-native';
import { Button, Row, Sheet, Txt } from '@/ui';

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
      <Txt v="caption" color="muted">
        Loading saved draft…
      </Txt>
    );
  if (draft.error)
    return (
      <Txt v="caption" color="danger" accessibilityRole="alert">
        {draft.error}
      </Txt>
    );
  if (!draft.savedDraft) return null;
  return (
    <View style={{ gap: 6 }}>
      <Txt v="bodyStrong">Saved draft available</Txt>
      {draft.stale && (
        <Txt v="caption" color="muted">
          Saved draft is based on an older revision. Review the latest record before saving.
        </Txt>
      )}
      <Row wrap gap={6}>
        <Button title="Restore draft" size="sm" variant="secondary" disabled={draft.stale} onPress={draft.restore} />
        {draft.stale && <Button title="Saved draft details" size="sm" variant="ghost" onPress={() => setOpen(true)} />}
        <Button title="Discard draft" size="sm" variant="ghost" onPress={() => void draft.discard().catch(() => undefined)} />
      </Row>
      <Sheet open={open} title="Saved draft details" onClose={() => setOpen(false)}>
        {details}
      </Sheet>
    </View>
  );
}
