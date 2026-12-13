import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Sparkles } from 'lucide-react-native';
import { api, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { Button, Input, Sheet, Txt } from '@/ui';

type DescriptionProps = { facts: Record<string, unknown>; description: string; onApply: (text: string) => void };
export function AiDescriptionPreview(props: DescriptionProps) {
  const { user } = useAuth();
  const context = captureAccountContext();
  return (
    <ScopedDescription
      key={JSON.stringify([user?.id, user?.role, user?.organization?.id, user?.rolePermissions, user?.delegatedPermissions, context.epoch])}
      {...props}
    />
  );
}
function ScopedDescription({ facts, description, onApply }: DescriptionProps) {
  const { c } = useTheme();
  const [busy, setBusy] = useState(false),
    [suggestion, setSuggestion] = useState<string | null>(null),
    [error, setError] = useState('');
  const latest = useRef(''),
    snapshot = useRef(''),
    owner = useRef(captureAccountContext()),
    alive = useRef(true),
    lock = useRef(false);
  latest.current = JSON.stringify({ facts, description });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function generate() {
    if (lock.current) return;
    const original = latest.current,
      requestOwner = owner.current;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await api<{ description: string }>('/listings/ai/description', {
        method: 'POST',
        body: { ...facts, tone: 'professional', language: 'en' },
        ownerContext: requestOwner,
      });
      assertAccountContext(requestOwner);
      if (!alive.current) return;
      if (original !== latest.current) throw new Error('Property details changed. Generate again; your text is unchanged.');
      snapshot.current = original;
      setSuggestion(result.description);
    } catch (e) {
      if (alive.current) setError(errorMessage(e));
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }
  function apply() {
    try {
      assertAccountContext(owner.current);
      if (latest.current !== snapshot.current) throw new Error('Property details changed. Generate again; your text is unchanged.');
      if (suggestion?.trim()) {
        onApply(suggestion.trim());
        setSuggestion(null);
      }
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <View style={{ gap: 6 }}>
      <Button
        title="Draft with AI"
        variant="secondary"
        icon={<Sparkles size={16} color={c.primary} />}
        loading={busy}
        onPress={() => void generate()}
        style={{ alignSelf: 'flex-start' }}
      />
      {!!error && <Txt color="danger">{error}</Txt>}
      <Sheet open={suggestion !== null} onClose={() => setSuggestion(null)} title="Review AI description">
        <Txt color="muted">Check and edit the facts. Your existing description stays unchanged until you choose Use description.</Txt>
        <Input accessibilityLabel="AI description suggestion" multiline value={suggestion ?? ''} onChangeText={setSuggestion} />
        {latest.current !== snapshot.current && <Txt color="danger">Property details changed. Close this preview and generate again.</Txt>}
        <Button title="Use description" disabled={!suggestion?.trim() || latest.current !== snapshot.current} onPress={apply} />
        <Button title="Keep existing text" variant="ghost" onPress={() => setSuggestion(null)} />
      </Sheet>
    </View>
  );
}
