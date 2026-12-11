import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useFocusEffect } from 'expo-router';
import { Check, Square, Images } from 'lucide-react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { hasDelegatedAccess, privateMediaPath, type LedgerItem } from '@brokeriq/shared';
import { api, ApiError, API_URL, authStore, assertAccountContext, captureAccountContext } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { useT } from '@/lib/i18n';
import { Button, ErrorView, Sheet, Txt } from '@/ui';
import { PropertyQuickAction } from './property-quick-action';

type Media = { url: string; kind: 'PHOTO' | 'VIDEO'; approved: boolean; previewUrl: string | null; reviewToken: string | null; previewError?: string };
type Options = { revision: number; privacyRevision: number; media: Media[] };
const mediaKey = (media: Media) => `${media.kind}:${media.url}`;
function previewPath(media: Media, inventoryId: string) {
  if (!media.previewUrl || !media.reviewToken) return null;
  const path = privateMediaPath(media.previewUrl, API_URL);
  return path === `/inventory/${encodeURIComponent(inventoryId)}/half-media/preview/${encodeURIComponent(media.reviewToken)}` ? path : null;
}
const reviewLabel =
  'I reviewed every selected photo and the entire video, including all frames and audio, for owner phone/WhatsApp, house/unit number, exact address, names and other identifying information. None reveals these details.';

export function InventoryHalfMedia({ item, compact = false }: { item: LedgerItem; compact?: boolean }) {
  const { user } = useAuth();
  if (!user || !['BROKER_ADMIN', 'SUPER_ADMIN'].includes(user.role) || !hasDelegatedAccess(user, 'inventory', 'view', 'approve_details')) return null;
  return (
    <HalfMediaReview
      key={`${user.id}:${user.role}:${user.organization?.id ?? ''}:${JSON.stringify(user.rolePermissions ?? [])}:${item.id}`}
      item={item}
      compact={compact}
      userId={user.id}
      workspaceId={user.organization?.id}
    />
  );
}

