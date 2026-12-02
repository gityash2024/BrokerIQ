'use client';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import {
  hasDelegatedAccess,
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

export function InboxPropertyShare({
  onDraft,
  onSend,
  draftPrefix = '',
  messageLimit = 4096,
}: {
  draftPrefix?: string;
  messageLimit?: number;
  onDraft: (draft: string) => void;
  onSend?: (text: string) => Promise<boolean>;
}) {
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
  const draftFits = (message: string) => draftPrefix.length + (draftPrefix ? 2 : 0) + message.length <= messageLimit;
  const addDraft = (message: string) => {
    assertAccountContext(owner);
    if (!draftFits(message)) return toast.error('Your existing draft is preserved. Send these property messages separately.');
    onDraft(draftPrefix ? draftPrefix + '\n\n' + message : message);
  };
  const reset = () => {
    setMessages([]);
    setSent(0);
    setStopped(false);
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
      const descriptions: string[] = [];
      for (const item of items) {
        assertAccountContext(owner);
        if (!['OWN', 'APPROVED'].includes(item.detailAccess ?? 'OWN')) throw new Error('Request property detail access before sharing.');
        let text = clientPropertyShare(item);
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
      setMessages(propertyShareMessages(descriptions, messageLimit));
      setSent(0);
      setStopped(false);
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
      const result = await sendPropertyBatch(
        messages,
        async (text) => {
          assertAccountContext(owner);
          if (!mounted.current) return false;
          return onSend(text);
        },
        setSent,
      );
      setStopped(!result.complete);
      if (result.complete) toast.success('All property messages accepted for sending. Delivery status is shown in Inbox.');
    } catch (error) {
      setStopped(true);
      toast.error(errorMessage(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (!canBrowse) return <p className="text-sm text-muted">Ask your Broker Admin for Inventory view access to choose properties.</p>;
  return (
    <div className="space-y-3">
      {!messages.length && <VisitPropertyPicker value={null} onChange={() => undefined} purpose="photos" multiple={{ values: items, onChange: change }} />}
      {!messages.length && !!items.length && (
        <>
          <div className="max-h-52 space-y-3 overflow-y-auto">
            {items.map((item) => (
              <p key={item.id} className="whitespace-pre-line rounded-xl bg-surface-2 p-3 text-sm">
                {clientPropertyShare(item)}
              </p>
            ))}
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">What would you like to share?</legend>
            {(
              [
                ['BOTH', 'All photos + videos'],
                ['PHOTOS', 'All photos only'],
                ['VIDEOS', 'All videos only'],
                ['DETAILS', 'Details only'],
              ] as const
            ).map(([mode, label]) => (
              <label key={mode} className="flex items-center gap-2 text-sm">
                <input type="radio" name="property-share-media" checked={mediaMode === mode} disabled={busy} onChange={() => setMediaMode(mode)} />
                {label}
              </label>
            ))}
          </fieldset>
          <Button loading={busy} disabled={busy || !items.length} onClick={() => void prepare()}>
            Preview {items.length} {items.length === 1 ? 'property' : 'properties'}
          </Button>
        </>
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
                    addDraft(message);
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
                addDraft(messages[0]);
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
