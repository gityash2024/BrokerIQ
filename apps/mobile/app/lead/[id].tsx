import { NativeBackdrop } from '@/components/native-backdrop';
import { formatUiDateTime, type ComparisonRecord } from '@brokeriq/shared';
import { leadDialUrl } from '@brokeriq/shared';
import { NativeConnectLeadActivity } from '@/launch/connect-profile';
import { useFlag, useConfig } from '@/lib/config';
import { goBack } from '@/lib/navigation';
import { openLeadInbox } from '@/lib/inbox-composer';
import { DateTimeField } from '@/components/date-time-field';
import { submitTask } from '@/launch/drafts';
import { VisitItinerary, VisitShortlist } from '@/components/visit-properties';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Alert, AppState, FlatList, Linking, Share, View } from 'react-native';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlarmClock,
  CalendarPlus,
  Check,
  ChevronLeft,
  Handshake,
  Mail,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  PhoneCall,
  Send,
  Share2,
  Sparkles,
  StickyNote,
  Trash2,
  MoreHorizontal,
} from 'lucide-react-native';
import {
  LEAD_STAGES,
  leadActivityContext,
  type LeadActivityContext,
  leadContactChanges,
  leadContactDraft,
  type LeadContactInput,
  visitShortlistedIds,
  LEAD_STAGE_COLORS,
  LEAD_STAGE_LABELS,
  formatPriceShort,
  timeAgo,
  moduleAllowed,
  type LeadStage,
} from '@brokeriq/shared';
import { api, del, patch, post } from '@/lib/api';
import { hasDelegatedAccess } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { showError, useApiMutation } from '@/lib/hooks';
import { reconcileLocalReminders } from '@/lib/push';
import { timePresets } from '@/lib/time';
import { toast } from '@/lib/toast';
import { useTheme } from '@/lib/theme';
import { SourceBadge, StageBadge, TempBadge, useAssignees } from '@/components/crm';
import { ListingRow } from '@/components/listing';
import { Avatar, Badge, Button, Card, Chip, ErrorView, IconBtn, Input, Loader, PressableScale, Row, Segmented, Sheet, Txt } from '@/ui';
import { NotificationBell } from '@/components/notification-bell';

import { futureConnectDate, type ConnectActionDraft } from '@brokeriq/shared';

const compactAction = { flex: 1, minWidth: 44, paddingHorizontal: 0 };

const OUTCOMES = [
  ['CONNECTED', '✅ Connected'],
  ['NO_ANSWER', '📵 No answer'],
  ['BUSY', '⏳ Busy'],
  ['CALLBACK', '🔁 Callback'],
  ['SWITCHED_OFF', '📴 Switched off'],
  ['WRONG_NUMBER', '❌ Wrong number'],
];

