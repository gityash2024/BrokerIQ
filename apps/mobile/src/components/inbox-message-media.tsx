import { useEffect, useState } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { FileText, Music2, Play, RefreshCw } from 'lucide-react-native';
import { privateMediaPath } from '@brokeriq/shared';
import { API_URL, authStore } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { Sheet, Txt } from '@/ui';
import { InboxAttachmentPlayer } from './inbox-attachment-players';

/** Only our authenticated API receives the session header. Public/provider URLs never do. */
export function inboxMediaSource(uri: string, token?: string) {
  const path = privateMediaPath(uri, API_URL);
  if (path) return token ? { uri: API_URL + path, headers: { Authorization: `Bearer ${token}` } } : null;
  return /^https:\/\//i.test(uri) ? { uri } : null;
}

export function inboxMessageBody(body: string | null | undefined, type: string, hasMedia: boolean) {
  if (hasMedia && (!body || body.trim().toLowerCase() === `[${type.toLowerCase()}]`)) return null;
  return body ?? `[${type.toLowerCase()}]`;
}

export function InboxMessageMedia({ uri, type, outgoing, onOpen }: { uri: string; type: string; outgoing: boolean; onOpen: () => void }) {
  const { c } = useTheme();
  const { user } = useAuth();
  const { width, height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [ratio, setRatio] = useState(4 / 3);
  const scope = `${user?.id}:${user?.role}:${user?.organization?.id}`;
  const source = inboxMediaSource(uri, authStore.get()?.accessToken);
  const image = type.toUpperCase() === 'IMAGE' || type.toUpperCase() === 'STICKER';
  const foreground = outgoing ? '#FFFFFF' : c.fg;
  useEffect(() => {
    setOpen(false);
    setFailed(false);
    setRatio(4 / 3);
  }, [uri, scope]);
  if (!image) return <InboxAttachmentPlayer key={`${scope}:${uri}:${type}`} uri={uri} type={type.toUpperCase()} outgoing={outgoing} onOpen={onOpen} />;
  if (image && source && !failed)
    return (
      <>
        <Pressable accessibilityRole="button" accessibilityLabel="View image attachment" onPress={() => setOpen(true)}>
          <Image
            key={`${scope}:${uri}:${attempt}`}
            source={source}
            cachePolicy="none"
            contentFit="cover"
            onError={() => setFailed(true)}
            onLoad={(event) => {
              if (event.source.width && event.source.height) setRatio(Math.max(0.6, Math.min(1.8, event.source.width / event.source.height)));
            }}
            style={{ width: Math.min(270, width * 0.82 - 52), aspectRatio: ratio, borderRadius: 10 }}
          />
        </Pressable>
        <Sheet open={open} onClose={() => setOpen(false)} title="Image attachment">
          <Image source={source} cachePolicy="none" contentFit="contain" style={{ width: '100%', height: height * 0.65 }} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open image in another app"
            onPress={onOpen}
            style={{ minHeight: 48, justifyContent: 'center' }}
          >
            <Txt color="brand">Open image</Txt>
          </Pressable>
        </Sheet>
      </>
    );
  const Icon = image ? RefreshCw : type.toUpperCase() === 'AUDIO' ? Music2 : type.toUpperCase() === 'VIDEO' ? Play : FileText;
  const label = image
    ? 'Retry image preview'
    : type.toUpperCase() === 'AUDIO'
      ? 'Audio attachment'
      : type.toUpperCase() === 'VIDEO'
        ? 'Video attachment'
        : 'Document attachment';
  return (
    <View style={{ gap: 4 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={
          image && source
            ? () => {
                setFailed(false);
                setAttempt(attempt + 1);
              }
            : onOpen
        }
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingVertical: 8 }}
      >
        <Icon size={22} color={foreground} />
        <Txt v="caption" color={foreground}>
          {label}
        </Txt>
      </Pressable>
      {image && (
        <Pressable accessibilityRole="button" accessibilityLabel="Open image attachment" onPress={onOpen} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Txt v="caption" color={foreground}>
            Open image
          </Txt>
        </Pressable>
      )}
    </View>
  );
}
