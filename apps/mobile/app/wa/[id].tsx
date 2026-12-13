import { InboxMessageMedia, inboxMessageBody } from '@/components/inbox-message-media';
import { InboxQuickReplies } from '@/components/inbox-quick-replies';
import { NativeInboxAssist } from '@/components/inbox-assist';
import { NativeBackdrop } from '@/components/native-backdrop';
import { InboxPropertyShare } from '@/components/inbox-property-share';
import { LinkedMessage } from '@/components/linked-message';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState, useMemo } from 'react';
import { Alert, FlatList, Linking, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Building2, AlertTriangle, Check, CheckCheck, Clock, FileText, Paperclip, Send, UserRound } from 'lucide-react-native';
import { privateMediaPath, broadcastMediaType, renderTemplate, whatsappComposerMode, whatsappLink, type WaTemplate } from '@brokeriq/shared';
import { readInboxDraft, saveInboxDraft, hasLegacyInboxDraft } from '@/lib/inbox-drafts';
import { hasDelegatedAccess } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { ApiError, api, errorMessage, API_URL, post, uploadUri, captureAccountContext, assertAccountContext } from '@/lib/api';
import { showError } from '@/lib/hooks';
import { useRealtime } from '@/lib/realtime';
import { toast } from '@/lib/toast';
import { fonts, useTheme } from '@/lib/theme';
import { tr } from '@/lib/i18n';
import { Button, Card, ErrorView, Header, IconBtn, Input, Loader, Row, Sheet, Txt } from '@/ui';

export default function WaThread() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <NativeWaThread id={id} />;
}

