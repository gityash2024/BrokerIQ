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
  type LedgerItem,
} from '@brokeriq/shared';
import { VisitPropertyPicker } from './visit-property-picker';
import { api, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { Button, Chip, Txt } from '@/ui';
import { View } from 'react-native';
import { toast } from '@/lib/toast';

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
  if (!canBrowse) return <Txt color="muted">Ask your Broker Admin for Inventory view access to choose properties.</Txt>;
  return (
    <View style={{ gap: 12 }}>
      {!messages.length && <VisitPropertyPicker open value={null} onChange={() => undefined} purpose="photos" multiple={{ values: items, onChange: change }} />}
      {!messages.length && (
        <>
          <Txt v="bodyStrong">What would you like to share?</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(
              [
                ['BOTH', 'All photos + videos'],
                ['PHOTOS', 'All photos only'],
                ['VIDEOS', 'All videos only'],
                ['DETAILS', 'Details only'],
              ] as const
            ).map(([mode, label]) => (
              <Chip
                key={mode}
                label={label}
                active={mediaMode === mode}
                onPress={() => {
                  if (!lock.current) setMediaMode(mode);
                }}
              />
            ))}
          </View>
          <Button title={`Preview ${items.length} properties`} loading={busy} disabled={!items.length} onPress={() => void prepare()} />
        </>
      )}
      {!!messages.length && (
        <>
          <Txt v="bodyStrong">
            {items.length} properties · {messages.length} messages · {sent} accepted
          </Txt>
          {messages.map((message, index) => (
            <View key={index} style={{ gap: 8 }}>
              <Txt v="caption">
                Message {index + 1}
                {index < sent ? ' · accepted' : ''}
              </Txt>
              <Txt>{message}</Txt>
              {!onSend && (
                <Button
                  title={`Add message ${index + 1} to draft`}
                  variant="secondary"
                  onPress={() => {
                    assertAccountContext(owner);
                    addDraft(message);
                  }}
                />
              )}
            </View>
          ))}
          {onSend && (
            <Button title={`Send all ${messages.length} messages`} loading={busy} disabled={busy || !!sent || stopped} onPress={() => void sendAll()} />
          )}
          {messages.length === 1 && !sent && !stopped && (
            <Button
              title="Add properties to editable draft"
              variant="secondary"
              disabled={busy}
              onPress={() => {
                assertAccountContext(owner);
                addDraft(messages[0]);
              }}
            />
          )}
          {stopped && (
            <Txt color="muted">
              Sending stopped. Check the last message in Inbox before retrying; it may already have been accepted. Remaining messages were not sent.
            </Txt>
          )}
          {!sent && !stopped && <Button title="Change selection" variant="ghost" disabled={busy} onPress={reset} />}
        </>
      )}
    </View>
  );
}
