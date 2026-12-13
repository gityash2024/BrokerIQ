'use client';
import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { api, ApiError, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/field';
import { Dialog } from '@/components/ui/dialog';
import { IntegrationBanner } from '@/components/ui/api-error';

/** A suggestion never replaces the editor until the author explicitly applies it. */
type DescriptionProps = { facts: Record<string, unknown>; description: string; onApply: (text: string) => void };
export function AiDescriptionPreview(props: DescriptionProps) {
  const { user } = useAuth();
  const context = captureAccountContext();
  return (
    <ScopedDescription
      key={JSON.stringify([user?.id, user?.role, user?.organization?.id, user?.rolePermissions, user?.delegatedPermissions, context.revision])}
      {...props}
    />
  );
}
function ScopedDescription({ facts, description, onApply }: DescriptionProps) {
  const requestOwner = useRef(captureAccountContext());
  const [busy, setBusy] = useState(false),
    [suggestion, setSuggestion] = useState<string | null>(null),
    [error, setError] = useState<unknown>(null);
  const latest = useRef(''),
    snapshot = useRef(''),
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
    const owner = captureAccountContext(),
      original = latest.current;
    requestOwner.current = owner;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ description: string }>('/listings/ai/description', {
        method: 'POST',
        body: { ...facts, tone: 'professional', language: 'en' },
        ownerContext: owner,
      });
      assertAccountContext(owner);
      if (!alive.current) return;
      if (original !== latest.current) throw new Error('Property details changed. Generate a fresh suggestion; your text is unchanged.');
      snapshot.current = original;
      setSuggestion(result.description);
    } catch (e) {
      if (alive.current) setError(e);
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }
  function apply() {
    try {
      assertAccountContext(requestOwner.current);
    } catch (e) {
      setError(e);
      setSuggestion(null);
      return;
    }
    if (latest.current !== snapshot.current) return setError(new Error('Property details changed. Generate a fresh suggestion; your text is unchanged.'));
    if (suggestion?.trim()) {
      onApply(suggestion.trim());
      setSuggestion(null);
    }
  }
  return (
    <div className="space-y-2">
      <Button type="button" size="sm" variant="secondary" onClick={() => void generate()} loading={busy}>
        <Sparkles className="size-4" /> Draft with AI
      </Button>
      {!!error &&
        (error instanceof ApiError && error.isNotConfigured && error.body.integration ? (
          <IntegrationBanner compact name={error.body.integration.name} message={error.body.message} />
        ) : (
          <p role="alert" className="text-sm text-danger">
            {errorMessage(error)}
          </p>
        ))}
      <Dialog
        open={suggestion !== null}
        onOpenChange={(open) => {
          if (!open) setSuggestion(null);
        }}
        title="Review AI description"
        description="Check the facts and edit before applying. Your existing description stays unchanged until you choose Use description."
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setSuggestion(null)}>
              Keep existing text
            </Button>
            <Button type="button" disabled={!suggestion?.trim() || latest.current !== snapshot.current} onClick={apply}>
              Use description
            </Button>
          </>
        }
      >
        <Textarea aria-label="AI description suggestion" rows={8} value={suggestion ?? ''} onChange={(e) => setSuggestion(e.target.value)} />
        {latest.current !== snapshot.current && (
          <p role="alert" className="mt-2 text-sm text-danger">
            Property details changed. Close this preview and generate again.
          </p>
        )}
      </Dialog>
    </div>
  );
}
