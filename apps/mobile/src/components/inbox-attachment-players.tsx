import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Image } from 'expo-image';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';
import { ChevronLeft, ChevronRight, FileText, Pause, Play, RefreshCw, RotateCcw, RotateCw, Download } from 'lucide-react-native';
import { privateMediaPath } from '@brokeriq/shared';
import { api, API_URL, authStore, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { Sheet, Txt } from '@/ui';

type AttachmentProps = { uri: string; type: string; outgoing: boolean; onOpen: () => void };
type MediaInfo = { contentType: string; bytes: number };
type MediaSource = { uri: string; headers?: Record<string, string> };
type Page = { data: string; contentType: string; page: number; pages: number };
let activePause: (() => void) | null = null;

function claimPlayback(pause: () => void) {
  if (activePause !== pause) activePause?.();
  activePause = pause;
}

/** The API request refreshes expired sessions before native players receive the current header. */
export async function prepareInboxPlayback(uri: string, compatible = false): Promise<MediaSource> {
  const owner = captureAccountContext();
  const path = privateMediaPath(uri, API_URL);
  if (path && /^\/media\/f\/(scan|chat|whatsappattachment)\//.test(path)) {
    await api<MediaInfo>(`${path}${path.includes('?') ? '&' : '?'}render=info`, { ownerContext: owner });
    assertAccountContext(owner);
    const token = authStore.get()?.accessToken;
    if (!token) throw new Error('Sign in again to play this attachment.');
    return { uri: API_URL + path + (compatible ? `${path.includes('?') ? '&' : '?'}render=playback` : ''), headers: { Authorization: `Bearer ${token}` } };
  }
  if (!path && /^https:\/\//i.test(uri)) return { uri };
  throw new Error('This attachment address is not supported.');
}

function usePlaybackCleanup(pause: () => void) {
  useFocusEffect(
    useCallback(
      () => () => {
        pause();
        if (activePause === pause) activePause = null;
      },
      [pause],
    ),
  );
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') pause();
    });
    return () => {
      subscription.remove();
      pause();
      if (activePause === pause) activePause = null;
    };
  }, [pause]);
}

