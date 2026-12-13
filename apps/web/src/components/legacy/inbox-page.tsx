'use client';
import { conversationMessageTime } from '@brokeriq/shared';
import { hasPreviousPage, useRouteState } from '@/lib/navigation';
import { broadcastMediaType, whatsappComposerMode, whatsappLink, privateMediaPath } from '@brokeriq/shared';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { useInboxFolders } from '@/lib/inbox-folders';
import { useThreadScroll } from '@/lib/use-thread-scroll';
import { InboxFolderBar } from '@/components/broker/inbox-folders';
import { InboxAssist } from '@/components/broker/inbox-assist';
import { InboxMessageMedia } from '@/components/broker/inbox-message-media';
import { SmsThread } from '@/components/broker/sms-thread';
import Link from 'next/link';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Check,
  CheckCheck,
  Clock,
  FileText,
  Globe,
  Image as ImageIcon,
  MessageCircle,
  Mail,
  Smartphone,
  Megaphone,
  MessagesSquare,
  MessageSquare,
  Paperclip,
  Phone,
  Plug,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { leadInboxDraftTarget, renderTemplate, type WaTemplate, type InboxPage } from '@brokeriq/shared';
import { ApiErrorState } from '@/components/ui/api-error';
import { moveInboxDraft, hasLegacyInboxDraft } from '@/lib/inbox-drafts';
import { useInboxDraft } from '@/lib/use-inbox-draft';
import { ApiError, api, apiBlob, uploadFile, errorMessage, captureAccountContext, assertAccountContext } from '@/lib/api';
import { hasDelegatedAccess } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { post, useDebounced } from '@/lib/hooks';
import { useRealtime } from '@/lib/realtime';
import { API_URL, cn, formatDate, qs } from '@/lib/utils';
import { StageBadge } from '@/components/broker/bits';
import { InboxPropertyShare } from '@/components/broker/inbox-property-share';
import { LinkedMessage } from '@/components/broker/linked-message';
import { MultipleListingPicker } from '@/components/broker/lead-picker';
import { ChatThread } from '@/components/site/chat-view';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/field';
import { Empty, PageLoader } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/dialog';
import { IntegrationBanner } from '@/components/ui/api-error';

type Channel = 'WHATSAPP' | 'CHAT' | 'SMS' | 'EMAIL';

const CANNED_REPLIES = [
  'Hello! How can I help you?',
  'Are you available for a site visit today?',
  'I am sharing the property photos and pricing details.',
  'I am sharing the location and directions.',
  'Please confirm your BHK and budget requirements.',
];

const AVATAR_GRADIENTS = [
  'from-emerald-500 to-teal-600',
  'from-blue-600 to-brand-600',
  'from-brand-600 to-brand-600',
  'from-rose-500 to-pink-600',
  'from-amber-500 to-orange-600',
  'from-cyan-500 to-blue-600',
];

function getAvatarGradient(key: string) {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash << 5) - hash + key.charCodeAt(i);
  }
  return AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length];
}