export default function LeadDetail() {
  const { id, tab: initialTab } = useLocalSearchParams<{ id: string; tab?: string }>();
  const { c } = useTheme();
  const { isBrokerAdmin, user } = useAuth();
  const config = useConfig();
  const policyRole = user?.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : (user?.role ?? '');
  const canMatch = moduleAllowed(config.modules, 'inventory', policyRole) && hasDelegatedAccess(user, 'inventory', 'view');
  const canEdit = hasDelegatedAccess(user, 'leads', 'edit');
  const delegated = user?.role === 'SUB_BROKER_ADMIN';
  const canEditContact = isBrokerAdmin || (delegated && hasDelegatedAccess(user, 'leads', 'view', 'edit'));
  const canDelete = isBrokerAdmin || (delegated && hasDelegatedAccess(user, 'leads', 'view', 'delete'));
  const canCreateTask = hasDelegatedAccess(user, 'leads', 'create');
  const canSharePhotos = canMatch && moduleAllowed(config.modules, 'inbox', policyRole) && hasDelegatedAccess(user, 'inbox', 'view', 'edit', 'send');
  const assistantOn = moduleAllowed(config.modules, 'assistant', user?.role ?? '');
  const dealsOn =
    moduleAllowed(config.modules, 'deals', user?.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : (user?.role ?? '')) &&
    hasDelegatedAccess(user, 'deals', 'view');
  const qc = useQueryClient();
  const canAssign = isBrokerAdmin || (user?.role === 'SUB_BROKER_ADMIN' && hasDelegatedAccess(user, 'leads', 'assign'));
  const team = useAssignees();
  const q = useQuery({ queryKey: ['lead', id], queryFn: () => api<any>(`/leads/${id}`) });
  const [tab, setTab] = useState<'timeline' | 'shortlist' | 'tasks' | 'matches' | 'ai'>(
    initialTab === 'shortlist' ? 'shortlist' : initialTab === 'tasks' ? 'tasks' : 'timeline',
  );
  const [stageOpen, setStageOpen] = useState(false);
  const [assigneeOpen, setAssigneeOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [activityPreview, setActivityPreview] = useState<any>(null);
  const [taskFocus, setTaskFocus] = useState<Extract<LeadActivityContext, { kind: 'follow-ups' | 'visits' }> | null>(null);
  const scroll = useRef<ScrollView>(null);
  const contentOffset = useRef(0);
  useEffect(() => {
    setTaskFocus(null);
    setActivityPreview(null);
  }, [id]);
  function openActivity(activity: any) {
    const target = leadActivityContext(activity);
    if (!target) return;
    if (target.kind === 'follow-ups' || target.kind === 'visits') {
      setTaskFocus(target);
      setTab('tasks');
      requestAnimationFrame(() => scroll.current?.scrollTo({ y: contentOffset.current, animated: false }));
    } else setActivityPreview(activity);
  }
  const [sheet, setSheet] = useState<null | 'note' | 'call' | 'followup' | 'lost' | 'not_interested' | 'deal' | 'editContact'>(null);
  const [advanceFollowUpStage, setAdvanceFollowUpStage] = useState(false);
  const [connectDraft, setConnectDraft] = useState<ConnectActionDraft | null>(null);
  function draftConnectAction(action: ConnectActionDraft) {
    if (action.kind === 'SITE_VISIT') {
      const at = futureConnectDate(action.at);
      router.push({ pathname: '/schedule-visit', params: { id, ...(at ? { when: at.toISOString() } : {}) } });
      return;
    }
    setAdvanceFollowUpStage(false);
    setConnectDraft(action);
    setSheet('followup');
  }
  const openFollowUpStage = () => {
    setAdvanceFollowUpStage(true);
    setSheet('followup');
  };
  const callPending = useRef(false);
  const refresh = () => {
    q.refetch();
    qc.invalidateQueries({ queryKey: ['leads'] });
    qc.invalidateQueries({ queryKey: ['kanban'] });
    qc.invalidateQueries({ queryKey: ['broker-dashboard'] });
    qc.invalidateQueries({ queryKey: ['agent-assignments'] });
    qc.invalidateQueries({ queryKey: ['agent-assignment-records'] });
  };
  // After a call, when the broker returns to the app, prompt to log the outcome.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && callPending.current) {
        callPending.current = false;
        setTimeout(() => setSheet('call'), 400);
      }
    });
    return () => sub.remove();
  }, []);
  const stage = useApiMutation((b: { stage: string; lostReason?: string }) => patch(`/leads/${id}/stage`, b), { success: 'Stage updated', onSuccess: refresh });
  const assign = useApiMutation((userId: string | null) => patch(`/leads/${id}/assign`, { assignedToId: userId }), { success: 'Assigned', onSuccess: refresh });

  const acceptAssignment = useApiMutation((assignmentId: string | null) => post(`/leads/${id}/assignment/accept`, { assignmentId }), {
    success: 'Lead accepted',
    onSuccess: refresh,
  });

  const declineAssignment = useApiMutation((assignmentId: string | null) => post(`/leads/${id}/assignment/decline`, { assignmentId }), {
    success: 'Lead declined',
    onSuccess: () => {
      goBack('/(broker)/leads');
      refresh();
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
  const remove = useApiMutation(() => del(`/leads/${id}`), {
    success: 'Lead हटाई',
    invalidate: [['leads'], ['kanban'], ['broker-dashboard'], ['agent-assignments'], ['agent-assignment-records']],
    onSuccess: () => goBack('/(broker)/leads'),
  });

  if (q.isLoading) return <Loader />;
  if (q.isError)
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
        <ErrorView error={q.error} onRetry={() => q.refetch()} />
      </SafeAreaView>
    );
  const l = q.data;
  const dialUrl = leadDialUrl(l.phone);
  const call = () => {
    if (!dialUrl) return;
    callPending.current = true;
    Linking.openURL(dialUrl).catch((error) => {
      callPending.current = false;
      showError(error);
    });
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: c.bg }}>
      <NativeBackdrop />
      <Row style={{ paddingHorizontal: 12, paddingVertical: 6 }}>
        <IconBtn accessibilityLabel="Back" onPress={() => goBack('/(broker)/leads')}>
          <ChevronLeft size={24} color={c.fg} />
        </IconBtn>
        <View style={{ flex: 1 }} />
        <NotificationBell />
        {canEditContact && (
          <IconBtn accessibilityLabel="Edit lead" onPress={() => setSheet('editContact')}>
            <Pencil size={20} color={c.fg} />
          </IconBtn>
        )}
        <IconBtn
          access={canDelete}
          disabled={remove.isPending}
          accessibilityLabel="Delete lead"
          onPress={() =>
            Alert.alert('Delete lead?', 'Remove this lead from the active list?', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Delete', style: 'destructive', onPress: () => remove.mutate(undefined) },
            ])
          }
        >
          <Trash2 size={20} color={c.danger} />
        </IconBtn>
      </Row>
      <ScrollView ref={scroll} contentContainerStyle={{ paddingBottom: 110 }} stickyHeaderIndices={[1]} showsVerticalScrollIndicator={false}>
        <Animated.View entering={FadeIn} style={{ paddingHorizontal: 16, gap: 10 }}>
          {!!l.assignedTo && (
            <Card style={{ padding: 12, gap: 8 }}>
              <Txt v="small">{l.assignmentAcceptedAt ? `Accepted by ${l.assignedTo.name}` : `Awaiting acceptance from ${l.assignedTo.name}`}</Txt>
              {l.assignedTo.id === user?.id && !l.assignmentAcceptedAt && (
                <Row wrap gap={8}>
                  <Button
                    title="Accept assigned lead"
                    disabled={declineAssignment.isPending}
                    loading={acceptAssignment.isPending}
                    onPress={() => acceptAssignment.mutate(l.assignmentId ?? null)}
                  />
                  <Button
                    title="Decline lead"
                    variant="secondary"
                    disabled={acceptAssignment.isPending}
                    loading={declineAssignment.isPending}
                    onPress={() =>
                      Alert.alert('Decline lead?', 'The broker can assign this lead to another team member.', [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Decline', onPress: () => declineAssignment.mutate(l.assignmentId ?? null) },
                      ])
                    }
                  />
                </Row>
              )}
            </Card>
          )}
          <Row gap={12}>
            <Avatar name={l.name} size={60} />
            <View style={{ flex: 1, gap: 3 }}>
              <Txt v="h2">{l.name || 'Unknown'}</Txt>
              {l.reference && (
                <Txt v="caption" color="muted" selectable>
                  {l.reference}
                </Txt>
              )}
              <Txt color="muted">
                {l.phone}
                {l.email ? ` · ${l.email}` : ''}
              </Txt>
              <Row wrap gap={6}>
                <SourceBadge source={l.source} />
                <TempBadge t={l.temperature} />
                {!!l.scoredAt && <Badge label={`Score ${l.score}`} color={c.brand} />}
              </Row>
              {!!l.scoreReasons?.length && (
                <Txt v="caption" color="muted" numberOfLines={2}>
                  {l.scoreReasons.join(' · ')}
                </Txt>
              )}
            </View>
          </Row>
          <Row gap={8} wrap>
            <Button accessibilityLabel="Call" icon={<Phone size={20} color="#fff" />} style={compactAction} onPress={call} disabled={!dialUrl} />
            <Button
              accessibilityLabel="WhatsApp"
              variant="whatsapp"
              icon={<MessageCircle size={20} color="#fff" />}
              style={compactAction}
              onPress={() => openLeadInbox(l.id)}
            />
            <Button
              accessibilityLabel="SMS"
              variant="secondary"
              icon={<MessageSquare size={20} color={c.fg} />}
              style={compactAction}
              onPress={() => openLeadInbox(l.id, undefined, 'SMS')}
            />
            <Button
              accessibilityLabel="Email"
              variant="secondary"
              icon={<Mail size={20} color={c.fg} />}
              style={compactAction}
              onPress={() => openLeadInbox(l.id, undefined, 'EMAIL')}
            />
            <IconBtn accessibilityLabel="More lead actions" onPress={() => setActionsOpen(true)}>
              <MoreHorizontal size={20} color={c.fg} />
            </IconBtn>
          </Row>
          {!!l.listing && (
            <Txt v="small" color="muted">
              Enquiry for:{' '}
              <Txt v="small" color="brand" onPress={() => router.push(`/property/${l.listing.slug}`)}>
                {l.listing.title}
              </Txt>
            </Txt>
          )}
          {!!l.sourceDetail && (
            <Txt v="caption" color="subtle">
              {l.sourceDetail}
            </Txt>
          )}
          <Row gap={8}>
            <Button
              title={`Stage · ${LEAD_STAGE_LABELS[l.stage as LeadStage]}`}
              variant="secondary"
              size="sm"
              style={{ flex: 1 }}
              onPress={() => setStageOpen(true)}
            />
            <Button
              title={`Assigned · ${l.assignedTo?.name || 'Unassigned'}`}
              variant="secondary"
              size="sm"
              style={{ flex: 1 }}
              onPress={() => setAssigneeOpen(true)}
            />
          </Row>
        </Animated.View>
        <View style={{ backgroundColor: c.bg, paddingHorizontal: 16, paddingVertical: 10 }}>
          <Segmented
            value={tab}
            onChange={(next) => {
              setTaskFocus(null);
              setTab(next);
            }}
            options={[
              { value: 'timeline', label: 'Timeline' },
              { value: 'tasks', label: 'Tasks', count: l.followUps.filter((f: any) => f.status === 'PENDING').length || undefined },
              { value: 'shortlist' as const, label: 'Shortlisted' },
              ...(assistantOn ? [{ value: 'ai' as const, label: '✨ AI' }] : []),
            ]}
          />
        </View>
        <View
          onLayout={(event) => {
            contentOffset.current = event.nativeEvent.layout.y;
          }}
          style={{ paddingHorizontal: 16, gap: 10 }}
        >
          {tab === 'shortlist' && <VisitShortlist visits={l.visits} canEdit={canEdit} onChange={refresh} />}
          {tab === 'timeline' && (
            <>
              {config.flags?.connect_enabled && hasDelegatedAccess(user, 'automation', 'view') && (
                <NativeConnectLeadActivity leadId={l.id} enabled draftAction={canCreateTask ? draftConnectAction : undefined} />
              )}
              <Row gap={8}>
                <Button
                  accessibilityLabel="Note"
                  size="sm"
                  variant="secondary"
                  icon={<StickyNote size={19} color={c.fg} />}
                  onPress={() => setSheet('note')}
                  style={compactAction}
                />
                <Button
                  accessibilityLabel="Call log"
                  size="sm"
                  variant="secondary"
                  icon={<PhoneCall size={19} color={c.fg} />}
                  onPress={() => setSheet('call')}
                  style={compactAction}
                />
                <Button
                  accessibilityLabel="Follow-up"
                  size="sm"
                  variant="secondary"
                  icon={<AlarmClock size={19} color={c.fg} />}
                  disabled={!canCreateTask}
                  onPress={() => setSheet('followup')}
                  style={compactAction}
                />
              </Row>
              {!!l.notes && (
                <Card style={{ padding: 12 }}>
                  <Txt v="small">{l.notes}</Txt>
                </Card>
              )}
              {l.activities.map((a: any, i: number) => (
                <Animated.View key={a.id} entering={FadeInDown.delay(Math.min(i, 10) * 30)} style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ alignItems: 'center' }}>
                    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.brand, marginTop: 6 }} />
                    {i < l.activities.length - 1 && <View style={{ flex: 1, width: 2, backgroundColor: c.line }} />}
                  </View>
                  <Card onPress={leadActivityContext(a) ? () => openActivity(a) : undefined} style={{ flex: 1, padding: 12, gap: 2, marginBottom: 4 }}>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <Txt v="caption" color="brand">
                        {a.type.replace(/_/g, ' ')}
                        {a.callOutcome ? ` · ${a.callOutcome.replace(/_/g, ' ')}` : ''}
                      </Txt>
                      <Txt v="caption" color="subtle">
                        {timeAgo(a.createdAt)}
                      </Txt>
                    </Row>
                    {!!a.content && <Txt v="small">{a.content}</Txt>}
                    {!!a.user?.name && (
                      <Txt v="caption" color="subtle">
                        — {a.user.name}
                      </Txt>
                    )}
                  </Card>
                </Animated.View>
              ))}
            </>
          )}
          {tab === 'tasks' && (
            <Tasks
              lead={l}
              focus={taskFocus}
              onClearFocus={() => setTaskFocus(null)}
              onChange={refresh}
              openSheet={setSheet}
              canCreate={canCreateTask}
              canEdit={canEdit}
            />
          )}
          {tab === 'matches' && canMatch && <Matches lead={l} onShared={refresh} />}
          {tab === 'ai' && assistantOn && <Ai lead={l} onDone={refresh} />}
        </View>
      </ScrollView>

      <Sheet open={!!activityPreview} onClose={() => setActivityPreview(null)} title="Lead activity">
        <Txt v="bodyStrong">{activityPreview?.type?.replace(/_/g, ' ')}</Txt>
        {!!activityPreview?.content && <Txt>{activityPreview.content}</Txt>}
        {!!activityPreview?.createdAt && <Txt color="muted">{formatUiDateTime(new Date(activityPreview.createdAt))}</Txt>}
        {!!activityPreview?.user?.name && <Txt color="muted">{activityPreview.user.name}</Txt>}
        {activityPreview?.type === 'STAGE_CHANGE' && canEdit && (
          <Button
            title="Review current stage"
            variant="secondary"
            onPress={() => {
              setActivityPreview(null);
              setStageOpen(true);
            }}
          />
        )}
        {activityPreview?.type === 'ASSIGNMENT' && canAssign && (
          <Button
            title="Review current assignment"
            variant="secondary"
            onPress={() => {
              setActivityPreview(null);
              setAssigneeOpen(true);
            }}
          />
        )}
      </Sheet>
      <Sheet open={stageOpen} onClose={() => setStageOpen(false)} title="Lead stage">
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 4 }}>
          {LEAD_STAGES.map((s) => {
            const enabled =
              (canEdit || s === 'SHORTLISTED') && !stage.isPending && (s !== 'FOLLOW_UP' || canCreateTask) && (s !== 'PHOTOS_SHARED' || canSharePhotos);
            const on = l.stage === s;
            const col = LEAD_STAGE_COLORS[s as LeadStage];
            return (
              <Fragment key={s}>
                {s === 'SITE_VISIT' && (
                  <Button
                    access={canSharePhotos}
                    title="Share photos"
                    size="sm"
                    variant="secondary"
                    onPress={() => {
                      setStageOpen(false);
                      router.push({ pathname: '/lead-share-photos', params: { id: l.id } });
                    }}
                  />
                )}
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={LEAD_STAGE_LABELS[s as LeadStage]}
                  accessibilityState={{ selected: on, disabled: !enabled }}
                  onPress={
                    enabled
                      ? () => {
                          setStageOpen(false);
                          if (s === 'FOLLOW_UP') openFollowUpStage();
                          else if (s === 'PHOTOS_SHARED') router.push({ pathname: '/lead-share-photos', params: { id: l.id } });
                          else if (s === 'SHORTLISTED') setTab('shortlist');
                          else if (s === 'SITE_VISIT' && canCreateTask) router.push({ pathname: '/schedule-visit', params: { id: l.id } });
                          else if (s === 'LOST') setSheet('lost');
                          else if (s === 'NOT_INTERESTED') setSheet('not_interested');
                          else stage.mutate({ stage: s });
                        }
                      : undefined
                  }
                  style={{ paddingHorizontal: 12, minHeight: 48, borderRadius: 8, justifyContent: 'center', backgroundColor: on ? col : `${col}18` }}
                >
                  <Txt v="caption" color={on ? 'white' : col} style={{ fontSize: 12 }}>
                    {LEAD_STAGE_LABELS[s as LeadStage]}
                  </Txt>
                </PressableScale>
                {s === 'FOLLOW_UP' && (
                  <Button
                    access={canCreateTask}
                    title="Schedule follow-up"
                    size="sm"
                    variant="secondary"
                    onPress={() => {
                      setStageOpen(false);
                      if (canEdit) openFollowUpStage();
                      else setSheet('followup');
                    }}
                  />
                )}
              </Fragment>
            );
          })}
        </ScrollView>
      </Sheet>
      <Sheet open={assigneeOpen} onClose={() => setAssigneeOpen(false)} title="Assign lead">
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          <Txt v="caption" color="subtle" style={{ alignSelf: 'center' }}>
            Assign:
          </Txt>
          {canAssign && (
            <Chip
              label="Unassigned"
              active={!l.assignedTo}
              onPress={() => {
                setAssigneeOpen(false);
                assign.mutate(null);
              }}
            />
          )}
          {!canAssign && !(team.data?.members ?? []).length && <Chip access={false} label="Assign lead" />}
          {(team.data?.members ?? [])
            .filter((m: any) => !m.status || m.status === 'ACTIVE')
            .map((m: any) => (
              <Chip
                access={canAssign}
                key={m.id}
                label={m.name.split(' ')[0]}
                active={l.assignedTo?.id === m.id}
                onPress={() => {
                  setAssigneeOpen(false);
                  assign.mutate(m.id);
                }}
              />
            ))}
        </ScrollView>
      </Sheet>
      <Sheet open={actionsOpen} onClose={() => setActionsOpen(false)} title="Lead actions">
        <Button
          title="Click-to-call (Exotel) — recording lead में save"
          size="sm"
          variant="secondary"
          icon={<PhoneCall size={15} color={c.fg} />}
          onPress={() =>
            post(`/leads/${id}/call`)
              .then(() => (toast.success('Call लग रही है — पहले आपका phone बजेगा'), refresh()))
              .catch(showError)
          }
        />
        <Button
          title="Requirements & matching"
          variant="secondary"
          size="sm"
          onPress={() => {
            setActionsOpen(false);
            router.push({ pathname: '/requirements', params: { leadId: id } });
          }}
        />
      </Sheet>
      {canEditContact && sheet === 'editContact' && <EditLeadContact lead={l} onClose={() => setSheet(null)} onDone={refresh} />}
      <NoteSheet open={sheet === 'note'} onClose={() => setSheet(null)} leadId={id} onDone={refresh} />
      <CallSheet open={sheet === 'call'} onClose={() => setSheet(null)} lead={l} onDone={refresh} onFollowUp={() => setSheet('followup')} />
      <FollowUpSheet
        key={connectDraft ? 'connect-draft' : 'follow-up'}
        draft={connectDraft}
        open={canCreateTask && sheet === 'followup'}
        advanceStage={advanceFollowUpStage}
        onClose={() => {
          setAdvanceFollowUpStage(false);
          setConnectDraft(null);
          setSheet(null);
        }}
        lead={l}
        onDone={refresh}
      />
      <LostSheet
        open={sheet === 'lost'}
        onClose={() => setSheet(null)}
        onSave={(reason) => (stage.mutate({ stage: 'LOST', lostReason: reason }), setSheet(null))}
      />
      <NotInterestedSheet
        open={sheet === 'not_interested'}
        onClose={() => setSheet(null)}
        onSave={(reason) => (stage.mutate({ stage: 'NOT_INTERESTED', lostReason: reason || undefined }), setSheet(null))}
      />
      {dealsOn && <DealSheet open={sheet === 'deal'} onClose={() => setSheet(null)} lead={l} onDone={refresh} />}
    </SafeAreaView>
  );
}

