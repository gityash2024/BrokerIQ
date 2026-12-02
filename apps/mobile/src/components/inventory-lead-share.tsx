import { InlineLoader } from '@/components/request-loader';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { useInfiniteQuery } from '@tanstack/react-query';
import {
  prepareShareDrafts,
  leadInboxDraftTarget,
  propertyGalleryDraft,
  shareablePropertyPhotoUrls,
  shareablePropertyVideoUrls,
  type LeadInboxChannel,
} from '@brokeriq/shared';
import { api, assertAccountContext, captureAccountContext, errorMessage, qs } from '@/lib/api';
import { usePropertyGallery } from '@/lib/property-gallery';
import { useDebounced } from '@/lib/hooks';
import { readInboxDraft, prepareInboxDraft } from '@/lib/inbox-drafts';
import { openLeadInbox } from '@/lib/inbox-composer';
import { toast } from '@/lib/toast';
import { SharePhotoFilesButton } from './share-photo-files-button';
import { Button, Chip, ErrorView, Input, PressableScale, Txt } from '@/ui';

type Lead = { id: string; name: string; phone: string; email?: string | null };
type Page = { items: Lead[]; totalPages: number; total: number };

/** Opens an editable encrypted Inbox draft; choosing a channel never sends it. */
export function InventoryLeadShare({
  inventoryId,
  message,
  photoUrls,
  videoUrls,
}: {
  inventoryId: string;
  message: string;
  photoUrls?: string[];
  videoUrls?: string[];
}) {
  const owner = useRef(captureAccountContext()).current;
  const [includePhotos, setIncludePhotos] = useState(true);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Lead[]>([]);
  const [prepared, setPrepared] = useState<{ prepared: string[]; conflicts: string[] } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [channel, setChannel] = useState<LeadInboxChannel>('WHATSAPP');
  const term = useDebounced(search);
  const hasMedia = !!(shareablePropertyPhotoUrls(photoUrls).length || shareablePropertyVideoUrls(videoUrls).length);
  const gallery = usePropertyGallery(inventoryId, hasMedia, true);
  const draft = includePhotos && gallery.data ? propertyGalleryDraft(message, gallery.data.url, !!shareablePropertyVideoUrls(videoUrls).length) : message;
  const leads = useInfiniteQuery({
    queryKey: ['inventory-share-lead', owner.scope, term],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => api<Page>(`/leads${qs({ q: term, page: pageParam, pageSize: 20 })}`, { ownerContext: owner }),
    getNextPageParam: (last, pages) => (pages.length < last.totalPages ? pages.length + 1 : undefined),
    enabled: !!owner.userId,
  });
  const open = async () => {
    try {
      assertAccountContext(owner);
      if (!selected.length) throw new Error('Choose CRM leads first.');
      if (selected.length === 1) return await openLeadInbox(selected[0].id, draft, channel);
      setPreparing(true);
      setPrepared(
        await prepareShareDrafts(
          selected.map((lead) => lead.id),
          draft,
          (leadId) => readInboxDraft(leadInboxDraftTarget(leadId, channel), owner),
          (leadId, text) => prepareInboxDraft(leadInboxDraftTarget(leadId, channel), text, owner),
        ),
      );
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPreparing(false);
    }
  };
  return (
    <View style={{ gap: 12 }}>
      {!!shareablePropertyPhotoUrls(photoUrls).length && <SharePhotoFilesButton urls={photoUrls ?? []} caption={message} />}
      <Txt color="muted">Choose a CRM lead and review the property message in Inbox before sending.</Txt>
      <Txt v="caption">{selected.length} leads selected</Txt>
      <Input placeholder="Lead name / phone" value={search} onChangeText={setSearch} />
      {leads.isError ? (
        <ErrorView error={leads.error} onRetry={() => leads.refetch()} />
      ) : (
        <ScrollView nestedScrollEnabled style={{ maxHeight: 220 }}>
          {leads.data?.pages
            .flatMap((page) => page.items)
            .map((lead) => {
              const checked = selected.some((entry) => entry.id === lead.id);
              return (
                <PressableScale
                  key={lead.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  onPress={() => {
                    if (preparing) return;
                    setPrepared(null);
                    setSelected(checked ? selected.filter((entry) => entry.id !== lead.id) : [...selected, lead]);
                  }}
                  style={{ padding: 12 }}
                >
                  <Txt v="bodyStrong">
                    {checked ? '☑ ' : '☐ '}
                    {lead.name || 'Lead'}
                  </Txt>
                  <Txt v="caption" color="muted">
                    {lead.phone}
                  </Txt>
                </PressableScale>
              );
            })}
          {leads.isPending && <InlineLoader />}
          {leads.hasNextPage && <Button title="Load more leads" variant="secondary" loading={leads.isFetchingNextPage} onPress={() => leads.fetchNextPage()} />}
        </ScrollView>
      )}
      {prepared && (
        <>
          <Txt v="caption">
            {prepared.prepared.length} drafts prepared · {prepared.conflicts.length} existing drafts preserved. Review each Inbox before sending.
          </Txt>
          {selected.map((lead) => (
            <Button
              key={lead.id}
              title={`Open ${lead.name || lead.phone}${prepared.conflicts.includes(lead.id) ? ' · existing draft' : ''}`}
              variant="secondary"
              onPress={() => void openLeadInbox(lead.id, undefined, channel)}
            />
          ))}
        </>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(['WHATSAPP', 'SMS', 'EMAIL'] as const).map((value) => (
          <Chip
            key={value}
            label={value === 'EMAIL' ? 'Email' : value}
            active={channel === value}
            onPress={() => {
              setPrepared(null);
              setChannel(value);
            }}
          />
        ))}
      </View>
      {hasMedia && (
        <Chip
          label="Include photo and video gallery link"
          active={includePhotos}
          onPress={() => {
            setPrepared(null);
            setIncludePhotos(!includePhotos);
          }}
        />
      )}
      {gallery.error && <ErrorView error={gallery.error} onRetry={() => gallery.refetch()} />}
      <Txt v="caption" color="muted">
        {draft}
      </Txt>
      <Button
        title={selected.length > 1 ? `Prepare ${selected.length} editable drafts` : `Open ${channel === 'EMAIL' ? 'Email' : channel} Inbox`}
        disabled={!selected.length || (channel === 'EMAIL' && selected.some((lead) => !lead.email)) || (includePhotos && hasMedia && !gallery.data)}
        onPress={open}
      />
      {!!selected.length && channel === 'EMAIL' && selected.some((lead) => !lead.email) && (
        <Txt color="muted">Add the client's email to their lead before opening Email Inbox.</Txt>
      )}
    </View>
  );
}