export function NativeWaThread({ id, embedded = false }: { id: string; embedded?: boolean }) {
  const { c } = useTheme();
  const { user } = useAuth();
  const canSend = !!user && hasDelegatedAccess(user, 'inbox', 'view', 'send');
  const canRead = hasDelegatedAccess(user, 'inbox', 'edit');
  const owner = useRef(captureAccountContext()).current;
  const qc = useQueryClient();
  const q = useInfiniteQuery({
    queryKey: ['wa-thread', id, user?.id],
    initialPageParam: '',
    queryFn: ({ pageParam }) => api<any>(`/whatsapp/conversations/${id}/messages${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ''}`),
    getNextPageParam: (page) => page.nextCursor || undefined,
    refetchInterval: 10_000,
  });
  const thread = useMemo(() => (q.data ? { ...q.data.pages[0], items: [...q.data.pages].reverse().flatMap((page) => page.items) } : undefined), [q.data]);
  const [replyToId, setReplyToId] = useState<string | undefined>();
  const [subject, setSubject] = useState('Property enquiry');
  const [syncing, setSyncing] = useState(false);
  const [syncCursor, setSyncCursor] = useState<string | null>(null);
  const [text, setText] = useState('');
  const legacy = useQuery({ queryKey: ['legacy-inbox-draft', owner.scope, id], queryFn: () => hasLegacyInboxDraft(id, owner) });
  const edited = useRef(false);
  useEffect(() => {
    let cancelled = false;
    edited.current = false;
    setText('');
    setDraftInbound(undefined);
    setSendFailure('');
    readInboxDraft(id, owner)
      .then((draft) => {
        if (!cancelled && !edited.current) {
          assertAccountContext(owner);
          setText(draft);
        }
      })
      .catch(showError);
    return () => {
      cancelled = true;
    };
  }, [id, user?.id]);
  const attempt = useRef<{ text: string; requestId: string; subject?: string; replyToId?: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [attachment, setAttachment] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const attachmentLock = useRef(false);
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  useEffect(() => setAttachment(null), [id]);

  const [tpl, setTpl] = useState(false);
  const [draftInbound, setDraftInbound] = useState<string | null>();
  const [sendFailure, setSendFailure] = useState('');
  const lastInbound = thread?.conversation?.lastInboundAt ?? null;
  const [propertyOpen, setPropertyOpen] = useState(false);
  const list = useRef<FlatList>(null);
  useRealtime<any>('wa:message', (d) => d.conversationId === id && qc.invalidateQueries({ queryKey: ['wa-thread', id] }));
  useRealtime<any>('wa:status', (d) => d.conversationId === id && qc.invalidateQueries({ queryKey: ['wa-thread', id] }));
  useEffect(() => {
    if (canRead && thread?.conversation?.unreadCount)
      post(`/whatsapp/conversations/${id}/read`)
        .then(() => qc.invalidateQueries({ queryKey: ['conversations'] }))
        .catch(() => undefined);
    setTimeout(() => list.current?.scrollToEnd({ animated: true }), 120);
  }, [thread, id, qc, canRead]);
  const send = async (body: Record<string, unknown>, preserveDraft = false) => {
    if (!canSend || sending || (thread?.conversation?.channel === 'WHATSAPP' && thread.conversation.blockedAt)) return false;
    setSending(true);
    try {
      if (['SMS', 'EMAIL'].includes(thread?.conversation?.channel)) {
        const content = String(body.text || '').trim();
        if (!attempt.current) {
          try {
            const stored = JSON.parse(await readInboxDraft(`sms-attempt:${id}`, owner));
            if (
              stored?.text === content &&
              (thread?.conversation?.channel !== 'EMAIL' || (stored?.subject === subject && stored?.replyToId === replyToId)) &&
              typeof stored?.requestId === 'string'
            )
              attempt.current = stored;
          } catch {
            /* Ignore corrupt local drafts. */
          }
        }
        if (
          attempt.current?.text !== content ||
          (thread?.conversation?.channel === 'EMAIL' && (attempt.current?.subject !== subject || attempt.current?.replyToId !== replyToId))
        )
          attempt.current = {
            text: content,
            requestId: Crypto.randomUUID(),
            ...(thread?.conversation?.channel === 'EMAIL' ? { subject, ...(replyToId ? { replyToId } : {}) } : {}),
          };
        await saveInboxDraft(`sms-attempt:${id}`, JSON.stringify(attempt.current), owner);
        await api(thread?.conversation?.channel === 'EMAIL' ? '/messaging/email/send' : '/messaging/sms/send', {
          body: { conversationId: id, ...attempt.current },
          ownerContext: owner,
        });
        attempt.current = null;
        setReplyToId(undefined);
        await saveInboxDraft(`sms-attempt:${id}`, '', owner);
      } else {
        await api('/whatsapp/send', { body: { conversationId: id, ...body }, ownerContext: owner });
        if (body.mediaUrl || (typeof body.text === 'string' && body.text.includes('https://'))) {
          void qc.invalidateQueries({ queryKey: ['lead'] });
          void qc.invalidateQueries({ queryKey: ['leads'] });
          void qc.invalidateQueries({ queryKey: ['kanban'] });
        }
      }
      if (!preserveDraft) {
        await saveInboxDraft(id, '', owner);
        setText('');
      }
      q.refetch();
      return true;
    } catch (e) {
      if (
        e instanceof ApiError &&
        thread?.conversation?.channel === 'WHATSAPP' &&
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
      const { draftUrl } = e instanceof ApiError && e.body.code === 'MESSAGING_FREE_ONLY' ? ((e.body.details ?? {}) as { draftUrl?: string }) : {};
      if (draftUrl?.startsWith('https://wa.me/')) {
        Alert.alert('Free-only messaging', 'Send the saved draft in WhatsApp Business.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open WhatsApp', onPress: () => void Linking.openURL(draftUrl).catch(showError) },
        ]);
      } else showError(e);
      return false;
    } finally {
      setSending(false);
    }
  };
  if (q.isLoading) return <Loader />;
  if (q.isError)
    return (
      <SafeAreaView edges={embedded ? [] : ['top', 'bottom']} style={{ flex: 1, backgroundColor: c.bg }}>
        <ErrorView error={q.error} onRetry={() => q.refetch()} />
      </SafeAreaView>
    );
  const conv = thread!.conversation;
  const email = conv.channel === 'EMAIL';
  const sms = conv.channel === 'SMS';
  const mode = whatsappComposerMode({
    canSend,
    blocked: !!conv.blockedAt,
    phone: conv.contactPhone,
    leadPhone: conv.lead?.phone,
    connected: thread!.connected ?? true,
    windowOpen: !!thread!.windowOpen,
    preferDraft: draftInbound === lastInbound,
  });
  const manualDraft = !sms && !email && mode === 'draft';
  const canCompose = sms || email || mode === 'send' || manualDraft;
  const canTemplate = !sms && !email && canCompose && (thread!.connected ?? true) && !thread!.freeOnly;
  async function chooseAttachment() {
    const files = await DocumentPicker.getDocumentAsync({
      type: ['image/*', 'audio/*', 'video/mp4', 'application/pdf', 'text/plain', 'application/vnd.openxmlformats-officedocument.*'],
    });
    if (!files.canceled) setAttachment(files.assets[0]);
  }
  async function sendAttachment() {
    if (!attachment || attachmentLock.current || mode !== 'send') return;
    attachmentLock.current = true;
    setAttachmentBusy(true);
    try {
      if (!attachment.mimeType) throw new Error('Choose a supported file type');
      const upload = await uploadUri(attachment.uri, 'whatsappattachment', attachment.mimeType);
      assertAccountContext(owner);
      if (await send({ text: text.trim() || undefined, mediaUrl: upload.url, mediaType: broadcastMediaType(attachment.mimeType) })) setAttachment(null);
    } catch (error) {
      showError(error);
    } finally {
      attachmentLock.current = false;
      setAttachmentBusy(false);
    }
  }
  async function openAttachment(uri: string) {
    const path = privateMediaPath(uri, API_URL);
    if (!path || !/^\/media\/f\/(scan|chat|whatsappattachment)\//.test(path)) {
      if (/^https:\/\//.test(uri)) await Linking.openURL(uri);
      return;
    }
    const { bytes, contentType } = await api<{ bytes: Uint8Array; contentType: string }>(path, { responseType: 'file', ownerContext: owner });
    if (!(await Sharing.isAvailableAsync())) throw new Error('This device could not open attachments');
    assertAccountContext(owner);
    const extensions: Record<string, string> = {
      'image/webp': 'webp',
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'video/mp4': 'mp4',
      'video/3gpp': '3gp',
      'audio/mp4': 'm4a',
      'audio/mpeg': 'mp3',
      'audio/ogg': 'ogg',
      'audio/aac': 'aac',
      'audio/amr': 'amr',
      'application/pdf': 'pdf',
      'text/plain': 'txt',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
    };
    const extension = extensions[contentType] ?? 'bin';
    const file = new File(Paths.cache, 'whatsapp-' + Crypto.randomUUID() + '.' + extension);
    try {
      file.write(bytes);
      await Sharing.shareAsync(file.uri, { mimeType: contentType || 'application/octet-stream' });
    } finally {
      if (file.exists) file.delete();
    }
  }
  async function openDraft() {
    if (!manualDraft || sending) return;
    try {
      assertAccountContext(owner);
    } catch (error) {
      showError(error);
      return;
    }
    try {
      await Linking.openURL(whatsappLink(conv.contactPhone, text.trim()));
    } catch {
      Alert.alert('Could not open WhatsApp', 'Open WhatsApp Business or WhatsApp on your device. Your draft is still here.', [
        { text: 'Close', style: 'cancel' },
        ...(text.trim()
          ? [
              {
                text: 'Copy draft',
                onPress: () => {
                  try {
                    assertAccountContext(owner);
                    void Clipboard.setStringAsync(text)
                      .then(() => toast.success('Draft copied'))
                      .catch(showError);
                  } catch (error) {
                    showError(error);
                  }
                },
              },
            ]
          : []),
      ]);
    }
  }
  return (
    <SafeAreaView edges={embedded ? [] : ['top', 'bottom']} style={{ flex: 1, backgroundColor: c.bg }}>
      <NativeBackdrop />
      <Header
        back={!embedded}
        title={conv.contactName || conv.contactPhone}
        subtitle={conv.contactPhone}
        right={
          conv.leadId ? (
            <IconBtn onPress={() => router.push(`/lead/${conv.leadId}`)}>
              <UserRound size={20} color={c.brand} />
            </IconBtn>
          ) : undefined
        }
      />
      {email && (
        <View style={{ padding: 12, gap: 8 }}>
          <Input label="Email subject" value={subject} onChangeText={setSubject} maxLength={200} />
          <Button
            title={syncCursor ? 'अगली emails sync करें' : 'Client emails sync करें'}
            variant="secondary"
            loading={syncing}
            onPress={async () => {
              setSyncing(true);
              try {
                const result = await post<any>(`/messaging/email/${id}/sync`, { ...(syncCursor ? { cursor: syncCursor } : {}) });
                setSyncCursor(result.nextCursor);
                await q.refetch();
              } catch (error) {
                showError(error);
              } finally {
                setSyncing(false);
              }
            }}
          />
        </View>
      )}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={'padding'}>
        {q.hasNextPage && <Button title="पुराने संदेश लोड करें" variant="secondary" loading={q.isFetchingNextPage} onPress={() => q.fetchNextPage()} />}
        <FlatList
          ref={list}
          data={thread!.items}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: 14, gap: 6 }}
          ListEmptyComponent={
            !email && !sms ? (
              <Txt v="small" color="muted" style={{ textAlign: 'center', paddingVertical: 16 }}>
                No messages yet
              </Txt>
            ) : undefined
          }
          renderItem={({ item: m }) => {
            const out = m.direction === 'OUTBOUND';
            const body = inboxMessageBody(m.body, m.type, !!m.mediaUrl);
            const Tick =
              m.status === 'READ'
                ? CheckCheck
                : m.status === 'DELIVERED'
                  ? CheckCheck
                  : m.status === 'SENT'
                    ? Check
                    : m.status === 'FAILED'
                      ? AlertTriangle
                      : Clock;
            return (
              <Animated.View entering={FadeInUp.duration(220)} style={{ alignItems: out ? 'flex-end' : 'flex-start' }}>
                <View
                  style={{
                    maxWidth: '82%',
                    padding: 10,
                    paddingHorizontal: 13,
                    borderRadius: 18,
                    borderBottomRightRadius: out ? 5 : 18,
                    borderBottomLeftRadius: out ? 18 : 5,
                    backgroundColor: out ? '#059669' : c.surface,
                    borderWidth: out ? 0 : 1,
                    borderColor: c.line,
                  }}
                >
                  {!sms && !email && m.mediaUrl && (
                    <InboxMessageMedia uri={m.mediaUrl} type={m.type} outgoing={out} onOpen={() => void openAttachment(m.mediaUrl).catch(showError)} />
                  )}
                  {!!m.templateName && (
                    <Txt v="caption" color={out ? 'rgba(255,255,255,0.7)' : 'subtle'}>
                      📄 {m.templateName}
                    </Txt>
                  )}
                  {body && (
                    <Txt color={out ? 'white' : 'fg'}>
                      <LinkedMessage text={body} />
                    </Txt>
                  )}
                  <Row gap={4} style={{ alignSelf: 'flex-end', marginTop: 2 }}>
                    <Txt v="caption" color={out ? 'rgba(255,255,255,0.7)' : 'subtle'}>
                      {new Date(m.createdAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}
                    </Txt>
                    {out && <Tick size={13} color={m.status === 'READ' ? '#7DD3FC' : m.status === 'FAILED' ? '#FECACA' : 'rgba(255,255,255,0.8)'} />}
                  </Row>
                  {email && (
                    <Button
                      title="Reply"
                      size="sm"
                      variant="secondary"
                      onPress={() => {
                        setReplyToId(m.id);
                        setSubject(/^Re:/i.test(m.meta?.subject || '') ? m.meta.subject : `Re: ${m.meta?.subject || 'Property enquiry'}`);
                      }}
                    />
                  )}
                  {!!m.error && (
                    <Txt v="caption" color="#FECACA">
                      {m.error}
                    </Txt>
                  )}
                </View>
              </Animated.View>
            );
          }}
        />
        {sms && (
          <Txt v="caption" color="muted" style={{ paddingHorizontal: 14 }}>
            SMS business SIM से जाएगा। Queue में पहुँचना delivery नहीं है; अनिश्चित स्थिति में फिर न भेजें।
          </Txt>
        )}
        {!sms && !email && mode !== 'send' && (
          <Row style={{ gap: 8, paddingHorizontal: 14, paddingVertical: 6, flexWrap: sendFailure ? 'wrap' : 'nowrap' }}>
            <Txt v="caption" color="muted" style={{ flex: 1, ...(sendFailure ? { flexBasis: '100%' as const } : {}) }}>
              {manualDraft
                ? sendFailure || 'Write here or continue in WhatsApp. Your draft stays in BrokerIQ.'
                : conv.blockedAt
                  ? 'This conversation is blocked.'
                  : mode === 'read-only'
                    ? 'You can view this conversation.'
                    : 'Review the contact’s phone number to continue in WhatsApp.'}
            </Txt>
            {manualDraft && !!sendFailure && (
              <Button
                title="Retry in app"
                size="sm"
                variant="secondary"
                disabled={sending}
                onPress={() => {
                  setDraftInbound(undefined);
                  setSendFailure('');
                  void q.refetch();
                }}
              />
            )}
            {manualDraft && <Button title="Open WhatsApp" size="sm" variant="whatsapp" disabled={sending} onPress={() => void openDraft()} />}
          </Row>
        )}
        {canSend && canCompose && !sms && !email && (
          <InboxQuickReplies
            onSelect={(reply) => {
              edited.current = true;
              const next = text ? text + ' ' + reply : reply;
              setText(next);
              saveInboxDraft(id, next, owner).catch(showError);
            }}
          />
        )}
        <NativeInboxAssist
          key={id}
          id={id}
          text={text}
          onChange={(value) => {
            edited.current = true;
            setText(value);
            saveInboxDraft(id, value, owner).catch(showError);
          }}
          disabled={!canSend || !canCompose || sending}
          leadId={conv.lead?.id}
        />
        {attachment && (
          <Row style={{ paddingHorizontal: 14, justifyContent: 'space-between' }}>
            <Txt numberOfLines={1} style={{ flex: 1 }}>
              {attachment.name}
            </Txt>
            <Button title="Remove" size="sm" variant="ghost" disabled={attachmentBusy} onPress={() => setAttachment(null)} />
          </Row>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 10, borderTopWidth: 1, borderColor: c.line, backgroundColor: c.surface }}>
          <IconBtn accessibilityLabel="Share property" disabled={!canSend || !canCompose} onPress={() => setPropertyOpen(true)}>
            <Building2 size={21} color={c.muted} />
          </IconBtn>
          {!sms && !email && mode === 'send' && (
            <IconBtn accessibilityLabel="Attach file" disabled={!canSend || attachmentBusy || sending} onPress={() => void chooseAttachment().catch(showError)}>
              <Paperclip size={21} color={c.muted} />
            </IconBtn>
          )}
          {!sms && !email && (
            <IconBtn accessibilityLabel="Templates" disabled={!canTemplate} onPress={() => setTpl(true)}>
              <FileText size={21} color={c.muted} />
            </IconBtn>
          )}
          {legacy.data && (
            <Txt v="caption" color="muted">
              An older message draft is preserved. Its firm and role need review before it can be restored; this composer creates a separate draft.
            </Txt>
          )}
          <TextInput
            value={text}
            onChangeText={(value) => {
              edited.current = true;
              setText(value);
              saveInboxDraft(id, value, owner).catch(showError);
            }}
            editable={canSend && canCompose && !sending}
            placeholder={tr(canCompose ? 'Message…' : canTemplate ? 'Choose an approved template' : 'Message unavailable')}
            placeholderTextColor={c.subtle}
            maxLength={sms ? 1600 : email ? 20_000 : undefined}
            multiline
            style={{
              flex: 1,
              maxHeight: 120,
              minHeight: 44,
              borderRadius: 22,
              backgroundColor: c.surface2,
              paddingHorizontal: 16,
              paddingVertical: 11,
              color: c.fg,
              fontFamily: fonts.body,
              fontSize: 15,
            }}
          />
          <IconBtn
            accessibilityLabel={manualDraft ? 'Open WhatsApp draft' : 'Send in BrokerIQ'}
            disabled={!canSend || !canCompose || sending || attachmentBusy || (!text.trim() && !(attachment && mode === 'send'))}
            onPress={() => (manualDraft ? void openDraft() : attachment ? void sendAttachment() : void send({ text }))}
            style={{ backgroundColor: '#25D366', width: 46, height: 46, borderRadius: 23, opacity: !canCompose || sending || !text.trim() ? 0.5 : 1 }}
          >
            <Send size={19} color="#fff" />
          </IconBtn>
        </View>
        <Sheet full fillContent open={propertyOpen && canSend && canCompose} onClose={() => setPropertyOpen(false)} title="Share property">
          {propertyOpen && (
            <InboxPropertyShare
              onClientLink={(ids) => {
                setPropertyOpen(false);
                router.push({ pathname: '/inventory-client-links', params: { ids: ids.join(',') } });
              }}
              conversationId={id}
              draftPrefix={text}
              messageLimit={sms ? 1600 : email ? 20000 : 4096}
              onSend={mode === 'send' ? (text) => send({ text }, true) : undefined}
              onDraft={(draft) => {
                edited.current = true;
                setText(draft);
                saveInboxDraft(id, draft, owner).catch(showError);
                setPropertyOpen(false);
                if (!sms && !email) toast.success(manualDraft ? 'Property added to the WhatsApp draft' : 'Property ready to send in BrokerIQ');
              }}
            />
          )}
        </Sheet>
      </KeyboardAvoidingView>
      <TemplateSheet
        open={tpl && canTemplate}
        onClose={() => setTpl(false)}
        name={conv.contactName}
        onSend={async (b) => (await send(b)) && (setTpl(false), toast.success('Template भेजा गया'))}
      />
    </SafeAreaView>
  );
}