function EditLeadContact({ lead, onClose, onDone }: { lead: LeadContactInput & { id: string }; onClose: () => void; onDone: () => void }) {
  const [original] = useState(() => leadContactDraft(lead));
  const [draft, setDraft] = useState(original);
  const changes = leadContactChanges(original, draft);
  const changed = changes.success && Object.keys(changes.data).length > 0;
  const save = useApiMutation((value: LeadContactInput) => patch(`/leads/${lead.id}`, value), {
    success: 'Lead updated',
    onSuccess: onDone,
  });
  return (
    <Sheet
      open
      title="Edit lead"
      onClose={() => {
        if (!save.isPending) onClose();
      }}
    >
      <Input label="Name" accessibilityLabel="Name" maxLength={80} value={draft.name} onChangeText={(name) => setDraft({ ...draft, name })} />
      <Input label="Phone" accessibilityLabel="Phone" keyboardType="phone-pad" value={draft.phone} onChangeText={(phone) => setDraft({ ...draft, phone })} />
      <Input
        label="Alternate phone"
        accessibilityLabel="Alternate phone"
        keyboardType="phone-pad"
        value={draft.alternatePhone}
        onChangeText={(alternatePhone) => setDraft({ ...draft, alternatePhone })}
      />
      <Input
        label="Email"
        accessibilityLabel="Email"
        keyboardType="email-address"
        autoCapitalize="none"
        value={draft.email}
        onChangeText={(email) => setDraft({ ...draft, email })}
      />
      <Input label="Notes" accessibilityLabel="Notes" multiline maxLength={4000} value={draft.notes} onChangeText={(notes) => setDraft({ ...draft, notes })} />
      {!changes.success && <Txt color="danger">{changes.error.issues[0]?.message}</Txt>}
      <Button
        title="Save changes"
        loading={save.isPending}
        disabled={!changed}
        onPress={() => {
          if (changed) save.mutate(changes.data, { onSuccess: onClose });
        }}
      />
    </Sheet>
  );
}