function HalfMediaReview({ item, userId, workspaceId, compact = false }: { item: LedgerItem; userId: string; workspaceId?: string; compact?: boolean }) {
  const { c } = useTheme();
  const client = useQueryClient();
  const t = useT();
  const owner = useMemo(() => captureAccountContext(), []);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [previewed, setPreviewed] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [stale, setStale] = useState(false);
  const [saved, setSaved] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const query = useQuery({
    queryKey: ['inventory-half-media', item.id, userId, workspaceId ?? 'platform', item.revision],
    queryFn: () => api<Options>(`/inventory/${item.id}/half-media`, { ownerContext: owner }),
    enabled: open,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const clear = () => {
    setSelected([]);
    setPreviewed([]);
    setConfirmed(false);
    setRevoking(false);
  };
  useEffect(() => {
    clear();
  }, [query.dataUpdatedAt, query.data?.revision, query.data?.privacyRevision]);
  const refresh = async () => {
    clear();
    mutation.reset();
    await query.refetch();
  };
  const mutation = useMutation({
    mutationFn: async () => {
      assertAccountContext(owner);
      if (!query.data || query.isFetching || query.error || !confirmed || (!revoking && !selected.length))
        throw new Error('Review the current media before saving.');
      const media = revoking
        ? []
        : query.data.media
            .filter((row) => selected.includes(mediaKey(row)) && previewed.includes(mediaKey(row)) && previewPath(row, item.id))
            .map(({ url, kind, reviewToken }) => ({ url, kind, reviewToken }));
      if (!revoking && media.length !== selected.length) throw new Error('Preview every selected item before saving.');
      return api<{ approvedCount: number }>(`/inventory/${item.id}/half-media`, {
        method: 'POST',
        ownerContext: owner,
        body: { expectedRevision: query.data.revision, privacyReviewed: true, media },
      });
    },
    onSuccess: async (result) => {
      assertAccountContext(owner);
      clear();
      setOpen(false);
      setSaved(true);
      setSavedCount(result.approvedCount);
      await Promise.all(
        ['inventory-half-media', 'ledger-item', 'ledger', 'inventory-folder-items', 'visit-inventory-picker'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
    onError: async (error) => {
      if (error instanceof ApiError && error.status === 409) {
        clear();
        setStale(true);
        await query.refetch();
      }
    },
  });
  const approved = query.data?.media.filter((row) => row.approved).length ?? 0;
  const ready = !!query.data && !query.isFetching && !query.error && confirmed && (revoking ? approved > 0 : selected.length > 0);
  function begin() {
    assertAccountContext(owner);
    clear();
    mutation.reset();
    setStale(false);
    setSaved(false);
    setOpen(true);
    void query.refetch();
  }
  return (
    <View style={compact ? { flexBasis: '30%', flexGrow: 1, minWidth: 92, maxWidth: 180 } : { gap: 8 }}>
      {compact ? (
        <PropertyQuickAction
          label="Review media"
          accessibilityLabel="Review Half-access media"
          icon={<Images size={18} color={c.brand} />}
          onPress={begin}
          style={{ flexBasis: 'auto', flexGrow: 0, alignSelf: 'flex-start', width: '100%' }}
        />
      ) : (
        <Button title="Review Half-access media" variant="secondary" size="lg" onPress={begin} />
      )}
      {(!compact || saved || !!query.error) && (
        <Txt v="caption" color="muted" accessibilityLiveRegion="polite">
          {saved
            ? `Half-access media updated. ${savedCount} photos/videos currently approved for Half access.`
            : query.isLoading
              ? 'Loading approved media…'
              : query.error
                ? 'Approved media count unavailable.'
                : query.data
                  ? `${approved} photos/videos currently approved for Half access.`
                  : 'Open review to check approved media.'}
        </Txt>
      )}
      <Sheet
        open={open}
        onClose={() => {
          if (!mutation.isPending) {
            setOpen(false);
            clear();
          }
        }}
        title="Review Half-access media"
        footer={
          <View style={{ gap: 8 }}>
            <Button
              title={revoking ? 'Confirm revoke all media' : `Approve ${selected.length} selected`}
              size="lg"
              variant={revoking ? 'danger' : 'primary'}
              loading={mutation.isPending}
              disabled={!ready}
              onPress={() => mutation.mutate()}
            />
            <Button
              title="Cancel"
              variant="secondary"
              size="lg"
              disabled={mutation.isPending}
              onPress={() => {
                setOpen(false);
                clear();
              }}
            />
          </View>
        }
      >
        {compact && query.data && (
          <Txt v="caption" color="muted" accessibilityLiveRegion="polite">
            {approved} photos/videos currently approved for Half access.
          </Txt>
        )}
        <Txt v="caption" color="muted">
          Half-access agents see only the photos and videos you explicitly approve.
        </Txt>
        <Txt v="caption" color="muted">
          Preview each item before selecting it. Your chosen set replaces all current approvals; unselected items will be hidden from Half-access agents.
          Originals are kept and file metadata is removed from shared copies.
        </Txt>
        <Txt v="caption" color="muted">
          Changes to media, sources, contact details or identifying property information require a new review. A price-only edit keeps the approval.
        </Txt>
        <Txt v="caption" color="muted">
          Approval uses the exact privacy-preview copy you inspect. Previews expire after 10 minutes; refresh and review again if a preview expires or changes.
        </Txt>
        {stale && (
          <Txt accessibilityRole="alert">
            The property changed. Previous selections were cleared. Load current media, then preview, choose and confirm again before saving.
          </Txt>
        )}
        {query.error && <ErrorView error={query.error} onRetry={() => void refresh()} />}
        {mutation.error && !(mutation.error instanceof ApiError && mutation.error.status === 409) && (
          <ErrorView
            error={mutation.error}
            onRetry={() => {
              mutation.reset();
              setConfirmed(false);
            }}
          />
        )}
        {query.isFetching && <Txt color="muted">Loading current media…</Txt>}
        {open && !query.isFetching && !query.error && query.data && (
          <>
            <Txt v="bodyStrong">
              {approved} currently approved · {selected.length} chosen
            </Txt>
            {query.data.media.length === 0 && <Txt color="muted">This property has no photos or videos to review. Add actual property media first.</Txt>}
            {!revoking &&
              query.data.media.map((media, index) => {
                const key = mediaKey(media);
                return (
                  <View key={`${query.dataUpdatedAt}:${key}`} style={{ gap: 8, paddingVertical: 8 }}>
                    <MediaPreview
                      media={media}
                      inventoryId={item.id}
                      index={index}
                      onRefresh={() => void refresh()}
                      onUnavailable={() => {
                        setPreviewed((current) => current.filter((value) => value !== key));
                        setSelected((current) => current.filter((value) => value !== key));
                        setConfirmed(false);
                      }}
                      onReady={() => setPreviewed((current) => (current.includes(key) ? current : [...current, key]))}
                    />
                    <ReviewCheck
                      label={`${t(media.kind === 'PHOTO' ? `Select photo ${index + 1}` : `Select video ${index + 1}`)}${media.approved ? ' · ' + t('currently approved') : ''}${!previewed.includes(key) ? ' · ' + t('preview first') : ''}`}
                      checked={selected.includes(key)}
                      disabled={mutation.isPending || !previewPath(media, item.id) || !previewed.includes(key)}
                      onPress={() => {
                        setSelected((current) => (current.includes(key) ? current.filter((value) => value !== key) : [...current, key]));
                        setConfirmed(false);
                      }}
                    />
                  </View>
                );
              })}
            {approved > 0 && (
              <Button
                title={revoking ? 'Back to media selection' : 'Revoke all Half-access media'}
                size="lg"
                variant="secondary"
                disabled={mutation.isPending}
                onPress={() => {
                  setRevoking(!revoking);
                  setSelected([]);
                  setConfirmed(false);
                }}
              />
            )}
            {(selected.length > 0 || revoking) && (
              <ReviewCheck
                label={revoking ? 'I confirm that all photos/videos will be hidden from Half-access agents. Original files will be kept.' : reviewLabel}
                checked={confirmed}
                disabled={mutation.isPending}
                onPress={() => setConfirmed(!confirmed)}
              />
            )}
          </>
        )}
      </Sheet>
    </View>
  );
}

function ReviewCheck({ label, checked, disabled, onPress }: { label: string; checked: boolean; disabled?: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const Icon = checked ? Check : Square;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={t(label)}
      accessibilityState={{ checked, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: 48, flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 12, opacity: disabled ? 0.55 : 1 }}
    >
      <Icon size={22} color={checked ? c.primary : c.muted} style={{ marginTop: 2, flexShrink: 0 }} />
      <Txt v="caption" style={{ flex: 1, flexShrink: 1 }}>
        {label}
      </Txt>
    </Pressable>
  );
}

function MediaPreview({
  media,
  inventoryId,
  index,
  onReady,
  onUnavailable,
  onRefresh,
}: {
  media: Media;
  inventoryId: string;
  index: number;
  onReady: () => void;
  onUnavailable: () => void;
  onRefresh: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const path = previewPath(media, inventoryId);
  const source = useMemo(() => {
    return path ? { uri: API_URL + path, headers: { Authorization: `Bearer ${authStore.get()?.accessToken ?? ''}` } } : null;
  }, [path]);
  if (!source)
    return (
      <View style={{ gap: 8 }}>
        <Txt color="muted">{media.previewError || 'Privacy preview is unavailable. Refresh media before reviewing this item.'}</Txt>
        <Button title="Refresh media" variant="secondary" size="lg" onPress={onRefresh} />
      </View>
    );
  return (
    <View style={{ gap: 8 }}>
      <Button
        title={`${open ? 'Close preview' : 'Preview'} ${media.kind === 'PHOTO' ? 'photo' : 'video'} ${index + 1}`}
        size="lg"
        variant="secondary"
        onPress={() => {
          setOpen(!open);
          setFailed(false);
        }}
      />
      {open &&
        (failed ? (
          <>
            <Txt color="muted">Privacy preview could not be displayed. Refresh media and review again.</Txt>
            <Button title="Refresh media" variant="secondary" size="lg" onPress={onRefresh} />
          </>
        ) : media.kind === 'PHOTO' ? (
          <Image
            source={source}
            contentFit="contain"
            cachePolicy="none"
            style={{ width: '100%', height: 360 }}
            accessibilityLabel={t(`Property photo ${index + 1} for privacy review`)}
            onLoad={onReady}
            onError={() => {
              setFailed(true);
              onUnavailable();
            }}
          />
        ) : (
          <VideoPreview
            source={source}
            onReady={onReady}
            onError={() => {
              setFailed(true);
              onUnavailable();
            }}
          />
        ))}
    </View>
  );
}

function VideoPreview({ source, onReady, onError }: { source: { uri: string; headers?: Record<string, string> }; onReady: () => void; onError: () => void }) {
  const t = useT();
  const player = useVideoPlayer(source);
  const callbacks = useRef({ onReady, onError });
  callbacks.current = { onReady, onError };
  const pause = useCallback(() => {
    try {
      player.pause();
    } catch {
      /* Disposed by native screen teardown. */
    }
  }, [player]);
  useFocusEffect(useCallback(() => pause, [pause]));
  useEffect(() => {
    const listener = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay') callbacks.current.onReady();
      if (status === 'error') callbacks.current.onError();
    });
    if (player.status === 'readyToPlay') callbacks.current.onReady();
    const appState = AppState.addEventListener('change', (state) => {
      if (state !== 'active') pause();
    });
    return () => {
      listener.remove();
      appState.remove();
      pause();
    };
  }, [player, pause]);
  return (
    <VideoView
      player={player}
      nativeControls
      contentFit="contain"
      allowsPictureInPicture={false}
      fullscreenOptions={{ enable: true }}
      accessibilityLabel={t('Property video for privacy review')}
      style={{ width: '100%', height: 280 }}
    />
  );
}
