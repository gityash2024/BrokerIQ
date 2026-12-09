import { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Share, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useQuery } from '@tanstack/react-query';
import { Copy, Gift, Plus, Share2, Trophy, Users, Mail } from 'lucide-react-native';
import { formatUiDate, hasDelegatedAccess, type BrokerFirmInvite, type BrokerFirmInviteList } from '@brokeriq/shared';
import { api, accountScope } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { showError } from '@/lib/hooks';
import { tr, useT } from '@/lib/i18n';
import { toast } from '@/lib/toast';
import { useTheme } from '@/lib/theme';
import { BrokerScreen, NativeCard } from '@/launch/screen';
import { CompactActionRail } from '@/components/compact-action-rail';
import { BrokerFirmInvitations, BrokerInviteEditor } from '@/components/broker-firm-invites';
import { Avatar, Badge, Empty, ErrorView, IconBtn, Loader, Row, Txt } from '@/ui';

type Firm = { id: string; name: string; logoUrl?: string | null; verification: string; createdAt: string };
type Referrals = {
  enabled: boolean;
  code: string | null;
  link: string | null;
  usesLeft: number;
  grant: { planCode: string; months: number; days?: number | null } | null;
  joined: Firm[];
  leaderboard: { org: { id: string; name: string; logoUrl?: string | null }; count: number }[];
};

