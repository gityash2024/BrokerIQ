import { NativeWaThread } from '../wa/[id]';
import { NativeChatThread } from '../chat/[id]';
import { conversationMessageTime } from '@brokeriq/shared';
import { JumpFlatList } from '@/components/list-jump';
import { InlineLoader, LoadingArtwork } from '@/components/request-loader';
import { useEffect, useMemo, useState } from 'react';
import { View, TouchableOpacity, TextInput, useWindowDimensions } from 'react-native';
import { router, useIsFocused } from 'expo-router';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { NativeInboxFolderBar } from '@/components/inbox-folders';
import { useNativeInboxFolders } from '@/lib/inbox-folders';
import { api, qs } from '@/lib/api';
import { useDebounced } from '@/lib/hooks';
import { hasDelegatedAccess, type InboxPage } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { useRealtime } from '@/lib/realtime';
import { MessagesSquare, MessageCircle, Globe, Mail, Smartphone, Search, CheckCheck, Check, User, Clock, Sparkles, Send } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { BrokerScreen, NativeCard } from '@/launch/screen';
import { Txt, Button, ErrorView, IconBtn, Segmented } from '@/ui';

type Channel = 'WHATSAPP' | 'CHAT' | 'SMS' | 'EMAIL';

export default function Inbox() {
  const { user } = useAuth();
  const isFocused = useIsFocused();
  const { width } = useWindowDimensions();
  const expanded = width >= 900;
  const [selectedThread, setSelectedThread] = useState<{ id: string; channel: string } | null>(null);
  const { c, isDark } = useTheme();
  const qc = useQueryClient();
  const [channel, setChannel] = useState<Channel>('WHATSAPP');
  const [search, setSearch] = useState('');
  const term = useDebounced(search);

  // Fetch status of WhatsApp connection
  const status = useQuery({
    queryKey: ['wa-status'],
    queryFn: () => api<any>('/whatsapp/status'),
    staleTime: 60_000,
  });

  // Fetch conversations filtered by channel
  const folders = useNativeInboxFolders({ channel });
  const convs = useInfiniteQuery({
    queryKey: ['conversations', 'pages', channel, term, folders.activeFolder, user?.id],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<InboxPage<any>>(
        `/whatsapp/conversations${qs({ channel, folder: folders.activeFolder || undefined, q: term, paginated: 'true', page: pageParam, pageSize: 25 })}`,
      ),
    getNextPageParam: (last, pages) => (pages.length < last.totalPages ? pages.length + 1 : undefined),
    refetchInterval: isFocused ? 15_000 : false,
  });

  // Real-time wakeup
  useRealtime('wa:message', () => {
    qc.invalidateQueries({ queryKey: ['conversations'] });
  });
  useRealtime('chat:message', () => {
    qc.invalidateQueries({ queryKey: ['conversations'] });
  });

  useRealtime('wa:read', () => {
    qc.invalidateQueries({ queryKey: ['conversations'] });
  });
  useRealtime('chat:read', () => {
    qc.invalidateQueries({ queryKey: ['conversations'] });
  });
  useRealtime('wa:conversation_deleted', () => {
    qc.invalidateQueries({ queryKey: ['conversations'] });
  });
  const list = useMemo(() => {
    const seen = new Set<string>();
    return (convs.data?.pages.flatMap((page) => page.items) ?? []).filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }, [convs.data]);

  useEffect(() => {
    setSelectedThread(null);
  }, [channel, user?.id]);
  useEffect(() => {
    folders.setConversationIds(list.map((item) => item.id));
  }, [list, folders.setConversationIds]);
  return (
    <BrokerScreen title="Inbox" subtitle="WhatsApp, Website Chat, SMS और Gmail.">
      <View style={{ flex: 1, flexDirection: expanded ? 'row' : 'column' }}>
        <View style={{ flex: expanded ? undefined : 1, width: expanded ? 340 : '100%' }}>
          <View style={{ paddingHorizontal: 12, gap: 6, paddingBottom: 6 }}>
            {/* Channel Selector: WhatsApp vs Website Chat */}
            <Segmented
              value={channel}
              onChange={(v) => setChannel(v as Channel)}
              options={[
                { value: 'WHATSAPP', label: 'WhatsApp', icon: <MessageCircle size={16} color={c.brand} /> },
                { value: 'CHAT', label: 'Website Chat', icon: <Globe size={16} color={c.brand} /> },
                { value: 'SMS', label: 'SMS', icon: <Smartphone size={16} color={c.brand} /> },
                { value: 'EMAIL', label: 'Gmail', icon: <Mail size={16} color={c.brand} /> },
              ]}
            />

            {/* Search & Status Bar */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  paddingHorizontal: 12,
                  height: 40,
                  borderRadius: 14,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : c.surface,
                  borderWidth: 1,
                  borderColor: c.line,
                }}
              >
                <Search size={16} color={c.muted} />
                <TextInput
                  placeholder={`Search ${channel === 'WHATSAPP' ? 'WhatsApp' : channel === 'SMS' ? 'SMS' : channel === 'EMAIL' ? 'Gmail' : 'Website'} conversations...`}
                  placeholderTextColor={c.subtle}
                  value={search}
                  onChangeText={setSearch}
                  style={{ flex: 1, color: c.fg, fontSize: 13, padding: 0 }}
                />
              </View>

              {channel === 'WHATSAPP' && status.data && (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 5,
                    paddingHorizontal: 10,
                    height: 40,
                    borderRadius: 14,
                    backgroundColor: status.data.connected ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.12)',
                    borderWidth: 1,
                    borderColor: status.data.connected ? 'rgba(16,185,129,0.3)' : 'rgba(245,158,11,0.3)',
                  }}
                >
                  <View
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: 3,
                      backgroundColor: status.data.connected ? c.success : c.warning,
                    }}
                  />
                  <Txt v="caption" style={{ fontSize: 11, fontWeight: '600', color: status.data.connected ? c.success : c.warning }}>
                    {status.data.connected ? 'Connected' : 'Offline'}
                  </Txt>
                </View>
              )}
              {channel === 'WHATSAPP' && user?.role === 'BROKER_ADMIN' && hasDelegatedAccess(user, 'inbox', 'view') && (
                <IconBtn accessibilityLabel="WhatsApp Broadcast" onPress={() => router.push('/whatsapp-broadcast')}>
                  <Send size={20} color={c.brand} />
                </IconBtn>
              )}
            </View>
            <NativeInboxFolderBar state={folders} />
          </View>

          <JumpFlatList
            data={list}
            scrollEnabled={!folders.dragging}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 0, paddingBottom: 120 }}
            refreshing={convs.isRefetching && !convs.isFetchingNextPage}
            onRefresh={() => {
              void convs.refetch();
              folders.refresh();
            }}
            onEndReached={() => convs.hasNextPage && !convs.isFetchingNextPage && !convs.isError && convs.fetchNextPage()}
            ListFooterComponent={
              <View style={{ gap: 10 }}>
                {convs.error && list.length > 0 && <ErrorView error={convs.error} onRetry={() => convs.refetch()} />}
                {convs.data && (
                  <Txt v="caption" color="muted">
                    {list.length} / {convs.data.pages[0]?.total ?? 0} conversations
                  </Txt>
                )}
                {convs.hasNextPage && <Button title="Load more conversations" loading={convs.isFetchingNextPage} onPress={() => convs.fetchNextPage()} />}
              </View>
            }
            ListEmptyComponent={
              convs.error ? (
                <ErrorView error={convs.error} onRetry={() => convs.refetch()} />
              ) : convs.isPending ? (
                <LoadingArtwork h={256} />
              ) : (
                <NativeCard style={{ alignItems: 'center', paddingVertical: 40, gap: 10 }}>
                  {channel === 'WHATSAPP' ? (
                    <MessageCircle size={38} color="#25D366" />
                  ) : channel === 'SMS' ? (
                    <Smartphone size={38} color={c.brand} />
                  ) : channel === 'EMAIL' ? (
                    <Mail size={38} color={c.brand} />
                  ) : (
                    <Globe size={38} color={c.brand} />
                  )}
                  <Txt v="title">
                    No {channel === 'WHATSAPP' ? 'WhatsApp' : channel === 'SMS' ? 'SMS' : channel === 'EMAIL' ? 'Gmail' : 'Website'} conversations
                  </Txt>
                  <Txt color="muted" style={{ textAlign: 'center', maxWidth: 280 }}>
                    {channel === 'WHATSAPP'
                      ? 'Incoming WhatsApp chats and client enquiries will appear here automatically.'
                      : channel === 'SMS'
                        ? 'Lead के SMS action से बातचीत खोलें। केवल configured business SIM का trail यहाँ दिखेगा।'
                        : channel === 'EMAIL'
                          ? 'Lead के Email action से बातचीत खोलें और Gmail sync करें।'
                          : 'Visitors chatting on your public property portal will show up here.'}
                  </Txt>
                </NativeCard>
              )
            }
            renderItem={({ item }) => {
              const hasUnread = (item.unreadCount || 0) > 0;
              const title = item.contactName || item.title || item.contactPhone || 'Visitor';
              const isWhatsApp = channel === 'WHATSAPP' || item.channel === 'WHATSAPP';
              const messageTime = conversationMessageTime(item.lastMessageAt);

              return (
                <View {...folders.dragHandlers}>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    accessibilityRole={folders.selecting ? 'checkbox' : 'button'}
                    accessibilityState={folders.selecting ? { checked: folders.selectedIds.includes(item.id) } : {}}
                    onLongPress={() => folders.beginDrag(item.id)}
                    delayLongPress={350}
                    onPressOut={folders.endPress}
                    onPress={() =>
                      folders.selecting
                        ? folders.toggle(item.id)
                        : expanded
                          ? setSelectedThread(item)
                          : router.push(item.channel === 'CHAT' ? `/chat/${item.id}` : `/wa/${item.id}`)
                    }
                    style={{
                      paddingVertical: 16,
                      paddingHorizontal: 0,
                      borderRadius: 0,
                      backgroundColor: hasUnread ? c.brandSoft : c.surface,
                      borderWidth: 0,
                      borderBottomWidth: 1,
                      borderColor: hasUnread ? c.brand : c.line,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                    }}
                  >
                    {folders.selecting && (
                      <Txt accessibilityLabel={folders.selectedIds.includes(item.id) ? 'Selected chat' : 'Unselected chat'}>
                        {folders.selectedIds.includes(item.id) ? '☑' : '☐'}
                      </Txt>
                    )}
                    {/* Avatar Icon */}
                    <View
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 16,
                        backgroundColor: isWhatsApp ? 'rgba(37,211,102,0.15)' : c.brandSoft,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {isWhatsApp ? <MessageCircle size={22} color="#25D366" /> : <Globe size={22} color={c.brand} />}
                    </View>

                    {/* Message Details */}
                    <View style={{ flex: 1, gap: 3 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <Txt v="bodyStrong" numberOfLines={1} style={{ flex: 1, fontSize: 15 }}>
                          {title}
                        </Txt>
                        {!!messageTime && (
                          <Txt v="caption" color="muted" style={{ fontSize: 11 }}>
                            {messageTime}
                          </Txt>
                        )}
                      </View>

                      <Txt v="small" color={hasUnread ? undefined : 'muted'} numberOfLines={1} style={{ fontWeight: hasUnread ? '600' : '400', fontSize: 13 }}>
                        {item.lastPreview || 'No messages yet'}
                      </Txt>

                      {item.contactPhone && item.contactName && (
                        <Txt v="caption" color="muted" style={{ fontSize: 11 }}>
                          📞 {item.contactPhone}
                        </Txt>
                      )}
                    </View>

                    {/* Unread Pill */}
                    {hasUnread && (
                      <View
                        style={{
                          minWidth: 22,
                          height: 22,
                          borderRadius: 11,
                          backgroundColor: c.brand,
                          alignItems: 'center',
                          justifyContent: 'center',
                          paddingHorizontal: 6,
                        }}
                      >
                        <Txt style={{ color: '#fff', fontSize: 11, fontWeight: '600' }}>{item.unreadCount}</Txt>
                      </View>
                    )}
                  </TouchableOpacity>
                </View>
              );
            }}
          />
        </View>
        {expanded && (
          <View style={{ flex: 1, borderLeftWidth: 1, borderLeftColor: c.line }}>
            {selectedThread ? (
              selectedThread.channel === 'CHAT' ? (
                <NativeChatThread key={selectedThread.id} id={selectedThread.id} embedded />
              ) : (
                <NativeWaThread key={selectedThread.id} id={selectedThread.id} embedded />
              )
            ) : (
              <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 }}>
                <Txt v="h3">Your conversations</Txt>
                <Txt color="muted">Choose a conversation to read and reply.</Txt>
              </View>
            )}
          </View>
        )}
      </View>
    </BrokerScreen>
  );
}