function TemplateSheet({
  open,
  onClose,
  onSend,
  name,
}: {
  open: boolean;
  onClose: () => void;
  onSend: (b: Record<string, unknown>) => void;
  name?: string | null;
}) {
  const { c } = useTheme();
  const q = useQuery({ queryKey: ['wa-templates'], queryFn: () => api<WaTemplate[]>('/whatsapp/templates'), enabled: open });
  const [sel, setSel] = useState<any>(null);
  const [params, setParams] = useState<string[]>([]);
  const approved = (q.data ?? []).filter((t) => !t.status || t.status === 'APPROVED');
  const pick = (t: any) => {
    setSel(t);
    const n = new Set(String(t.body ?? '').match(/\{\{\d+\}\}/g) ?? []).size;
    setParams(Array.from({ length: n }, (_, i) => (i === 0 && name ? name : '')));
  };
  return (
    <Sheet open={open} onClose={onClose} title="WhatsApp template">
      {!approved.length && (
        <Txt v="small" color="muted">
          कोई approved template नहीं। Meta WhatsApp Manager में template बनाकर approve करवाएँ, फिर web CRM → Inbox → “Meta से sync” करें।
        </Txt>
      )}
      {approved.map((t) => (
        <Card key={t.id} onPress={() => pick(t)} style={{ padding: 12, borderColor: sel?.id === t.id ? c.brand : c.line }}>
          <Txt v="bodyStrong">{t.name}</Txt>
          <Txt v="caption" color="muted" numberOfLines={2}>
            {t.body}
          </Txt>
        </Card>
      ))}
      {sel && (
        <>
          <Card style={{ padding: 12, backgroundColor: `${c.success}14` }}>
            <Txt v="small">{renderTemplate(sel.body ?? '', Object.fromEntries(params.map((p, i) => [String(i + 1), p || `{{${i + 1}}}`])))}</Txt>
          </Card>
          {params.map((p, i) => (
            <Input key={i} value={p} onChangeText={(v) => setParams((ps) => ps.map((x, j) => (j === i ? v : x)))} placeholder={`Variable {{${i + 1}}}`} />
          ))}
          <Button
            title="Send template"
            variant="whatsapp"
            disabled={params.some((p) => !p.trim())}
            onPress={() => onSend({ templateName: sel.name, templateLanguage: sel.language, templateParams: params })}
          />
        </>
      )}
    </Sheet>
  );
}