export function inboxPlaybackTime(value: number) {
  const seconds = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function InboxAttachmentPlayer(props: AttachmentProps) {
  if (props.type === 'AUDIO') return <InboxAudio {...props} />;
  if (props.type === 'VIDEO') return <InboxVideo {...props} />;
  return <InboxDocument {...props} />;
}

function InboxAudio({ uri, outgoing, onOpen }: AttachmentProps) {
  const { c } = useTheme();
  const foreground = outgoing ? '#FFFFFF' : c.fg;
  const player = useAudioPlayer(null, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const alive = useRef(true),
    trackWidth = useRef(1),
    generation = useRef(0),
    compatible = useRef(false);
  const pause = useCallback(() => {
    generation.current++;
    try {
      player.pause();
    } catch {}
  }, [player]);
  usePlaybackCleanup(pause);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (status.error) {
      compatible.current = true;
      setError('Audio could not be played. Retry or save the attachment.');
    }
  }, [status.error]);
  async function toggle() {
    if (busy) return;
    if (status.playing) return player.pause();
    const ticket = ++generation.current;
    setBusy(true);
    try {
      if (!loaded || error) {
        const source = await prepareInboxPlayback(uri, compatible.current);
        if (!alive.current || ticket !== generation.current) return;
        player.replace(source);
        setLoaded(true);
      } else if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration)) await player.seekTo(0);
      setError('');
      claimPlayback(pause);
      player.play();
    } catch (reason) {
      if (alive.current) setError(errorMessage(reason));
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function seek(seconds: number) {
    if (!status.isLoaded) return;
    try {
      await player.seekTo(Math.min(status.duration, Math.max(0, seconds)));
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }
  const fraction = status.duration > 0 ? Math.min(1, status.currentTime / status.duration) : 0;
  return (
    <View style={{ width: 230, maxWidth: '100%', gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={error ? 'Retry audio attachment' : status.playing ? 'Pause audio attachment' : 'Play audio attachment'}
          disabled={busy}
          onPress={() => void toggle()}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
        >
          {busy || status.isBuffering ? (
            <ActivityIndicator color={foreground} />
          ) : status.playing ? (
            <Pause size={24} color={foreground} />
          ) : (
            <Play size={24} color={foreground} />
          )}
        </Pressable>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt v="caption" color={foreground}>
            Voice / audio
          </Txt>
          <Pressable
            accessibilityRole="adjustable"
            accessibilityLabel="Audio playback position"
            accessibilityValue={{ min: 0, max: Math.round(status.duration || 0), now: Math.round(status.currentTime || 0) }}
            accessibilityActions={[
              { name: 'increment', label: 'Forward 10 seconds' },
              { name: 'decrement', label: 'Back 10 seconds' },
            ]}
            onAccessibilityAction={(event) => void seek(status.currentTime + (event.nativeEvent.actionName === 'increment' ? 10 : -10))}
            onLayout={(event) => {
              trackWidth.current = event.nativeEvent.layout.width;
            }}
            onPress={(event) => void seek((event.nativeEvent.locationX / Math.max(1, trackWidth.current)) * status.duration)}
            style={{ minHeight: 44, justifyContent: 'center' }}
          >
            <View style={{ height: 4, backgroundColor: outgoing ? '#FFFFFF55' : c.line, borderRadius: 2 }}>
              <View style={{ width: `${fraction * 100}%`, height: 4, borderRadius: 2, backgroundColor: foreground }} />
            </View>
            <Txt v="caption" color={foreground}>
              {inboxPlaybackTime(status.currentTime)} / {inboxPlaybackTime(status.duration)}
            </Txt>
          </Pressable>
        </View>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        {loaded && (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Audio back 10 seconds"
              onPress={() => void seek(status.currentTime - 10)}
              style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <RotateCcw size={18} color={foreground} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Audio forward 10 seconds"
              onPress={() => void seek(status.currentTime + 10)}
              style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <RotateCw size={18} color={foreground} />
            </Pressable>
          </>
        )}
        <SaveAttachment onOpen={onOpen} foreground={foreground} compact />
      </View>
      {!!error && (
        <Txt v="caption" color={foreground}>
          {error}
        </Txt>
      )}
    </View>
  );
}

function InboxVideo({ uri, outgoing, onOpen }: AttachmentProps) {
  const { c } = useTheme();
  const foreground = outgoing ? '#FFFFFF' : c.fg;
  const { width } = useWindowDimensions();
  const player = useVideoPlayer(null);
  const [started, setStarted] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const alive = useRef(true),
    generation = useRef(0),
    compatible = useRef(false);
  const pause = useCallback(() => {
    generation.current++;
    try {
      player.pause();
    } catch {}
  }, [player]);
  usePlaybackCleanup(pause);
  useEffect(() => {
    alive.current = true;
    const status = player.addListener('statusChange', (event) => {
      if (event.status === 'error') {
        compatible.current = true;
        setError('Video could not be played. Retry or save the attachment.');
      }
    });
    const playing = player.addListener('playingChange', (event) => {
      if (event.isPlaying) claimPlayback(pause);
    });
    return () => {
      alive.current = false;
      status.remove();
      playing.remove();
    };
  }, [player, pause]);
  async function start() {
    if (busy) return;
    const ticket = ++generation.current;
    setBusy(true);
    try {
      const source = await prepareInboxPlayback(uri, compatible.current);
      if (!alive.current || ticket !== generation.current) return;
      try {
        await player.replaceAsync({ ...source, useCaching: false });
      } catch (reason) {
        compatible.current = true;
        throw reason;
      }
      if (!alive.current || ticket !== generation.current) return;
      setStarted(true);
      setError('');
      claimPlayback(pause);
      player.play();
    } catch (reason) {
      if (alive.current) setError(errorMessage(reason));
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  return (
    <View style={{ gap: 6 }}>
      {started && !error ? (
        <VideoView
          player={player}
          nativeControls
          contentFit="contain"
          surfaceType="textureView"
          fullscreenOptions={{ enable: true }}
          allowsPictureInPicture={false}
          style={{ width: Math.min(270, width * 0.82 - 52), aspectRatio: 16 / 10, borderRadius: 10 }}
          accessibilityLabel="Video attachment player"
        />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={error ? 'Retry video attachment' : 'Play video attachment'}
          disabled={busy}
          onPress={() => void start()}
          style={{ minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}
        >
          {busy ? <ActivityIndicator color={foreground} /> : <Play size={24} color={foreground} />}
          <Txt v="caption" color={foreground}>
            {error ? 'Retry video' : 'Play video'}
          </Txt>
        </Pressable>
      )}
      {!!error && (
        <Txt v="caption" color={foreground}>
          {error}
        </Txt>
      )}
      <SaveAttachment onOpen={onOpen} foreground={foreground} compact />
    </View>
  );
}

function SaveAttachment({ onOpen, foreground, compact = false }: { onOpen: () => void; foreground: string; compact?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Save or share attachment"
      onPress={onOpen}
      style={{
        minHeight: 44,
        minWidth: 44,
        justifyContent: 'center',
        alignItems: compact ? 'center' : 'flex-start',
        alignSelf: compact ? 'flex-end' : 'stretch',
      }}
    >
      {compact ? (
        <Download size={18} color={foreground} />
      ) : (
        <Txt v="caption" color={foreground}>
          Save / share file
        </Txt>
      )}
    </Pressable>
  );
}

function InboxDocument({ uri, outgoing, onOpen }: AttachmentProps) {
  const { c } = useTheme();
  const foreground = outgoing ? '#FFFFFF' : c.fg;
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Document attachment"
        onPress={() => setOpen(true)}
        style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}
      >
        <FileText size={22} color={foreground} />
        <Txt v="caption" color={foreground}>
          Document attachment
        </Txt>
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title="Document attachment" full>
        {open && <InboxDocumentPreview uri={uri} />}
        <SaveAttachment onOpen={onOpen} foreground={c.fg} />
      </Sheet>
    </>
  );
}

function InboxDocumentPreview({ uri }: { uri: string }) {
  const { c } = useTheme();
  const { height } = useWindowDimensions();
  const [page, setPage] = useState(1),
    [attempt, setAttempt] = useState(0);
  const [info, setInfo] = useState<MediaInfo | null>(null),
    [preview, setPreview] = useState<Page | null>(null),
    [text, setText] = useState<string | null>(null),
    [error, setError] = useState('');
  const path = privateMediaPath(uri, API_URL);
  useEffect(() => {
    let active = true;
    const owner = captureAccountContext();
    setError('');
    setPreview(null);
    setText(null);
    if (!path || !/^\/media\/f\/(scan|chat|whatsappattachment)\//.test(path)) {
      setError('Preview is unavailable for this file. You can save or share the original.');
      return;
    }
    const query = path.includes('?') ? '&' : '?';
    (async () => {
      const data = await api<MediaInfo>(`${path}${query}render=info`, { ownerContext: owner });
      if (!active) return;
      setInfo(data);
      if (data.contentType === 'application/pdf') {
        const rendered = await api<Page>(`${path}${query}render=page&page=${page}`, { ownerContext: owner });
        if (active) setPreview(rendered);
      } else if (data.contentType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
        const rendered = await api<{ text: string }>(`${path}${query}render=text`, { ownerContext: owner });
        if (active) setText(rendered.text);
      } else if (data.contentType.startsWith('text/') && data.bytes <= 1_000_000) {
        const file = await api<{ bytes: Uint8Array; contentType: string }>(path, { responseType: 'file', ownerContext: owner });
        if (active) setText(decodeURIComponent(Array.from(file.bytes, (byte) => `%${byte.toString(16).padStart(2, '0')}`).join('')));
      } else if (active) setError('An in-app preview is unavailable for this format. Save or share the original file.');
    })().catch((reason) => {
      if (active) setError(errorMessage(reason));
    });
    return () => {
      active = false;
    };
  }, [path, page, attempt]);
  if (error)
    return (
      <View style={{ gap: 6 }}>
        <Txt>{error}</Txt>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry document preview"
          onPress={() => setAttempt(attempt + 1)}
          style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}
        >
          <RefreshCw size={18} color={c.fg} />
          <Txt>Retry</Txt>
        </Pressable>
      </View>
    );
  if (text !== null)
    return (
      <View style={{ gap: 8 }}>
        {info?.contentType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' && <Txt v="caption">Document text preview</Txt>}
        <Txt selectable>{text}</Txt>
      </View>
    );
  if (!preview)
    return (
      <View style={{ minHeight: 120, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={c.fg} />
        <Txt v="caption">Loading document…</Txt>
      </View>
    );
  return (
    <View style={{ gap: 8 }}>
      <Image
        source={{ uri: `data:${preview.contentType};base64,${preview.data}` }}
        cachePolicy="none"
        contentFit="contain"
        accessibilityLabel={`PDF page ${preview.page}`}
        style={{ width: '100%', height: height * 0.58 }}
      />
      {preview.pages > 1 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous document page"
            disabled={page <= 1}
            onPress={() => setPage(page - 1)}
            style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', opacity: page <= 1 ? 0.4 : 1 }}
          >
            <ChevronLeft color={c.fg} size={22} />
          </Pressable>
          <Txt v="caption">
            {preview.page} / {preview.pages}
          </Txt>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next document page"
            disabled={page >= preview.pages}
            onPress={() => setPage(page + 1)}
            style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', opacity: page >= preview.pages ? 0.4 : 1 }}
          >
            <ChevronRight color={c.fg} size={22} />
          </Pressable>
        </View>
      )}
      {info && <Txt v="caption">PDF · {Math.ceil(info.bytes / 1024)} KB</Txt>}
    </View>
  );
}
