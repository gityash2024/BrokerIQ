import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { incompleteInventoryCopy } from '@brokeriq/shared';
import { Button, Row, Sheet, Txt } from '@/ui';

/** A confirmation never queues a mutation until the user presses Continue. */
export function useInventoryCompletenessDialog() {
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
    <Sheet open={!!request} onClose={() => finish(false)} title={incompleteInventoryCopy.title}>
      <View style={{ gap: 12 }}>
        <Txt color="muted">{incompleteInventoryCopy.description}</Txt>
        {request?.fields.map((field) => (
          <Txt key={field}>• {field}</Txt>
        ))}
        {request?.availability && <Txt color="muted">{incompleteInventoryCopy.availability}</Txt>}
        <Row gap={8} wrap>
          <Button title={incompleteInventoryCopy.edit} variant="secondary" onPress={() => finish(false)} />
          <Button title={incompleteInventoryCopy.continue} onPress={() => finish(true)} />
        </Row>
      </View>
    </Sheet>
  );
  return { confirm, dialog };
}