/** Agents retain personal referrals; firm invitation management is Admin-only. */
export default function InviteBrokers() {
  const { c } = useTheme();
  const { user } = useAuth();
  const t = useT();
  const scope = accountScope(user ?? undefined);
  const manager = user?.role === 'BROKER_ADMIN' && hasDelegatedAccess(user, 'broker_referrals', 'view');
  const [section, setSection] = useState<'invites' | 'joined' | 'leaders'>('invites');
  const [editor, setEditor] = useState<{ item?: BrokerFirmInvite } | null>(null);
  useEffect(() => {
    setEditor(null);
    setSection(manager ? 'invites' : 'joined');
  }, [scope, manager]);
  const q = useQuery({ queryKey: ['referrals', scope], queryFn: () => api<Referrals>('/broker/referrals') });
  const invitations = useQuery({ queryKey: ['broker-firm-invites', scope], queryFn: () => api<BrokerFirmInviteList>('/broker/invites'), enabled: manager });
  const refresh = async () => {
    await q.refetch();
    if (manager) await invitations.refetch();
  };
  const copy = async (text: string) => {
    try {
      await Clipboard.setStringAsync(text);
      toast.success(tr('Invite link copied'));
    } catch {
      toast.error(tr('Could not copy the invite link. Try Share instead.'));
    }
  };
  const share = async (link: string) => {
    try {
      await Share.share({ message: `${t('Join me on BrokerIQ to manage your property work.')} ${link}` });
    } catch (error) {
      showError(error);
    }
  };
  const d = q.data;
  const visibleSection = manager ? section : section === 'invites' ? 'joined' : section;
  const canCreate = manager && hasDelegatedAccess(user, 'broker_referrals', 'view', 'create');
  return (
    <BrokerScreen
      title="Invite brokers"
      back
      compactHeader
      toolbar={
        canCreate ? (
          <IconBtn accessibilityLabel={t('Create invitation')} onPress={() => setEditor({})}>
            <Plus size={22} color={c.brand} />
          </IconBtn>
        ) : undefined
      }
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 12, paddingTop: 4, gap: 8, paddingBottom: 28 }}
        refreshControl={
          <RefreshControl refreshing={q.isRefetching || (manager && invitations.isRefetching)} onRefresh={() => void refresh()} tintColor={c.brand} />
        }
      >
        {q.isError && <ErrorView error={q.error} onRetry={() => q.refetch()} />}
        {q.isPending ? (
          <Loader />
        ) : d?.enabled && d.link ? (
          <NativeCard style={{ padding: 10, gap: 4 }}>
            <Row gap={8}>
              <View style={{ width: 36, height: 40, borderRadius: 12, backgroundColor: c.brandSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Gift size={23} color={c.brand} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt v="caption" color="muted">
                  Your referral link
                </Txt>
                <Txt v="h3" translate={false} numberOfLines={1}>
                  {d.code}
                </Txt>
              </View>
              <IconBtn style={{ borderRadius: 12 }} accessibilityLabel={t('Copy referral link')} onPress={() => void copy(d.link!)}>
                <Copy size={18} color={c.brand} />
              </IconBtn>
              <IconBtn style={{ borderRadius: 12 }} accessibilityLabel={t('Share referral link')} onPress={() => void share(d.link!)}>
                <Share2 size={18} color={c.brand} />
              </IconBtn>
            </Row>
            <Row wrap gap={8}>
              {d.grant && (
                <Txt v="caption" color="muted" translate={false}>
                  {d.grant.planCode} ·{' '}
                  {d.grant.days != null ? `${d.grant.days} ${t('days')}` : d.grant.months ? `${d.grant.months} ${t('months')}` : t('No end date')}
                </Txt>
              )}
              <Txt v="caption" color="muted">{`Invites remaining: ${d.usesLeft}`}</Txt>
            </Row>
          </NativeCard>
        ) : d ? (
          <Empty title="Broker referrals are disabled" text="Your existing joined firms remain below." />
        ) : null}
        <Txt v="caption" color="muted">
          Independent firms · Separate network approval
        </Txt>
        <CompactActionRail
          accessibilityLabel="Broker invitation sections"
          tabs
          inline
          actions={[
            ...(manager
              ? [
                  {
                    key: 'invites',
                    label: 'Invites',
                    accessibilityLabel: 'Invitations',
                    icon: <Mail size={18} color={visibleSection === 'invites' ? c.brand : c.muted} />,
                    selected: visibleSection === 'invites',
                    count: invitations.data?.items.length,
                    onPress: () => setSection('invites'),
                  },
                ]
              : []),
            {
              key: 'joined',
              label: 'Joined firms',
              icon: <Users size={18} color={visibleSection === 'joined' ? c.brand : c.muted} />,
              selected: visibleSection === 'joined',
              count: d?.joined.length,
              onPress: () => setSection('joined'),
            },
            {
              key: 'leaders',
              label: 'Top inviters',
              icon: <Trophy size={18} color={visibleSection === 'leaders' ? c.brand : c.muted} />,
              selected: visibleSection === 'leaders',
              onPress: () => setSection('leaders'),
            },
          ]}
        />
        {visibleSection === 'invites' && manager && (
          <>
            {invitations.isError && <ErrorView error={invitations.error} onRetry={() => invitations.refetch()} />}
            {invitations.isPending ? (
              <Loader />
            ) : invitations.data ? (
              <BrokerFirmInvitations
                data={invitations.data}
                onEdit={(item) => setEditor({ item })}
                onChanged={refresh}
                canEdit={hasDelegatedAccess(user, 'broker_referrals', 'view', 'edit')}
                canSend={hasDelegatedAccess(user, 'broker_referrals', 'view', 'send')}
                canRevoke={hasDelegatedAccess(user, 'broker_referrals', 'view', 'delete')}
                showSummary={false}
              />
            ) : null}
          </>
        )}
        {visibleSection === 'joined' &&
          (d?.joined.length ? (
            <NativeCard style={{ padding: 12, gap: 0 }}>
              {d.joined.map((firm, index) => (
                <Row
                  key={firm.id}
                  gap={10}
                  style={{ paddingVertical: 10, alignItems: 'flex-start', ...(index ? { borderTopWidth: 1, borderTopColor: c.line } : {}) }}
                >
                  <Avatar name={firm.name} uri={firm.logoUrl} size={36} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Txt v="bodyStrong" translate={false}>
                      {firm.name}
                    </Txt>
                    <Txt v="caption" color="muted">
                      {formatUiDate(firm.createdAt)}
                    </Txt>
                    {firm.verification === 'VERIFIED' && (
                      <Txt v="caption" color="success">
                        Verified
                      </Txt>
                    )}
                  </View>
                </Row>
              ))}
            </NativeCard>
          ) : d ? (
            <Empty title="No joined firms yet" text="Share an invitation to bring another firm to BrokerIQ." />
          ) : null)}
        {visibleSection === 'leaders' &&
          (d?.leaderboard.length ? (
            <NativeCard style={{ padding: 12, gap: 0 }}>
              {d.leaderboard.map((row, index) => (
                <Row key={row.org.id} gap={10} style={{ paddingVertical: 10, ...(index ? { borderTopWidth: 1, borderTopColor: c.line } : {}) }}>
                  <Txt v="bodyStrong" color="muted">
                    {index + 1}
                  </Txt>
                  <Avatar name={row.org.name} uri={row.org.logoUrl} size={30} />
                  <Txt translate={false} style={{ flex: 1, minWidth: 0 }}>
                    {row.org.name}
                  </Txt>
                  <Badge label={String(row.count)} color={c.brand} />
                </Row>
              ))}
            </NativeCard>
          ) : d ? (
            <Empty title="No inviters yet" text="Recognition grows as firms join through invitations." />
          ) : null)}
      </ScrollView>
      {editor && manager && (editor.item ? hasDelegatedAccess(user, 'broker_referrals', 'view', 'edit') : canCreate) && (
        <BrokerInviteEditor
          key={`${scope}:${editor.item?.id ?? 'new'}`}
          item={editor.item}
          onClose={() => setEditor(null)}
          onSaved={async () => {
            setEditor(null);
            await refresh();
          }}
        />
      )}
    </BrokerScreen>
  );
}
