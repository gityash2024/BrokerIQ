'use client';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import {
  hasDelegatedAccess,
  PropertySharingReview,
  PropertySharingReviewRequired,
  type PropertySharingContext,
  inventoryAccessNeedsRefresh,
  inventoryShareFingerprint,
  clientPropertyShare,
  propertyGalleryDraft,
  propertyShareMessages,
  sendPropertyBatch,
  shareablePropertyPhotoUrls,
  shareablePropertyVideoUrls,
  visitInventoryTitle,
  visitInventoryDetails,
  type LedgerItem,
} from '@brokeriq/shared';
import { VisitPropertyPicker } from './visit-property-picker';
import { api, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { Link2 } from 'lucide-react';

type ShareProps = {
  conversationId?: string;
  draftPrefix?: string;
  messageLimit?: number;
  onDraft: (draft: string) => void;
  onSend?: (text: string) => Promise<boolean>;
};

export function InboxPropertyShare(props: ShareProps) {
  const { user } = useAuth();
  const scope = JSON.stringify([
    user?.id,
    user?.role,
    user?.organization?.id,
    user?.rolePermissions ?? [],
    user?.delegatedPermissions ?? [],
    props.conversationId,
  ]);
  return <ScopedInboxPropertyShare key={scope} {...props} />;
}

function ScopedInboxPropertyShare({ onDraft, onSend, draftPrefix = '', messageLimit = 4096, conversationId }: ShareProps) {
  const { user } = useAuth();
  const owner = useRef(captureAccountContext()).current;
  const canBrowse = hasDelegatedAccess(user, 'inventory', 'view');
  const [items, setItems] = useState<LedgerItem[]>([]);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [mediaMode, setMediaMode] = useState<'BOTH' | 'PHOTOS' | 'VIDEOS' | 'DETAILS'>('BOTH');
  const [messages, setMessages] = useState<string[]>([]);
  const [sent, setSent] = useState(0);
  const [stopped, setStopped] = useState(false);
  const [stale, setStale] = useState(false);
  const [historyReview] = useState(() => new PropertySharingReview());
  const [historyState, setHistoryState] = useState(() => historyReview.snapshot());
  async function reviewHistory(selected: LedgerItem[], required: boolean) {
    if (!conversationId) return;
    try {
      await historyReview.refresh(
        (path) => api<PropertySharingContext>(path, { ownerContext: owner }),
        conversationId,
        selected.map((item) => item.id),
        required,
      );
      assertAccountContext(owner);
    } finally {
      if (mounted.current) setHistoryState(historyReview.snapshot());
    }
  }
  const prepared = useRef<{ items: LedgerItem[]; fingerprints: string[] } | null>(null);
  const accepted = useRef(0);
  const draftFits = (message: string) => draftPrefix.length + (draftPrefix ? 2 : 0) + message.length <= messageLimit;
  async function currentItems(selected: readonly LedgerItem[]) {
    const fresh: LedgerItem[] = [];
    for (const selectedItem of selected) {
      assertAccountContext(owner);
      if (!['OWN', 'APPROVED'].includes(selectedItem.detailAccess ?? 'OWN')) throw new Error('Request property detail access before sharing.');
      const item = await api<LedgerItem>(`/inventory/${encodeURIComponent(selectedItem.id)}`, { ownerContext: owner });
      assertAccountContext(owner);
      if (!mounted.current) throw new Error('Property access changed. Reopen this screen before sharing.');
      if (item.id !== selectedItem.id || inventoryAccessNeedsRefresh(item, Date.now()) || !['OWN', 'APPROVED'].includes(item.detailAccess ?? 'OWN')) {
        throw new Error('Request property detail access before sharing.');
      }
      fresh.push(item);
    }
    return fresh;
  }
  async function verifyPrepared(index?: number) {
    const snapshot = prepared.current;
    if (!snapshot) throw new Error('Property details or access changed. Review the refreshed preview before sharing.');
    let fresh: LedgerItem[];
    try {
      fresh = await currentItems(index === undefined ? snapshot.items : [snapshot.items[index]]);
      if (fresh.some((item, offset) => inventoryShareFingerprint(item) !== snapshot.fingerprints[index === undefined ? offset : index])) {
        if (!accepted.current) setItems(index === undefined ? fresh : items.map((item) => (item.id === fresh[0].id ? fresh[0] : item)));
        throw new Error('Property details or access changed. Review the refreshed preview before sharing.');
      }
    } catch (error) {
      prepared.current = null;
      if (!accepted.current) {
        setMessages([]);
        setStopped(false);
      } else {
        setStale(true);
        setStopped(true);
      }
      throw error;
    }
    await reviewHistory(fresh, true);
  }
  async function addDraft(message: string, index: number) {
    if (lock.current || stopped) return;
    lock.current = true;
    setBusy(true);
    try {
      assertAccountContext(owner);
      if (!draftFits(message)) throw new Error('Your existing draft is preserved. Send these property messages separately.');
      await verifyPrepared(index);
      assertAccountContext(owner);
      if (!mounted.current) return;
      onDraft(draftPrefix ? draftPrefix + '\n\n' + message : message);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const reset = () => {
    historyReview.reset();
    setHistoryState(historyReview.snapshot());
    setMessages([]);
    setSent(0);
    setStopped(false);
    setStale(false);
    accepted.current = 0;
    prepared.current = null;
  };
  const change = (next: LedgerItem[]) => {
    if (lock.current) return;
    setItems(next);
    reset();
  };
  async function prepare() {
    if (!items.length || lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const selected = await currentItems(items);
      const descriptions: string[] = [];
      for (const item of selected) {
        assertAccountContext(owner);
        if (!['OWN', 'APPROVED'].includes(item.detailAccess ?? 'OWN')) throw new Error('Request property detail access before sharing.');
        const descriptionItem = mediaMode === 'PHOTOS' ? { ...item, videoUrls: [] } : mediaMode === 'VIDEOS' ? { ...item, photoUrls: [] } : item;
        let text = clientPropertyShare(descriptionItem);
        if (mediaMode !== 'DETAILS' && (shareablePropertyPhotoUrls(item.photoUrls).length || shareablePropertyVideoUrls(item.videoUrls).length)) {
          const hasPhotos = mediaMode !== 'VIDEOS' && !!shareablePropertyPhotoUrls(item.photoUrls).length;
          const hasVideos = mediaMode !== 'PHOTOS' && !!shareablePropertyVideoUrls(item.videoUrls).length;
          if (!hasPhotos && !hasVideos)
            throw new Error(`${item.propertyCode || 'Selected property'} has no selected media. Choose another media option or details only.`);
          const gallery = await api<{ url: string }>(`/inventory/${item.id}/photo-gallery`, {
            method: 'POST',
            body: { mediaMode },
            ownerContext: owner,
          });
          text = propertyGalleryDraft(
            text,
            gallery.url,
            mediaMode === 'VIDEOS' ? 'VIDEOS' : mediaMode !== 'PHOTOS' && !!shareablePropertyVideoUrls(item.videoUrls).length,
          );
        }
        descriptions.push(text);
      }
      assertAccountContext(owner);
      const nextMessages = propertyShareMessages(descriptions, messageLimit);
      if (nextMessages.length !== selected.length) throw new Error('Review each selected property before sharing.');
      await reviewHistory(selected, false);
      assertAccountContext(owner);
      prepared.current = { items: selected, fingerprints: selected.map(inventoryShareFingerprint) };
      setItems(selected);
      setMessages(nextMessages);
      accepted.current = 0;
      setSent(0);
      setStopped(false);
      setStale(false);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function addAllDraft() {
    if (lock.current || stopped) return;
    lock.current = true;
    setBusy(true);
    try {
      const message = messages.join('\n\n');
      if (!draftFits(message)) throw new Error('Your existing draft is preserved. Send these property messages separately.');
      await verifyPrepared();
      assertAccountContext(owner);
      if (mounted.current) onDraft(draftPrefix ? draftPrefix + '\n\n' + message : message);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function sendAll() {
    if (!onSend || lock.current || stopped || !messages.length || sent) return;
    lock.current = true;
    setBusy(true);
    try {
      await verifyPrepared();
      const result = await sendPropertyBatch(
        messages,
        async (text) => {
          assertAccountContext(owner);
          if (!mounted.current) return false;
          await verifyPrepared(accepted.current);
          assertAccountContext(owner);
          if (!mounted.current) return false;
          return onSend(text);
        },
        (count) => {
          accepted.current = count;
          setSent(count);
        },
      );
      setStopped(!result.complete);
      if (result.complete) toast.success('All property messages accepted for sending. Delivery status is shown in Inbox.');
    } catch (error) {
      setStopped(!(error instanceof PropertySharingReviewRequired) || accepted.current > 0);
      toast.error(errorMessage(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (!canBrowse) return <p className="text-sm text-muted">Ask your Broker Admin for Inventory view access to choose properties.</p>;
  return (
    <div className="space-y-3">
      {!messages.length && (
        <VisitPropertyPicker
          conversationId={conversationId}
          value={null}
          onChange={() => undefined}
          purpose="photos"
          multiple={{ values: items, onChange: change }}
        />
      )}
      {!messages.length && !!items.length && (
        <>
          <details className="rounded-xl border border-line px-3 py-2">
            <summary className="cursor-pointer text-xs font-semibold">Selected property details</summary>{' '}
            <div className="max-h-52 space-y-3 overflow-y-auto">
              {items.map((item) => (
                <p key={item.id} className="whitespace-pre-line rounded-xl bg-surface-2 p-3 text-sm">
                  {clientPropertyShare(item)}
                </p>
              ))}
            </div>
          </details>
          <div className="sticky bottom-0 z-10 flex items-center gap-2 border-t border-line bg-surface pt-2">
            <label className="min-w-0 flex-1">
              <span className="sr-only">Choose sharing format</span>
              <select
                aria-label="Choose sharing format"
                value={mediaMode}
                disabled={busy}
                onChange={(event) => setMediaMode(event.target.value as typeof mediaMode)}
                className="min-h-11 w-full rounded-xl border border-line bg-surface px-2 text-sm font-semibold"
              >
                <option value="BOTH">Photos + videos</option>
                <option value="PHOTOS">Photos only</option>
                <option value="VIDEOS">Videos only</option>
                <option value="DETAILS">Details only</option>
              </select>
            </label>
            <Button
              external
              href={
                '/broker/inventory/client-links?ids=' +
                encodeURIComponent(
                  items
                    .map((item) => item.id)
                    .slice(0, 20)
                    .join(','),
                )
              }
              variant="secondary"
              size="icon"
              className="min-h-11 min-w-11"
              aria-label="Create client property link"
              disabled={busy || !items.length || items.length > 20}
            >
              <Link2 className="size-4" />
            </Button>
            <Button className="min-h-11 flex-1" loading={busy} disabled={busy || !items.length} onClick={() => void prepare()}>
              Preview {items.length} {items.length === 1 ? 'property' : 'properties'}
            </Button>
          </div>
        </>
      )}
      {!!messages.length && conversationId && (historyState.repeated > 0 || historyState.unavailable) && (
        <div role="status" className="space-y-2 rounded-xl border border-amber-300 bg-amber-50/50 p-3 text-sm dark:bg-amber-950/20">
          <p>
            {historyState.unavailable
              ? 'Sharing history is unavailable. Check this client’s conversation before continuing.'
              : `${historyState.repeated} selected properties already have a successful sharing record for this client.`}
          </p>
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={historyState.acknowledged}
              onChange={(event) => {
                historyReview.acknowledge(event.target.checked);
                setHistoryState(historyReview.snapshot());
              }}
            />
            I reviewed the history; share again if needed.
          </label>
        </div>
      )}
      {!!messages.length && historyState.historyLimited && (
        <p className="text-xs text-muted">History covers the latest 1,000 successful sharing records for this client. Check older messages if needed.</p>
      )}
      {!!messages.length && (
        <>
          <div className="rounded-xl border border-brand-300 p-3">
            {items.map((item) => (
              <div key={item.id} className="mb-2 last:mb-0">
                <p className="font-semibold">{visitInventoryTitle(item)}</p>
                <p className="text-xs text-muted">{visitInventoryDetails(item, 'photos')}</p>
              </div>
            ))}
            {!sent && !stopped && (
              <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={reset}>
                Change properties
              </Button>
            )}
          </div>
          <p role="status" className="text-xs text-muted">
            {items.length} properties · {messages.length} messages · {sent} accepted
          </p>
          {messages.map((message, index) => (
            <div key={index} className="space-y-2 rounded-xl bg-surface-2 p-3">
              <p className="text-xs text-muted">
                Message {index + 1}
                {index < sent ? ' · accepted' : ''}
              </p>
              <p className="whitespace-pre-line text-sm">{message}</p>
              {!onSend && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    assertAccountContext(owner);
                    void addDraft(message, index);
                  }}
                >
                  Add message {index + 1} to draft
                </Button>
              )}
            </div>
          ))}
          {onSend && (
            <Button loading={busy} disabled={busy || !!sent || stopped} onClick={() => void sendAll()}>
              Send all {messages.length} messages
            </Button>
          )}
          {messages.length === 1 && !sent && !stopped && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                assertAccountContext(owner);
                void addAllDraft();
              }}
            >
              Add properties to editable draft
            </Button>
          )}
          {stopped && (
            <p role="alert" className="text-sm text-muted">
              Sending stopped. Check the last message in Inbox before retrying; it may already have been accepted. Remaining messages were not sent.
            </p>
          )}
        </>
      )}
    </div>
  );
}