function NoteSheet({ open, onClose, leadId, onDone }: { open: boolean; onClose: () => void; leadId: string; onDone: () => void }) {
  const [t, setT] = useState('');
  const save = useApiMutation(() => post(`/leads/${leadId}/activities`, { type: 'NOTE', content: t }), {
    success: 'Note saved',
    onSuccess: () => (setT(''), onClose(), onDone()),
  });
  return (
    <Sheet open={open} onClose={onClose} title="Note">
      <Input value={t} onChangeText={setT} multiline placeholder="Client ने क्या कहा…" autoFocus />
      <Button title="Save" loading={save.isPending} disabled={!t.trim()} onPress={() => save.mutate(undefined)} />
    </Sheet>
  );
}

function CallSheet({ open, onClose, lead, onDone, onFollowUp }: { open: boolean; onClose: () => void; lead: any; onDone: () => void; onFollowUp: () => void }) {
  const [outcome, setOutcome] = useState('CONNECTED');
  const [t, setT] = useState('');
  const save = useApiMutation(() => post(`/leads/${lead.id}/activities`, { type: 'CALL', callOutcome: outcome, content: t || null }), {
    success: 'Call logged',
    onSuccess: () => {
      setT('');
      onClose();
      onDone();
      if (outcome !== 'WRONG_NUMBER') setTimeout(onFollowUp, 350);
    },
  });
  return (
    <Sheet open={open} onClose={onClose} title={`${lead.name} से call कैसी रही?`}>
      <Row wrap>
        {OUTCOMES.map(([k, l]) => (
          <Chip key={k} label={l} active={outcome === k} onPress={() => setOutcome(k)} />
        ))}
      </Row>
      <Input value={t} onChangeText={setT} multiline placeholder="Notes (budget, timeline, requirement…)" />
      <Button title="Save & next follow-up" loading={save.isPending} onPress={() => save.mutate(undefined)} />
    </Sheet>
  );
}

