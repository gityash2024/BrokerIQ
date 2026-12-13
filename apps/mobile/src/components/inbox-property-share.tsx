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
  type LedgerItem,
} from '@brokeriq/shared';
import { VisitPropertyPicker } from './visit-property-picker';
import { api, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { Button, Chip, Sheet, Txt } from '@/ui';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { ChevronDown, Link2 } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { View } from 'react-native';
import { toast } from '@/lib/toast';

type ShareProps = {
  conversationId?: string;
  onClientLink?: (ids: string[]) => void;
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

function ScopedInboxPropertyShare({ onDraft, onSend, onClientLink, draftPrefix = '', messageLimit = 4096, conversationId }: ShareProps) {
  const { user } = useAuth();
  const { c } = useTheme();
  const [formatOpen, setFormatOpen] = useState(false);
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
  if (!canBrowse) return <Txt color="muted">Ask your Broker Admin for Inventory view access to choose properties.</Txt>;
  return (
    <View style={{ flex: 1, minHeight: 0, gap: 8 }}>
      {!messages.length && (
        <VisitPropertyPicker
          conversationId={conversationId}
          fill
          open
          value={null}
          onChange={() => undefined}
          purpose="photos"
          multiple={{ values: items, onChange: change }}
        />
      )}
      {!messages.length && (
        <View style={{ flexDirection: 'row', gap: 8, paddingTop: 8, borderTopWidth: 1, borderColor: c.line }}>
          <Button
            title={{ BOTH: 'Photos + videos', PHOTOS: 'Photos only', VIDEOS: 'Videos only', DETAILS: 'Details only' }[mediaMode]}
            accessibilityLabel="Choose sharing format"
            accessibilityState={{ expanded: formatOpen }}
            variant="secondary"
            icon={<ChevronDown size={16} color={c.primary} />}
            style={{ flex: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 8 }}
            onPress={() => setFormatOpen(true)}
          />
          {onClientLink && (
            <Button
              title=""
              accessibilityLabel="Create client property link"
              icon={<Link2 size={18} color={c.brand} />}
              variant="secondary"
              disabled={busy || !items.length || items.length > 20}
              style={{ minWidth: 44, minHeight: 44, paddingHorizontal: 10 }}
              onPress={() => onClientLink(items.map((item) => item.id))}
            />
          )}
          <Button
            title={`Preview (${items.length})`}
            accessibilityLabel={`Preview ${items.length} ${items.length === 1 ? 'property' : 'properties'}`}
            loading={busy}
            disabled={!items.length}
            style={{ flex: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 8 }}
            onPress={() => void prepare()}
          />
          <Sheet open={formatOpen} onClose={() => setFormatOpen(false)} title="What would you like to share?">
            <View style={{ gap: 8 }}>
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
                    if (!lock.current) {
                      setMediaMode(mode);
                      setFormatOpen(false);
                    }
                  }}
                />
              ))}
            </View>
          </Sheet>
        </View>
      )}
      {!!messages.length && conversationId && (historyState.repeated > 0 || historyState.unavailable) && (
        <View style={{ padding: 10, gap: 6, borderWidth: 1, borderColor: c.line, borderRadius: 12 }}>
          <Txt v="caption">
            {historyState.unavailable
              ? 'Sharing history is unavailable. Check this client’s conversation before continuing.'
              : `${historyState.repeated} selected properties already have a successful sharing record for this client.`}
          </Txt>
          <Chip
            label="I reviewed the history; share again if needed"
            active={historyState.acknowledged}
            onPress={() => {
              historyReview.acknowledge(!historyState.acknowledged);
              setHistoryState(historyReview.snapshot());
            }}
          />
        </View>
      )}
      {!!messages.length && historyState.historyLimited && (
        <Txt v="caption" color="muted">
          History covers the latest 1,000 successful sharing records for this client. Check older messages if needed.
        </Txt>
      )}
      {!!messages.length && (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 12 }}>
          <Txt v="bodyStrong">
            {items.length} properties · {messages.length} messages · {sent} accepted
          </Txt>
          {(stale ? messages.slice(0, sent) : messages).map((message, index) => (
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
                  disabled={busy || stopped}
                  onPress={() => void addDraft(message, index)}
                />
              )}
            </View>
          ))}
          {onSend && (
            <Button title={`Send all ${messages.length} messages`} loading={busy} disabled={busy || !!sent || stopped} onPress={() => void sendAll()} />
          )}
          {messages.length === 1 && !sent && !stopped && (
            <Button title="Add properties to editable draft" variant="secondary" disabled={busy} onPress={() => void addDraft(messages[0], 0)} />
          )}
          {stale && <Txt color="muted">Property details or access changed. Review the refreshed preview before sharing.</Txt>}
          {stopped && (
            <Txt color="muted">
              Sending stopped. Check the last message in Inbox before retrying; it may already have been accepted. Remaining messages were not sent.
            </Txt>
          )}
          {!sent && !stopped && <Button title="Change selection" variant="ghost" disabled={busy} onPress={reset} />}
        </ScrollView>
      )}
    </View>
  );
}