function InboxInner() {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const { user } = useAuth();
  const owner = useRef(captureAccountContext()).current;
  const channel: Channel = ['WHATSAPP', 'CHAT', 'SMS', 'EMAIL'].includes(sp.get('channel') || '') ? (sp.get('channel') as Channel) : 'WHATSAPP';
  const active = sp.get('c');
  const leadTarget = sp.get('lead');
  const resolve = useQuery({
    queryKey: ['resolve-lead-inbox', user?.id, leadTarget, channel],
    enabled: !!user && !!leadTarget && hasDelegatedAccess(user, 'inbox', 'edit') && hasDelegatedAccess(user, 'leads', 'view'),
    retry: false,
    queryFn: () =>
      api<{ conversationId: string }>(['SMS', 'EMAIL'].includes(channel) ? '/messaging/resolve-lead' : '/whatsapp/resolve-lead', {
        ownerContext: owner,
        body: {
          leadId: leadTarget,
          ...(['SMS', 'EMAIL'].includes(channel) ? { channel } : { allowManualDraft: true }),
        },
      }),
  });
  useEffect(() => {
    if (!resolve.data || !user || !leadTarget) return;
    let active = true;
    void (async () => {
      const source = leadInboxDraftTarget(leadTarget, channel === 'CHAT' ? 'WHATSAPP' : channel);
      const result = await moveInboxDraft(source, resolve.data.conversationId, owner);
      const legacy = await hasLegacyInboxDraft(source, owner);
      assertAccountContext(owner);
      if (!active) return;
      if (result === 'CONFLICT') toast.info('Inbox का मौजूदा draft और नया shared draft, दोनों सुरक्षित हैं।');
      if (legacy) toast.info('पुराना shared draft सुरक्षित है। Firm और role की ownership review के बाद restore होगा।');
      router.replace(`${pathname}?channel=${channel}&c=${encodeURIComponent(resolve.data.conversationId)}`, { scroll: false });
    })().catch((error) => {
      if (active) toast.error(errorMessage(error));
    });
    return () => {
      active = false;
    };
  }, [resolve.data, user?.id, leadTarget, channel, pathname, router, owner]);

  const setParam = (p: Record<string, string | null>, addToHistory = false) => {
    const n = new URLSearchParams(sp.toString());
    Object.entries(p).forEach(([k, v]) => (v ? n.set(k, v) : n.delete(k)));
    const href = `${pathname}?${n}`;
    if (addToHistory) router.push(href, { scroll: false });
    else router.replace(href, { scroll: false });
  };

  const [search, setSearch] = useRouteState('inbox-page.search', '');
  const [unreadOnly, setUnreadOnly] = useRouteState('inbox-page.unreadOnly', false);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleting, setDeleting] = useState(false);

  const dq = useDebounced(search);
  const status = useQuery({ queryKey: ['wa-status'], queryFn: () => api<any>('/whatsapp/status'), staleTime: 60_000 });

  const unreadStats = useQuery({
    queryKey: ['wa-unread-stats'],
    queryFn: () => api<any>('/whatsapp/unread-stats'),
    refetchInterval: 10_000,
  });

  const folders = useInboxFolders({ channel });
  const convs = useInfiniteQuery({
    queryKey: ['conversations', 'pages', channel, dq, unreadOnly, folders.activeFolder, user?.id],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<InboxPage<any>>(
        `/whatsapp/conversations${qs({ channel, folder: folders.activeFolder || undefined, q: dq, unread: unreadOnly ? 'true' : '', paginated: 'true', page: pageParam, pageSize: 50 })}`,
      ),
    getNextPageParam: (last, pages) => (pages.length < last.totalPages ? pages.length + 1 : undefined),
    refetchInterval: 20_000,
  });
  const conversationItems = useMemo(() => {
    const seen = new Set<string>();
    return (convs.data?.pages.flatMap((page) => page.items) ?? []).filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }, [convs.data]);

  useEffect(() => {
    folders.setConversationIds(conversationItems.map((item) => item.id));
  }, [conversationItems, folders.setConversationIds]);

  const refreshAll = useCallback(() => {
    convs.refetch();
    folders.refresh();
    unreadStats.refetch();
    qc.invalidateQueries({ queryKey: ['broker-dashboard'] });
  }, [convs, unreadStats, qc]);

  useRealtime('wa:message', refreshAll);
  useRealtime('chat:message', refreshAll);
  useRealtime('wa:read', refreshAll);
  useRealtime('chat:read', refreshAll);
  useRealtime('wa:conversation_deleted', refreshAll);

  // Optimistic read handler
  const handleSelectChat = (c: any) => {
    setParam({ c: c.id }, true);
    if (c.unreadCount > 0 && hasDelegatedAccess(user, 'inbox', 'edit')) {
      qc.setQueryData(['conversations', 'pages', channel, dq, unreadOnly, folders.activeFolder, user?.id], (old: InfiniteData<InboxPage<any>> | undefined) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) => ({ ...page, items: page.items.map((item) => (item.id === c.id ? { ...item, unreadCount: 0 } : item)) })),
        };
      });
      api(`/whatsapp/conversations/${c.id}/read`, { method: 'POST', body: {} })
        .then(() => refreshAll())
        .catch(() => undefined);
    }
  };

  const activeThreadQuery = useQuery({
    queryKey: ['wa-thread', active],
    queryFn: () => api<any>(`/whatsapp/conversations/${active}/messages`),
    enabled: !!active && channel !== 'CHAT',
  });

  // Current conversation resolution (searches list first, fallbacks to thread query data)
  const current = useMemo(() => {
    if (!active) return null;
    const found = conversationItems.find((c) => c.id === active);
    if (found) return found;
    if (activeThreadQuery.data?.conversation) return activeThreadQuery.data.conversation;
    return null;
  }, [active, conversationItems, activeThreadQuery.data]);

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/whatsapp/conversations/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('चैट सफलतापूर्वक हटा दी गई (Lead सुरक्षित है)');
      if (active === deleteTarget.id) {
        setParam({ c: null });
      }
      refreshAll();
      setDeleteTarget(null);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setDeleting(false);
    }
  };

  const waUnreadCount = unreadStats.data?.whatsapp?.unreadConversations ?? 0;
  const chatUnreadCount = unreadStats.data?.chat?.unreadConversations ?? 0;
  const totalUnreadCount = unreadStats.data?.total?.unreadConversations ?? waUnreadCount + chatUnreadCount;
  const currentChannelUnread =
    channel === 'WHATSAPP'
      ? waUnreadCount
      : channel === 'SMS'
        ? (unreadStats.data?.sms?.unreadConversations ?? 0)
        : channel === 'EMAIL'
          ? (unreadStats.data?.email?.unreadConversations ?? 0)
          : chatUnreadCount;

  if (leadTarget && resolve.isError) return <ApiErrorState error={resolve.error} onRetry={() => resolve.refetch()} />;
  if (leadTarget) return <PageLoader />;
  return (
    <div className="inbox-workbench flex h-[calc(100dvh-96px)] bg-surface overflow-hidden">
      {/* Left Conversations Sidebar */}
      <aside
        className={cn(
          'inbox-conversations flex w-full flex-col border-r border-line bg-surface md:w-[340px] lg:w-[360px] md:shrink-0',
          active && 'hidden md:flex',
        )}
      >
        {/* Header Block */}
        <div className="inbox-list-header space-y-3.5 border-b border-line p-4">
          <div className="flex flex-col gap-2.5">
            <div className="flex min-w-0 items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <h1 className="font-display text-xl font-semibold tracking-tight text-fg">Inbox</h1>
                {totalUnreadCount > 0 && (
                  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25 px-2.5 py-0.5 text-xs font-semibold">
                    {totalUnreadCount} unread
                  </span>
                )}
              </div>
              <Button
                size="icon"
                variant="ghost"
                className="size-8 shrink-0 text-muted hover:text-fg"
                onClick={refreshAll}
                title="रिफ्रेश करें"
                aria-label="Refresh Inbox"
              >
                <RefreshCw className="size-3.5" />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {channel === 'WHATSAPP' && user?.role === 'BROKER_ADMIN' && hasDelegatedAccess(user, 'inbox', 'view') && (
                <Link
                  href="/broker/whatsapp-broadcast"
                  className="inline-flex min-h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 transition-colors hover:bg-brand-100 focus-visible:outline-2 focus-visible:outline-brand-600"
                >
                  <Megaphone className="size-3.5 shrink-0" />
                  Broadcast
                </Link>
              )}

              {channel === 'WHATSAPP' && status.data && (
                <span
                  className={cn(
                    'inline-flex min-h-8 max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-semibold tabular-nums border shadow-2xs',
                    status.data.connected
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/40'
                      : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/40',
                  )}
                >
                  <span className={cn('size-1.5 shrink-0 rounded-full', status.data.connected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500')} />
                  {status.data.connected ? (status.data.displayPhone ?? 'Connected') : 'Not connected'}
                </span>
              )}
            </div>
          </div>

          {/* Channel Selector with Beautiful Tabs & Live Badges */}
          <div className="inbox-channel-tabs" role="group" aria-label="Inbox channels">
            <button
              type="button"
              aria-pressed={channel === 'WHATSAPP'}
              onClick={() => setParam({ channel: 'WHATSAPP', c: null })}
              className={cn(
                'flex items-center justify-center gap-2 rounded-lg py-2 px-3 text-xs font-semibold transition-all',
                channel === 'WHATSAPP' ? 'bg-surface text-fg shadow-xs border border-line/40' : 'text-muted hover:text-fg',
              )}
            >
              <MessageSquare className="size-3.5 text-emerald-600" />
              <span>WhatsApp</span>
              {waUnreadCount > 0 && (
                <span className="grid min-w-5 place-items-center rounded-full bg-emerald-600 px-1.5 text-[10px] font-semibold text-white shadow-2xs">
                  {waUnreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              aria-pressed={channel === 'CHAT'}
              onClick={() => setParam({ channel: 'CHAT', c: null })}
              className={cn(
                'flex items-center justify-center gap-2 rounded-lg py-2 px-3 text-xs font-semibold transition-all',
                channel === 'CHAT' ? 'bg-surface text-fg shadow-xs border border-line/40' : 'text-muted hover:text-fg',
              )}
            >
              <Globe className="size-3.5 text-brand-600" />
              <span>Website chat</span>
              {chatUnreadCount > 0 && (
                <span className="grid min-w-5 place-items-center rounded-full bg-brand-600 px-1.5 text-[10px] font-semibold text-white shadow-2xs">
                  {chatUnreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              aria-pressed={channel === 'SMS'}
              onClick={() => setParam({ channel: 'SMS', c: null, lead: null })}
              className={cn(
                'flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold',
                channel === 'SMS' ? 'bg-surface text-fg shadow-xs' : 'text-muted',
              )}
            >
              <Smartphone className="size-3.5 text-brand-600" />
              <span>SMS</span> {unreadStats.data?.sms?.unreadConversations > 0 ? `(${unreadStats.data.sms.unreadConversations})` : ''}
            </button>
            <button
              type="button"
              aria-pressed={channel === 'EMAIL'}
              onClick={() => setParam({ channel: 'EMAIL', c: null, lead: null })}
              className={cn(
                'flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold',
                channel === 'EMAIL' ? 'bg-surface text-fg shadow-xs' : 'text-muted',
              )}
            >
              <Mail className="size-3.5 text-brand-600" />
              <span>Gmail</span>
            </button>
          </div>

          <InboxFolderBar state={folders} />
          {/* Search & Filter Bar */}
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Input
                icon={<Search className="size-4 text-subtle" />}
                className="h-9 pr-7 rounded-xl bg-surface-2 border-line text-xs focus-within:bg-surface"
                placeholder="नाम / नंबर खोजें..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-subtle hover:text-fg"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
            <button
              aria-pressed={unreadOnly}
              onClick={() => setUnreadOnly(!unreadOnly)}
              className={cn(
                'shrink-0 flex items-center gap-1.5 rounded-xl border px-3 h-9 text-xs font-semibold transition shadow-2xs',
                unreadOnly ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-line bg-surface-2 text-muted hover:text-fg hover:bg-surface',
              )}
            >
              <span>Unread</span>
              {currentChannelUnread > 0 && (
                <span className={cn('rounded-full px-1.5 text-[10px] font-semibold', unreadOnly ? 'bg-white/20 text-white' : 'bg-emerald-600 text-white')}>
                  {currentChannelUnread}
                </span>
              )}
            </button>
          </div>
        </div>

        {channel === 'WHATSAPP' && status.data && !status.data.connected && (
          <details className="inbox-connection-notice border-b border-line px-3 py-2">
            <summary className="cursor-pointer text-xs font-medium text-muted">WhatsApp connection required · Details</summary>
            <IntegrationBanner
              compact
              name="WhatsApp"
              message={
                user?.role === 'BROKER_ADMIN'
                  ? 'अपना WhatsApp Business number connect करें — तभी messages यहाँ आएँगे और automation चलेगा।'
                  : 'Admin से WhatsApp connect करवाएँ।'
              }
              href="/broker/connectors?key=whatsapp"
            />
          </details>
        )}

        {/* Conversation List */}
        <div data-route-scroll="conversations" className="flex-1 overflow-y-auto divide-y divide-line/60">
          {convs.isPending && <LoadingArtwork className="col-span-full m-3 h-16 rounded-xl" />}
          {convs.error && <ApiErrorState error={convs.error} onRetry={() => convs.refetch()} />}
          {convs.data && !conversationItems.length && (
            <Empty
              className="mt-12"
              icon={<MessagesSquare className="size-8 text-subtle" />}
              title="कोई बातचीत नहीं मिली"
              text={
                search || unreadOnly
                  ? 'फ़िल्टर या खोज शब्द बदल कर देखें।'
                  : channel === 'WHATSAPP'
                    ? 'Client WhatsApp पर message करेगा तो यहाँ दिखेगा।'
                    : channel === 'SMS'
                      ? 'Lead के SMS action से business बातचीत खोलें।'
                      : channel === 'EMAIL'
                        ? 'Lead के Email action से client conversation खोलें और Gmail sync करें।'
                        : 'Website पर users chat शुरू करेंगे तो यहाँ दिखेगा।'
              }
            />
          )}
          {conversationItems.map((c) => {
            const displayName = c.contactName || c.lead?.name || c.contactPhone || (channel === 'CHAT' ? 'Visitor' : 'Client');
            const gradient = getAvatarGradient(displayName);
            const isSelected = c.id === active;
            return (
              <div
                key={c.id}
                role="button"
                tabIndex={0}
                aria-label={`Open conversation with ${displayName}`}
                aria-pressed={isSelected}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    if (folders.selecting) folders.toggle(c.id);
                    else handleSelectChat(c);
                  }
                }}
                {...folders.rowDragProps(c.id)}
                onClick={() => (folders.selecting ? folders.toggle(c.id) : handleSelectChat(c))}
                className={cn(
                  'inbox-conversation-row group relative flex w-full cursor-pointer items-start gap-3 px-3 py-3 text-left transition-colors',
                  isSelected ? 'bg-brand-50 dark:bg-brand-500/15 ring-1 ring-inset ring-brand-300 dark:ring-brand-700' : 'hover:bg-surface-2',
                )}
              >
                {folders.selecting && (
                  <input
                    type="checkbox"
                    aria-label={`Select chat ${displayName}`}
                    checked={folders.selectedIds.includes(c.id)}
                    onClick={(event) => event.stopPropagation()}
                    onChange={() => folders.toggle(c.id)}
                    className="mt-3 shrink-0"
                  />
                )}
                <div
                  className={cn(
                    'size-10 rounded-full flex items-center justify-center font-semibold text-white text-sm shadow-2xs shrink-0 bg-gradient-to-tr',
                    gradient,
                  )}
                >
                  {displayName.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className={cn('truncate text-sm text-fg', c.unreadCount ? 'font-semibold' : 'font-semibold')}>{displayName}</p>
                    <span className="shrink-0 text-[11px] text-subtle font-medium">{conversationMessageTime(c.lastMessageAt)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <p className={cn('truncate text-xs', c.unreadCount ? 'font-semibold text-fg' : 'text-muted')}>{c.lastPreview ?? '—'}</p>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {c.unreadCount > 0 && (
                        <span className="grid min-w-5 place-items-center rounded-full bg-emerald-600 px-1.5 text-[10px] font-semibold text-white shadow-2xs">
                          {c.unreadCount}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget(c);
                        }}
                        className="opacity-0 group-hover:opacity-100 transition rounded-lg p-1 text-subtle hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15"
                        title="चैट हटाएं (Delete Chat)"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                  {c.lead && (
                    <div className="mt-1 flex items-center justify-between text-[11px] text-subtle">
                      <span className="truncate">Lead · {c.lead.assignedTo?.name ?? 'Unassigned'}</span>
                      <span className="rounded bg-surface-2 px-1.5 py-0.2 text-[10px] font-medium text-fg">{c.lead.stage}</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          {convs.data && (
            <p className="p-3 text-center text-xs text-muted">
              {conversationItems.length} / {convs.data.pages[0]?.total ?? 0} conversations
            </p>
          )}
          {convs.hasNextPage && (
            <div className="p-3">
              <Button variant="secondary" loading={convs.isFetchingNextPage} onClick={() => convs.fetchNextPage()}>
                Load more conversations
              </Button>
            </div>
          )}
        </div>
      </aside>

      {/* Right Active Chat Window */}
      <section className={cn('flex min-w-0 flex-1 flex-col bg-bg/40', !active && 'hidden md:flex')}>
        {!active ? (
          <div className="grid flex-1 place-items-center p-8 text-center bg-surface">
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}>
              <div className="mx-auto grid size-14 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                <MessageCircle className="size-10" />
              </div>
              <p className="mt-4 font-display text-xl font-semibold text-fg">Your conversations</p>
              <p className="mx-auto mt-1.5 max-w-sm text-sm text-muted">Select a conversation to read and reply.</p>
            </motion.div>
          </div>
        ) : (
          <>
            {/* Active Chat Header */}
            <header className="inbox-thread-header flex items-center gap-3 border-b border-line bg-surface px-5 py-3 shadow-2xs z-10">
              <button
                className="md:hidden rounded-lg p-1.5 -ml-1 text-muted hover:text-fg hover:bg-surface-2"
                onClick={() => (hasPreviousPage({ samePath: true }) ? router.back() : setParam({ c: null }))}
                aria-label="Back"
              >
                <ArrowLeft className="size-5" />
              </button>

              {/* Contact Avatar & Info */}
              <div
                className={cn(
                  'inbox-contact-avatar size-10 rounded-full flex items-center justify-center font-semibold text-white text-sm shadow-2xs shrink-0 bg-gradient-to-tr',
                  getAvatarGradient(current?.contactName || current?.lead?.name || current?.contactPhone || 'Contact'),
                )}
              >
                {(current?.contactName || current?.lead?.name || current?.contactPhone || 'C').charAt(0).toUpperCase()}
              </div>

              <div className="inbox-contact-summary min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="inbox-contact-name min-w-0 truncate font-semibold text-base text-fg">
                    {current?.contactName || current?.lead?.name || current?.contactPhone || 'Customer'}
                  </p>
                  {channel === 'WHATSAPP' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/40">
                      WhatsApp
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-700 dark:bg-brand-950/40 dark:text-brand-300 border border-brand-200 dark:border-brand-800/40">
                      {channel === 'SMS' ? 'SMS' : channel === 'EMAIL' ? 'Gmail' : 'Website Chat'}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 text-xs text-muted mt-0.5">
                  {current?.contactPhone && (
                    <a href={`tel:${current.contactPhone}`} className="flex items-center gap-1 hover:text-emerald-600 hover:underline">
                      <Phone className="size-3" />
                      <span>{current.contactPhone}</span>
                    </a>
                  )}
                  {current?.lastMessageAt && (
                    <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-subtle">
                      <Clock className="size-3" /> {conversationMessageTime(current.lastMessageAt)}
                    </span>
                  )}
                </div>
              </div>

              {/* Action Buttons in Header */}
              <div className="inbox-thread-actions flex items-center gap-2">
                {current?.lead && (
                  <Link
                    href={`/broker/leads/${current.lead.id}`}
                    className="flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3 py-1.5 text-xs font-semibold hover:bg-surface transition shadow-2xs"
                  >
                    <span className="text-muted">Lead:</span>
                    <StageBadge stage={current.lead.stage} />
                  </Link>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setDeleteTarget(current)}
                  className="text-muted hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition flex items-center gap-1.5 rounded-xl border border-transparent hover:border-rose-200"
                  title="Delete chat (चैट हटाएं - Lead सुरक्षित रहेगी)"
                >
                  <Trash2 className="size-4" />
                  <span className="hidden sm:inline text-xs font-semibold">Delete chat</span>
                </Button>
              </div>
            </header>

            {/* Conversation Stream */}
            {channel === 'SMS' || channel === 'EMAIL' ? (
              <SmsThread key={`${user?.id}:${active}:${channel}`} id={active} channel={channel} onRead={refreshAll} />
            ) : channel === 'CHAT' ? (
              <div className="min-h-0 flex-1">
                <ChatThread id={active} side="broker" onRead={refreshAll} />
              </div>
            ) : (
              <WaThread key={`${user?.id}:${active}`} id={active} connected={!!status.data?.connected} onRead={refreshAll} />
            )}
          </>
        )}
      </section>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="चैट डिलीट करें (Delete Conversation)"
        description="क्या आप वाकई इस बातचीत को हटाना चाहते हैं? इसके सभी मैसेजेस डिलीट हो जाएंगे।"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              रद्द करें
            </Button>
            <Button variant="danger" loading={deleting} onClick={confirmDelete}>
              <Trash2 className="size-4" /> चैट डिलीट करें
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/30 p-3.5 text-xs text-emerald-800 dark:text-emerald-300">
            <p className="font-semibold flex items-center gap-1.5 text-sm">
              <Check className="size-4 text-emerald-600" /> आपकी Lead 100% सुरक्षित रहेगी!
            </p>
            <p className="mt-1.5 leading-relaxed">
              {deleteTarget?.lead
                ? `इस बातचीत से संबद्ध Lead (${deleteTarget.lead.name || 'Lead'}) का डेटाबेस रिकॉर्ड, स्थिति और विवरण डिलीट नहीं होंगे। सिर्फ चैट और संदेश इतिहास हटाया जाएगा।`
                : 'यह क्रिया इस बातचीत और इसके सभी संदेशों को हटा देगी।'}
            </p>
          </div>
          <p className="text-xs text-muted">डिलीट करने के बाद आप इस कॉन्टैक्ट के साथ कभी भी नया मैसेज भेजकर नई बातचीत शुरू कर सकते हैं।</p>
        </div>
      </Dialog>
    </div>
  );
}

const TICKS: Record<string, React.ReactNode> = {
  QUEUED: <Clock className="size-3 text-emerald-100/70" />,
  SENT: <Check className="size-3 text-emerald-100/80" />,
  DELIVERED: <CheckCheck className="size-3 text-emerald-100/80" />,
  READ: <CheckCheck className="size-3 text-[#53bdeb]" />,
  FAILED: <AlertTriangle className="size-3 text-rose-300" />,
};

function WaThread({ id, connected, onRead }: { id: string; connected: boolean; onRead: () => void }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['wa-thread', id], queryFn: () => api<any>(`/whatsapp/conversations/${id}/messages`) });
  const draft = useInboxDraft(id);
  const { text, setText, ready, legacy, owner } = draft;
  const sendLock = useRef(false);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const [mediaPreview, setMediaPreview] = useState<{ url: string; mime: string } | null>(null);
  useEffect(
    () => () => {
      if (mediaPreview) URL.revokeObjectURL(mediaPreview.url);
    },
    [mediaPreview],
  );
  useEffect(() => {
    setAttachment(null);
    setMediaPreview(null);
  }, [id]);
  const [sending, setSending] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [notConfigured, setNotConfigured] = useState<ApiError | null>(null);
  const [draftInbound, setDraftInbound] = useState<string | null>();
  const [sendFailure, setSendFailure] = useState('');
  const conversation = q.data?.conversation;
  const lastInbound = conversation?.lastInboundAt ?? null;
  const connectionReady = q.data?.connected ?? connected;
  const canSend = !!user && hasDelegatedAccess(user, 'inbox', 'view', 'send');
  const mode = whatsappComposerMode({
    canSend,
    blocked: !!conversation?.blockedAt,
    phone: conversation?.contactPhone,
    leadPhone: conversation?.lead?.phone,
    connected: connectionReady,
    windowOpen: !!q.data?.windowOpen,
    preferDraft: draftInbound === lastInbound,
  });
  const messageScroll = useThreadScroll(id, q.data?.items?.at(-1)?.id);
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;

  useRealtime<any>('wa:message', (d) => d?.conversationId === id && qc.invalidateQueries({ queryKey: ['wa-thread', id] }));
  useRealtime<any>('wa:status', (d) => d?.conversationId === id && qc.invalidateQueries({ queryKey: ['wa-thread', id] }));

  const send = async (body: Record<string, unknown>, preserveDraft = false) => {
    if (!ready || !canSend || conversation?.blockedAt || sendLock.current) return false;
    sendLock.current = true;
    setSending(true);
    setNotConfigured(null);
    try {
      await draft.flush();
      await api('/whatsapp/send', { body: { conversationId: id, ...body }, ownerContext: owner });
      setDraftInbound(undefined);
      setSendFailure('');
      if (body.mediaUrl || (typeof body.text === 'string' && body.text.includes('https://'))) {
        void qc.invalidateQueries({ queryKey: ['lead'] });
        void qc.invalidateQueries({ queryKey: ['leads'] });
        void qc.invalidateQueries({ queryKey: ['kanban'] });
      }
      if (!preserveDraft) await draft.clear();
      q.refetch();
      onReadRef.current();
      return true;
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.isNotConfigured) setNotConfigured(e);
        if (
          !body.mediaType &&
          typeof body.text === 'string' &&
          ['MESSAGING_FREE_ONLY', 'WHATSAPP_WINDOW_CLOSED', 'INTEGRATION_NOT_CONFIGURED'].includes(e.body.code)
        ) {
          setDraftInbound(lastInbound);
          const message = errorMessage(e);
          setSendFailure(message);
          toast.error(message + ' Your draft is saved in BrokerIQ.');
          return false;
        }
        const { draftUrl } = e.body.code === 'MESSAGING_FREE_ONLY' ? ((e.body.details ?? {}) as { draftUrl?: string }) : {};
        if (draftUrl?.startsWith('https://wa.me/')) {
          toast.error(errorMessage(e), { action: { label: 'Open WhatsApp', onClick: () => window.open(draftUrl, '_blank', 'noopener,noreferrer') } });
        } else if (!e.isNotConfigured) toast.error(errorMessage(e));
      } else toast.error(errorMessage(e));
      return false;
    } finally {
      sendLock.current = false;
      setSending(false);
    }
  };

  const grouped = useMemo(() => {
    const out: { day: string; items: any[] }[] = [];
    for (const m of q.data?.items ?? []) {
      const day = formatDate(m.createdAt, { weekday: 'short', day: 'numeric', month: 'short' });
      if (out.at(-1)?.day !== day) out.push({ day, items: [] });
      out.at(-1)!.items.push(m);
    }
    return out;
  }, [q.data]);

  if (q.isLoading) return <PageLoader />;
  if (q.isError) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
        <AlertTriangle className="mb-2 size-8 text-amber-500" />
        <p className="text-sm font-semibold">Conversation लोड नहीं हो सकी</p>
        <p className="mt-1 text-xs text-muted">{errorMessage(q.error)}</p>
        <Button size="sm" variant="secondary" className="mt-4" onClick={() => q.refetch()}>
          दोबारा कोशिश करें
        </Button>
      </div>
    );
  }

  const manualDraft = mode === 'draft';
  const draftUrl = manualDraft ? whatsappLink(conversation.contactPhone, text.trim()) : undefined;
  const canCompose = mode === 'send' || manualDraft;
  const canTemplate = canCompose && connectionReady && !q.data?.freeOnly;
  function checkDraftAccount(event: { preventDefault(): void }) {
    try {
      assertAccountContext(owner);
    } catch (error) {
      event.preventDefault();
      toast.error(errorMessage(error));
    }
  }
  async function openMedia(url: string) {
    try {
      assertAccountContext(owner);
      const path = privateMediaPath(url, API_URL);
      if (path && /^\/media\/f\/(chat|whatsappattachment|scan)\//.test(path)) {
        const blob = await apiBlob(path);
        assertAccountContext(owner);
        setMediaPreview({ url: URL.createObjectURL(blob), mime: blob.type });
      } else if (/^https:\/\//.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }
  async function sendAttachment() {
    if (!attachment || attachmentBusy || mode !== 'send') return;
    setAttachmentBusy(true);
    try {
      const uploaded = await uploadFile(attachment, 'whatsappattachment');
      assertAccountContext(owner);
      if (await send({ mediaUrl: uploaded.url, mediaType: broadcastMediaType(attachment.type), text: text.trim() || undefined })) setAttachment(null);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setAttachmentBusy(false);
    }
  }
  function submitText() {
    if (!ready || !canCompose || attachmentBusy || (!attachment && !text.trim())) return;
    if (attachment && mode === 'send') {
      void sendAttachment();
      return;
    }
    if (!draftUrl) {
      void send({ text });
      return;
    }
    try {
      assertAccountContext(owner);
      window.open(draftUrl, '_blank', 'noopener,noreferrer');
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  return (
    <>
      {/* Message List Canvas */}
      <div
        {...messageScroll}
        data-wa-thread
        data-thread-messages="whatsapp"
        className="inbox-message-pane min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-5 bg-bg/50"
      >
        {grouped.map((g) => (
          <div key={g.day} className="space-y-3">
            <div className="flex justify-center my-3">
              <span className="rounded-full bg-surface/90 backdrop-blur-md px-4 py-1 text-[11px] font-semibold text-muted shadow-xs border border-line">
                {g.day}
              </span>
            </div>
            <AnimatePresence initial={false}>
              {g.items.map((m: any) => {
                const out = m.direction === 'OUTBOUND';
                const body = m.body ?? (!m.mediaUrl && m.type !== 'TEXT' ? `[${m.type.toLowerCase()}]` : '');
                return (
                  <motion.div
                    key={m.id}
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    className={cn('flex', out ? 'justify-end' : 'justify-start')}
                  >
                    <div
                      className={cn(
                        'max-w-[78%] sm:max-w-[65%] rounded-2xl px-4 py-2.5 text-sm shadow-xs transition',
                        out
                          ? 'rounded-tr-xs bg-gradient-to-br from-[#005c4b] via-[#006a57] to-[#008069] text-white'
                          : 'rounded-tl-xs bg-surface border border-line text-fg shadow-2xs',
                      )}
                    >
                      {m.mediaUrl && <InboxMessageMedia src={m.mediaUrl} type={m.type} onOpen={() => void openMedia(m.mediaUrl)} />}
                      {m.templateName && (
                        <p
                          className={cn(
                            'mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider',
                            out ? 'text-emerald-100/90' : 'text-subtle',
                          )}
                        >
                          <FileText className="size-3" /> {m.templateName}
                        </p>
                      )}
                      {body && !(m.mediaUrl && /^\[(?:image|audio|video|document)\]$/i.test(body.trim())) && (
                        <p className="break-words whitespace-pre-line leading-relaxed text-[13.5px]">
                          <LinkedMessage text={body} />
                        </p>
                      )}
                      <p className={cn('mt-1 flex items-center justify-end gap-1 text-[10px]', out ? 'text-emerald-100/80' : 'text-subtle font-medium')}>
                        {out && m.sender?.name && <span className="mr-1">{m.sender.name} ·</span>}
                        {formatDate(m.createdAt, { timeStyle: 'short' })}
                        {out && TICKS[m.status]}
                      </p>
                      {m.status === 'FAILED' && m.error && <p className="mt-1 text-[11px] text-rose-100 font-medium">{m.error}</p>}
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        ))}
        {!q.data?.items.length && <p className="py-12 text-center text-sm text-subtle">अभी कोई संदेश नहीं है</p>}
      </div>

      {/* Modern Composer Dock */}
      <div data-thread-composer="whatsapp" className="shrink-0 border-t border-line bg-surface p-3 sm:p-4 space-y-2.5 shadow-2xs">
        {notConfigured?.body.integration && (
          <div className="mb-2">
            <IntegrationBanner compact name={notConfigured.body.integration.name} message={notConfigured.body.message} />
          </div>
        )}

        {mode !== 'send' && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-2 px-3.5 py-2 text-xs text-muted">
            <span className="flex-1 leading-normal">
              {manualDraft
                ? sendFailure || 'Write here or continue in WhatsApp. Your draft stays in BrokerIQ.'
                : conversation?.blockedAt
                  ? 'This conversation is blocked.'
                  : mode === 'read-only'
                    ? 'You can view this conversation.'
                    : 'Review the contact’s phone number to continue in WhatsApp.'}
            </span>
            {manualDraft && sendFailure && (
              <Button
                size="xs"
                variant="secondary"
                disabled={sending}
                onClick={() => {
                  setDraftInbound(undefined);
                  setSendFailure('');
                  void q.refetch();
                }}
              >
                Retry in app
              </Button>
            )}
            {draftUrl && (
              <Button size="xs" variant="whatsapp" href={draftUrl} external disabled={!ready || sending} onClick={checkDraftAccount}>
                Open WhatsApp
              </Button>
            )}
          </div>
        )}

        {canCompose && (
          <div
            data-no-i18n
            translate="no"
            role="group"
            aria-label="Quick replies"
            className="flex min-w-0 shrink-0 items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none"
          >
            <span className="flex items-center gap-1 text-[11px] font-semibold text-subtle shrink-0 mr-1">
              <Sparkles className="size-3 text-emerald-600" />
              Quick replies
            </span>
            {CANNED_REPLIES.map((cr, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setText((prev) => (prev ? `${prev} ${cr}` : cr))}
                className="min-h-9 shrink-0 whitespace-nowrap rounded-full border border-line bg-surface-2 px-3.5 py-1.5 text-xs leading-5 text-muted transition hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-300 shadow-2xs"
              >
                {cr}
              </button>
            ))}
          </div>
        )}

        {attachment && (
          <div className="mb-2 flex items-center gap-2 text-sm text-muted">
            <span className="min-w-0 truncate">{attachment.name}</span>
            <button type="button" className="text-primary" onClick={() => setAttachment(null)} disabled={attachmentBusy}>
              Remove
            </button>
          </div>
        )}
        {/* Modern Rounded Input Box */}
        <InboxAssist key={id} id={id} text={text} onChange={setText} disabled={!ready || !canCompose || sending} leadId={conversation?.lead?.id} />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitText();
          }}
          className="flex items-end gap-2 bg-surface-2 border border-line rounded-2xl p-1.5 focus-within:bg-surface focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20 transition shadow-inner"
        >
          <div className="flex items-center gap-0.5 pb-1 pl-1">
            {mode === 'send' && (
              <label className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted hover:bg-surface">
                <Paperclip aria-hidden className="size-4" />
                <input
                  type="file"
                  className="sr-only"
                  aria-label="Attach file"
                  disabled={!canSend || attachmentBusy || sending}
                  accept="image/*,video/mp4,audio/*,.pdf,.txt,.docx,.xlsx,.pptx"
                  onChange={(event) => {
                    setAttachment(event.target.files?.[0] ?? null);
                    event.target.value = '';
                  }}
                />
              </label>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setShareOpen(true)}
              disabled={!canCompose}
              aria-label="Share property"
              title="प्रॉपर्टी शेयर करें"
              className="size-8 rounded-xl text-muted hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
            >
              <Building2 className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setTplOpen(true)}
              disabled={!canTemplate}
              aria-label="Templates"
              title="WhatsApp Templates"
              className="size-8 rounded-xl text-muted hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
            >
              <FileText className="size-4" />
            </Button>
          </div>
          {legacy && (
            <p className="text-xs text-muted">An older message draft is preserved. Its firm and role need review; this composer creates a separate draft.</p>
          )}
          <Textarea
            rows={1}
            value={text}
            disabled={!ready || !canCompose || sending}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submitText();
              }
            }}
            placeholder={
              manualDraft
                ? 'Write a message…'
                : canCompose
                  ? 'Write a message… (Enter to send, Shift+Enter for a new line)'
                  : canTemplate
                    ? 'Choose an approved template'
                    : 'Message unavailable'
            }
            className="border-0 bg-transparent py-2 text-sm text-fg placeholder:text-muted focus:ring-0 focus:outline-none resize-none max-h-36 min-h-[38px] leading-normal min-w-0 flex-1"
          />
          <Button
            type="submit"
            size="icon"
            variant="whatsapp"
            loading={sending || attachmentBusy}
            disabled={!ready || !canCompose || (!text.trim() && !(attachment && mode === 'send')) || sending || attachmentBusy}
            aria-label={manualDraft ? 'Open WhatsApp draft' : 'Send in BrokerIQ'}
            className="size-9 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white shadow-md active:scale-95 shrink-0"
          >
            {!sending && <Send className="size-4" />}
          </Button>
        </form>
      </div>

      <TemplateDialog
        open={tplOpen && canTemplate}
        onOpenChange={setTplOpen}
        name={q.data?.conversation?.contactName || q.data?.conversation?.lead?.name}
        onSend={async (b) => (await send(b)) && setTplOpen(false)}
      />
      <Dialog
        open={!!mediaPreview}
        title="WhatsApp attachment"
        onOpenChange={(open) => {
          if (!open) setMediaPreview(null);
        }}
      >
        {mediaPreview &&
          (mediaPreview.mime.startsWith('image/') ? (
            <img src={mediaPreview.url} alt="WhatsApp attachment" className="max-h-[65dvh] w-full object-contain" />
          ) : mediaPreview.mime.startsWith('audio/') ? (
            <audio src={mediaPreview.url} controls className="w-full" />
          ) : mediaPreview.mime.startsWith('video/') ? (
            <video src={mediaPreview.url} controls className="max-h-[65dvh] w-full" />
          ) : (
            <a href={mediaPreview.url} download="whatsapp-attachment" className="text-sm font-semibold text-primary">
              Download attachment
            </a>
          ))}
      </Dialog>
      <Dialog
        open={shareOpen && canCompose}
        onOpenChange={setShareOpen}
        title="Share property"
        description="Choose inventory to add its details and photo gallery to your message."
        size="sm"
      >
        <InboxPropertyShare
          conversationId={id}
          draftPrefix={text}
          onSend={mode === 'send' ? (text) => send({ text }, true) : undefined}
          onDraft={(draft) => {
            setText(draft);
            setShareOpen(false);
            toast.success(manualDraft ? 'Property added to the WhatsApp draft' : 'Property ready to send in BrokerIQ');
          }}
        />
        <details className="mt-4 rounded-xl border border-line p-3">
          <summary className="cursor-pointer text-sm">Share a published listing</summary>
          <ShareListing disabled={mode !== 'send'} onSend={(listingId) => send({ listingId }, true)} />
        </details>
      </Dialog>
    </>
  );
}

function ShareListing({ onSend, disabled }: { onSend: (id: string) => Promise<boolean>; disabled?: boolean }) {
  const [items, setItems] = useState<{ id: string; title: string }[]>([]);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(0);
  const [stopped, setStopped] = useState(false);
  const lock = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function sendAll() {
    if (lock.current || sent || stopped || disabled) return;
    lock.current = true;
    setBusy(true);
    try {
      for (let index = 0; index < items.length; index++) {
        if (!active.current || !(await onSend(items[index].id))) {
          setStopped(true);
          return;
        }
        setSent(index + 1);
      }
    } catch (error) {
      setStopped(true);
      toast.error(errorMessage(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="mt-3 space-y-3">
      <MultipleListingPicker
        values={items}
        onChange={(next) => {
          if (lock.current) return;
          setItems(next);
          setPreview(false);
        }}
        disabled={busy || preview}
      />
      {disabled && <p className="text-xs text-muted">Use the inventory drafts above to share through WhatsApp.</p>}
      {!preview && (
        <Button disabled={!items.length || disabled} onClick={() => setPreview(true)}>
          Preview {items.length} listings
        </Button>
      )}
      {preview && (
        <>
          <p className="text-sm">{items.map((item) => item.title).join(' · ')}</p>
          <p role="status" className="text-xs text-muted">
            {sent} / {items.length} accepted
          </p>
          <Button loading={busy} disabled={busy || !!sent || stopped || disabled} onClick={() => void sendAll()}>
            Send all {items.length} listings
          </Button>
          {!sent && !stopped && (
            <Button variant="ghost" disabled={busy} onClick={() => setPreview(false)}>
              Change selection
            </Button>
          )}
          {stopped && (
            <p role="alert" className="text-sm">
              Sending stopped. Check the last attempt in Inbox before retrying. Remaining listings were not sent.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function TemplateDialog({
  open,
  onOpenChange,
  onSend,
  name,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSend: (b: Record<string, unknown>) => void;
  name?: string | null;
}) {
  const { user } = useAuth();
  const tpls = useQuery({ queryKey: ['wa-templates'], queryFn: () => api<WaTemplate[]>('/whatsapp/templates'), enabled: open });
  const [sel, setSel] = useState<any>(null);
  const [params, setParams] = useState<string[]>([]);
  const count = sel?.body ? new Set(sel.body.match(/\{\{\d+\}\}/g) ?? []).size : 0;
  useEffect(() => {
    setParams(Array.from({ length: count }, (_, i) => (i === 0 && name ? name : '')));
  }, [sel, count, name]);
  const sync = async () => {
    try {
      const r = await post<any>('/whatsapp/templates/sync');
      toast.success(`${Array.isArray(r) ? r.length : 0} templates synced`);
      tpls.refetch();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const approved = (tpls.data ?? []).filter((t) => !t.status || t.status === 'APPROVED');
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="WhatsApp template"
      description="Meta से approved templates — 24 घंटे के बाद भी भेज सकते हैं"
      size="lg"
      footer={
        <>
          {user?.role === 'BROKER_ADMIN' && (
            <Button variant="secondary" onClick={sync}>
              Meta से sync करें
            </Button>
          )}
          <Button
            variant="whatsapp"
            disabled={!sel || params.some((p) => !p.trim())}
            onClick={() => onSend({ templateName: sel.name, templateLanguage: sel.language, templateParams: params })}
          >
            <Send className="size-4" /> Send template
          </Button>
        </>
      }
    >
      {tpls.isLoading ? (
        <LoadingArtwork className="h-40" />
      ) : !approved.length ? (
        <Empty
          icon={<Plug className="size-6" />}
          title="कोई approved template नहीं"
          text="Meta Business Manager → WhatsApp Manager में template बनाकर approve करवाएँ, फिर 'Meta से sync करें' दबाएँ।"
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-[220px_1fr]">
          <div className="max-h-80 space-y-1 overflow-y-auto">
            {approved.map((t) => (
              <button
                key={t.id}
                onClick={() => setSel(t)}
                className={cn(
                  'w-full rounded-xl px-3 py-2 text-left text-sm transition',
                  sel?.id === t.id ? 'bg-brand-50 font-semibold text-brand-700 dark:bg-brand-500/15' : 'hover:bg-surface-2',
                )}
              >
                {t.name}
                <span className="block text-[11px] text-subtle">
                  {t.language} · {t.category?.toLowerCase() ?? 'template'}
                </span>
              </button>
            ))}
          </div>
          <div>
            {sel ? (
              <>
                <div className="rounded-2xl rounded-tl-md bg-emerald-50 p-4 text-sm whitespace-pre-line dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20">
                  {renderTemplate(sel.body ?? '', Object.fromEntries(params.map((p, i) => [String(i + 1), p || `{{${i + 1}}}`])))}
                </div>
                <div className="mt-3 space-y-2">
                  {params.map((p, i) => (
                    <Input
                      key={i}
                      value={p}
                      onChange={(e) => setParams((ps) => ps.map((x, j) => (j === i ? e.target.value : x)))}
                      placeholder={`Variable {{${i + 1}}}`}
                    />
                  ))}
                </div>
              </>
            ) : (
              <p className="grid h-full place-items-center text-sm text-muted">बाएँ से template चुनें</p>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}

export default function InboxPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <InboxInner />
    </Suspense>
  );
}