function FollowUpSheet({
  open,
  onClose,
  lead,
  onDone,
  advanceStage,
  draft,
}: {
  open: boolean;
  draft?: ConnectActionDraft | null;
  advanceStage: boolean;
  onClose: () => void;
  lead: any;
  onDone: () => void;
}) {
  const [type, setType] = useState('CALL');
  const [note, setNote] = useState(draft?.note ?? '');
  const [at, setAt] = useState(() => futureConnectDate(draft?.at));
  const presets = timePresets();
  const save = useApiMutation(
    () => {
      const payload = { leadId: lead.id, type, dueAt: at!.toISOString(), note: note || null, ...(advanceStage ? { advanceStage: true } : {}) };
      return submitTask('FOLLOW_UP_CREATE', payload);
    },
    {
      onSuccess: (saved) => {
        if (saved.state === 'FAILED') toast.error(saved.error ?? 'Task needs attention. Open Saved drafts.');
        else toast.success(saved.state === 'SYNCED' ? 'Follow-up scheduled' : 'Follow-up saved on this device. It will sync when connected.');
        setNote('');
        setAt(null);
        onClose();
        onDone();
      },
    },
  );
  return (
    <Sheet open={open} onClose={onClose} title="Follow-up schedule करें">
      <Row wrap>
        {['CALL', 'WHATSAPP', 'MEETING', 'EMAIL', 'SMS', 'OTHER'].map((t) => (
          <Chip key={t} label={t[0] + t.slice(1).toLowerCase()} active={type === t} onPress={() => setType(t)} />
        ))}
      </Row>
      <Txt v="label" color="subtle">
        कब
      </Txt>
      <Row wrap>
        {presets.map((p) => (
          <Chip key={p.label} label={p.label} active={at?.getTime() === p.at.getTime()} onPress={() => setAt(p.at)} />
        ))}
      </Row>
      {at && (
        <Txt v="small" color="brand">
          {formatUiDateTime(at, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
        </Txt>
      )}
      <DateTimeField value={at} onChange={setAt} />
      <Input value={note} onChangeText={setNote} placeholder="क्या बात करनी है…" />
      <Button title="Schedule" loading={save.isPending} disabled={!at} onPress={() => save.mutate(undefined)} />
    </Sheet>
  );
}

function NotInterestedSheet({ open, onClose, onSave }: { open: boolean; onClose: () => void; onSave: (r: string) => void }) {
  const [r, setR] = useState('');
  return (
    <Sheet open={open} onClose={onClose} title="Lead इच्छुक क्यों नहीं है?">
      <Txt v="caption" color="muted" style={{ marginBottom: 8 }}>
        कारण चुनें (वैकल्पिक):
      </Txt>
      <Row wrap gap={6} style={{ marginBottom: 12 }}>
        {['Budget mismatch', 'Location mismatch', 'Plan postponed', 'Looking for different BHK', 'Rented elsewhere', 'Fake / wrong number'].map((x) => (
          <Chip key={x} label={x} active={r === x} onPress={() => setR(r === x ? '' : x)} />
        ))}
      </Row>
      <Input value={r} onChangeText={setR} placeholder="कोई अन्य कारण (optional)..." />
      <Row gap={10} style={{ marginTop: 14 }}>
        <View style={{ flex: 1 }}>
          <Button title="Mark Not Interested" variant="secondary" onPress={() => onSave(r)} />
        </View>
      </Row>
    </Sheet>
  );
}

function LostSheet({ open, onClose, onSave }: { open: boolean; onClose: () => void; onSave: (r: string) => void }) {
  const [r, setR] = useState('');
  return (
    <Sheet open={open} onClose={onClose} title="Lead lost क्यों हुई?">
      <Row wrap>
        {['Budget mismatch', 'Bought elsewhere', 'Not responding', 'Plan postponed', 'Location mismatch', 'Fake / wrong number'].map((x) => (
          <Chip key={x} label={x} active={r === x} onPress={() => setR(x)} />
        ))}
      </Row>
      <Input value={r} onChangeText={setR} placeholder="Reason" />
      <Button title="Mark lost" variant="danger" disabled={!r.trim()} onPress={() => onSave(r)} />
    </Sheet>
  );
}

function DealSheet({ open, onClose, lead, onDone }: { open: boolean; onClose: () => void; lead: any; onDone: () => void }) {
  const [f, setF] = useState({ title: lead.listing?.title ?? `${lead.name} deal`, dealValue: '', commissionPct: '1' });
  const save = useApiMutation(
    () =>
      post('/deals', {
        leadId: lead.id,
        listingId: lead.listing?.id ?? null,
        title: f.title,
        dealValue: Number(f.dealValue),
        commissionPct: Number(f.commissionPct) || null,
        closedAt: new Date().toISOString(),
      }),
    {
      success: 'Deal closed 🎉 Lead WON',
      onSuccess: () => (onClose(), onDone()),
    },
  );
  return (
    <Sheet open={open} onClose={onClose} title="Deal close करें 🎉">
      <Input label="Title" value={f.title} onChangeText={(v) => setF({ ...f, title: v })} />
      <Input
        label="Deal value (₹)"
        value={f.dealValue}
        onChangeText={(v) => setF({ ...f, dealValue: v.replace(/\D/g, '') })}
        keyboardType="numeric"
        hint={f.dealValue ? formatPriceShort(Number(f.dealValue)) : undefined}
      />
      <Input label="Commission %" value={f.commissionPct} onChangeText={(v) => setF({ ...f, commissionPct: v })} keyboardType="decimal-pad" />
      <Button
        title="Won — save deal"
        variant="success"
        icon={<Handshake size={18} color="#fff" />}
        loading={save.isPending}
        disabled={!f.dealValue || f.title.length < 2}
        onPress={() => save.mutate(undefined)}
      />
    </Sheet>
  );
}

function Tasks({
  lead,
  focus,
  onClearFocus,
  onChange,
  openSheet,
  canCreate,
  canEdit,
}: {
  lead: any;
  focus: Extract<LeadActivityContext, { kind: 'follow-ups' | 'visits' }> | null;
  onClearFocus: () => void;
  onChange: () => void;
  openSheet: (s: 'followup') => void;
  canCreate: boolean;
  canEdit: boolean;
}) {
  const { c } = useTheme();
  const focusedRows = (kind: 'follow-ups' | 'visits', rows: any[]) => {
    if (!focus) return rows;
    if (focus.kind !== kind) return [];
    return focus.recordId ? rows.filter((row) => row.id === focus.recordId) : rows;
  };
  const followUps = focusedRows('follow-ups', lead.followUps);
  const visits = focusedRows('visits', lead.visits);
  const done = useApiMutation((fid: string) => patch(`/follow-ups/${fid}`, { status: 'DONE' }), {
    success: 'Done ✅',
    onSuccess: () => {
      onChange();
      void reconcileLocalReminders().catch(() => undefined);
    },
  });
  const updateVisit = useApiMutation(({ id, status }: { id: string; status: 'COMPLETED' | 'NO_SHOW' | 'CANCELLED' }) => patch(`/visits/${id}`, { status }), {
    onSuccess: onChange,
  });
  return (
    <>
      {!!focus && (
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt v="bodyStrong">
            {focus.recordId
              ? focus.kind === 'visits'
                ? 'Site visit details'
                : 'Follow-up details'
              : focus.kind === 'visits'
                ? 'Lead site visits'
                : 'Lead follow-ups'}
          </Txt>
          <Button title="Show all tasks" size="sm" variant="ghost" onPress={onClearFocus} />
        </Row>
      )}
      {!focus && (
        <Row gap={8}>
          <Button
            access={canCreate}
            title="Follow-up"
            size="sm"
            icon={<AlarmClock size={15} color="#fff" />}
            style={{ flex: 1 }}
            onPress={() => openSheet('followup')}
          />
          <Button
            access={canCreate}
            title="Site visit"
            size="sm"
            variant="accent"
            icon={<CalendarPlus size={15} color="#111" />}
            style={{ flex: 1 }}
            onPress={() => router.push({ pathname: '/schedule-visit', params: { id: lead.id } })}
          />
        </Row>
      )}
      {followUps.map((f: any) => (
        <Card key={f.id} style={{ padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: f.status === 'PENDING' ? 1 : 0.55 }}>
          <AlarmClock size={18} color={f.status === 'PENDING' && new Date(f.dueAt) < new Date() ? c.danger : c.brand} />
          <View style={{ flex: 1 }}>
            <Txt v="bodyStrong">
              {f.type} · {formatUiDateTime(new Date(f.dueAt), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
            </Txt>
            {!!f.note && (
              <Txt v="caption" color="muted">
                {f.note}
              </Txt>
            )}
          </View>
          {f.status === 'PENDING' && canEdit ? (
            <IconBtn onPress={() => done.mutate(f.id)} style={{ backgroundColor: `${c.success}22` }}>
              <Check size={18} color={c.success} />
            </IconBtn>
          ) : (
            <Badge label={f.status} />
          )}
        </Card>
      ))}
      {visits.map((v: any) => (
        <Card key={v.id} style={{ padding: 12, gap: 2 }}>
          <Txt v="bodyStrong">🏠 {formatUiDateTime(new Date(v.scheduledAt), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</Txt>
          <Txt v="caption" color="muted">
            {visitShortlistedIds(v.propertySnapshot).length ? v.status : (v.propertySnapshot?.title ?? v.listing?.title ?? v.address ?? '') + ' · ' + v.status}
          </Txt>
          <VisitItinerary snapshot={v.propertySnapshot} remainingOnly />
          {['SCHEDULED', 'CONFIRMED'].includes(v.status) && (
            <Row wrap gap={6}>
              <Button
                access={canEdit}
                size="sm"
                title="Complete"
                disabled={updateVisit.isPending}
                onPress={() => updateVisit.mutate({ id: v.id, status: 'COMPLETED' })}
              />
              <Button
                access={canEdit}
                size="sm"
                title="No show"
                variant="secondary"
                disabled={updateVisit.isPending}
                onPress={() => updateVisit.mutate({ id: v.id, status: 'NO_SHOW' })}
              />
              <Button
                access={canEdit}
                size="sm"
                title="Cancel visit"
                variant="ghost"
                disabled={updateVisit.isPending}
                onPress={() => updateVisit.mutate({ id: v.id, status: 'CANCELLED' })}
              />
            </Row>
          )}
        </Card>
      ))}
      {!followUps.length && !visits.length && (
        <Txt v="small" color="muted">
          {focus?.recordId ? 'This activity’s original task is no longer available.' : 'अभी कोई task नहीं'}
        </Txt>
      )}
    </>
  );
}

function Matches({ lead, onShared }: { lead: any; onShared: () => void }) {
  const coBrokingOn = useFlag('cobroking');
  const [scope, setScope] = useState<'org' | 'all'>('org');
  const q = useQuery({ queryKey: ['matches', lead.id, scope], queryFn: () => api<any[]>(`/leads/${lead.id}/matches?scope=${scope}`) });
  const share = async (listingId: string) => {
    try {
      const r = await post<{ text: string }>(`/leads/${lead.id}/share`, { listingId });
      await openLeadInbox(lead.id, r.text);
      onShared();
    } catch (e) {
      showError(e);
    }
  };
  const coBroke = (listingId: string) =>
    post('/cobroking/requests', { listingId, leadId: lead.id })
      .then(() => toast.success('Co-broke request भेजी'))
      .catch(showError);
  const compareOn = useFlag('comparison_pdf');
  const [picked, setPicked] = useState<string[] | null>(null);
  const [expiresInDays, setExpiresInDays] = useState(7);
  const [showComparisons, setShowComparisons] = useState(false);
  const historyKey = ['lead-comparisons', lead.id];
  const history = useQuery({
    queryKey: historyKey,
    queryFn: () => api<ComparisonRecord[]>('/broker/comparisons?leadId=' + encodeURIComponent(lead.id)),
    enabled: compareOn && showComparisons,
  });
  const revoke = useApiMutation((id: string) => del('/broker/comparisons/' + id), { success: 'Link revoked', invalidate: [historyKey] });
  const pick = (id: string) =>
    setPicked((p) => (!p ? p : p.includes(id) ? p.filter((x) => x !== id) : p.length >= 5 ? (toast.error('ज़्यादा से ज़्यादा 5 properties'), p) : [...p, id]));
  const compare = useApiMutation(() => post<ComparisonRecord>('/broker/comparisons', { listingIds: picked, leadId: lead.id, expiresInDays }), {
    invalidate: [historyKey],
    onSuccess: (r) => {
      setPicked(null);
      setShowComparisons(true);
      if (r.pdfUrl) void Share.share({ message: `${String(lead.name).split(' ')[0]} जी, आपके लिए properties की तुलना: ${r.pdfUrl}` }).catch(showError);
    },
  });
  return (
    <>
      {compareOn && (
        <Row wrap>
          {picked ? (
            <>
              <Button
                title={`PDF बनाएँ (${picked.length})`}
                size="sm"
                disabled={picked.length < 2}
                loading={compare.isPending}
                onPress={() => compare.mutate(undefined)}
              />
              <Button title="Cancel" size="sm" variant="ghost" onPress={() => setPicked(null)} />
            </>
          ) : (
            <Button title="Comparison PDF" size="sm" variant="secondary" onPress={() => setPicked([])} />
          )}
          <Button title="Comparison links" size="sm" variant="ghost" onPress={() => setShowComparisons(true)} />
        </Row>
      )}
      {picked && (
        <>
          <Txt v="caption" color="muted">
            Choose 2–5 properties in the order to show them. Select how long the link is valid.
          </Txt>
          <Row wrap>
            {[1, 7, 14, 30].map((days) => (
              <Chip key={days} label={days + (days === 1 ? ' day' : ' days')} active={expiresInDays === days} onPress={() => setExpiresInDays(days)} />
            ))}
          </Row>
        </>
      )}
      <Sheet open={showComparisons} onClose={() => setShowComparisons(false)} title="Comparison links">
        {history.isError ? (
          <ErrorView error={history.error} onRetry={() => history.refetch()} />
        ) : history.isPending ? (
          <Loader />
        ) : !history.data?.length ? (
          <Txt color="muted">No comparison links yet.</Txt>
        ) : (
          <View style={{ gap: 8 }}>
            {history.data.map((record) => (
              <Card key={record.id} style={{ padding: 12, gap: 8 }}>
                <Txt v="bodyStrong">
                  {record.listingIds.length} properties · {formatUiDateTime(record.createdAt)}
                </Txt>
                {record.pdfUrl ? (
                  <Row wrap gap={6}>
                    <Button title="Open PDF" size="sm" variant="secondary" onPress={() => void Linking.openURL(record.pdfUrl!).catch(showError)} />
                    <Button title="Revoke link" size="sm" variant="ghost" disabled={revoke.isPending} onPress={() => revoke.mutate(record.id)} />
                  </Row>
                ) : (
                  <Txt v="caption" color="muted">
                    {record.revokedAt ? 'Revoked' : 'Expired'}
                  </Txt>
                )}
              </Card>
            ))}
          </View>
        )}
      </Sheet>
      <Segmented
        value={scope}
        onChange={setScope}
        options={[
          { value: 'org', label: 'मेरी inventory' },
          { value: 'all', label: 'पूरा marketplace' },
        ]}
      />
      {!lead.requirement && (
        <Txt v="small" color="warning">
          Requirement (budget, BHK, locality) भरें — matching बेहतर होगी। (Web CRM → Requirement)
        </Txt>
      )}
      {q.isLoading ? (
        <Loader />
      ) : !q.data?.length ? (
        <Txt v="small" color="muted">
          कोई matching property नहीं
        </Txt>
      ) : (
        <FlatList
          scrollEnabled={false}
          data={q.data}
          keyExtractor={(x) => x.id}
          contentContainerStyle={{ gap: 10 }}
          renderItem={({ item }) => (
            <ListingRow
              l={item}
              onPress={picked ? () => pick(item.id) : undefined}
              selected={!!picked?.includes(item.id)}
              right={
                <View style={{ alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                  {picked?.includes(item.id) && <Badge label={'Order ' + (picked.indexOf(item.id) + 1)} color="#4F46E5" />}
                  <Badge label={`${item.matchScore}%`} color="#10B981" />
                  <IconBtn onPress={() => share(item.id)}>
                    <Share2 size={18} color="#16A34A" />
                  </IconBtn>
                  {coBrokingOn && item.coBroking && item.organization && item.organization.id !== lead.organizationId && (
                    <IconBtn onPress={() => coBroke(item.id)}>
                      <Handshake size={18} color="#4F46E5" />
                    </IconBtn>
                  )}
                </View>
              }
            />
          )}
        />
      )}
    </>
  );
}

function Ai({ lead, onDone }: { lead: any; onDone: () => void }) {
  const { c } = useTheme();
  const [r, setR] = useState<any>(lead.aiSummary ? { summary: lead.aiSummary } : null);
  const run = useApiMutation(() => post<any>(`/leads/${lead.id}/ai`), { onSuccess: (x) => (setR(x), onDone()) });
  return (
    <>
      <Button
        title={r ? 'दोबारा analyse करें' : 'AI से lead analyse करें'}
        icon={<Sparkles size={17} color="#fff" />}
        loading={run.isPending}
        onPress={() => run.mutate(undefined)}
      />
      {r && (
        <Animated.View entering={FadeInDown} style={{ gap: 10 }}>
          <Card style={{ padding: 14, gap: 6 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Txt v="label" color="brand">
                Summary
              </Txt>
              {r.temperature && <TempBadge t={r.temperature} />}
            </Row>
            {r.mode === 'workspace' && (
              <Txt v="caption" color="muted">
                Workspace summary · मौजूदा CRM records पर आधारित। विस्तृत analysis के लिए बाद में Refresh करें।
              </Txt>
            )}
            <Txt v="small">{r.summary}</Txt>
          </Card>
          {!!r.nextAction && (
            <Card style={{ padding: 14, gap: 4, borderColor: c.accent }}>
              <Txt v="label" color="accent">
                Next best action
              </Txt>
              <Txt v="small">{r.nextAction}</Txt>
            </Card>
          )}
          {!!r.suggestedReply && (
            <Card style={{ padding: 14, gap: 8 }}>
              <Txt v="label" color="success">
                Suggested WhatsApp
              </Txt>
              <Txt v="small">{r.suggestedReply}</Txt>
              <Button title="WhatsApp पर भेजें" size="sm" variant="whatsapp" onPress={() => openLeadInbox(lead.id, r.suggestedReply)} />
            </Card>
          )}
        </Animated.View>
      )}
      <StageBadge stage={lead.stage} />
    </>
  );
}
