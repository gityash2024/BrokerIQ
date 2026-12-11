import { LoadingArtwork } from '@/components/request-loader';
import { Image } from 'expo-image';
import { NativeInventoryOverview } from '@/launch/inventory-overview';
import { OwnerSubmissions } from '@/launch/owner-submissions';
import { AgentAssignments } from '@/launch/agent-assignments';
import { NativeDashboard, useDashboardPeriod } from '@/launch/dashboard';
import { useState } from 'react';
import { View, RefreshControl, useWindowDimensions } from 'react-native';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  Building2,
  ClipboardList,
  Inbox,
  CalendarCheck,
  ArrowRight,
  ShieldCheck,
  ShieldAlert,
  Clock,
  BarChart3,
  Plus,
  Camera,
  UsersRound,
} from 'lucide-react-native';
import { api, errorMessage } from '@/lib/api';
import { hasDelegatedAccess } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { Txt, Button, ErrorView, Row, Sheet, PressableScale } from '@/ui';
import { BrokerScreen, NativeCard } from '@/launch/screen';

export default function Today() {
  const { width } = useWindowDimensions();
  const expanded = width >= 900;
  const reportPeriod = useDashboardPeriod();
  const [reportsOpen, setReportsOpen] = useState(false);
  const [allFollowUps, setAllFollowUps] = useState(false);
  const [allVisits, setAllVisits] = useState(false);
  const [mapInteracting, setMapInteracting] = useState(false);
  const { user } = useAuth();
  const { c, isDark } = useTheme();
  const q = useQuery({ queryKey: ['broker-today'], queryFn: () => api<any>('/broker/today'), refetchInterval: 60000 });
  const isAgent = user?.role === 'BROKER_AGENT';
  const kyc = useQuery({
    queryKey: ['agent-kyc-mine-mobile'],
    queryFn: () => api<any>('/broker/team/agent-kyc/mine'),
    enabled: isAgent,
    refetchInterval: 60000,
  });
  const d = q.data;
  const kycStatus = kyc.data?.status;

  return (
    <BrokerScreen title="Today" subtitle={user?.organization?.name ?? 'BrokerIQ'}>
      <ScrollView
        scrollEnabled={!mapInteracting}
        contentContainerStyle={{ padding: 12, paddingTop: 8, gap: 10, paddingBottom: 30 }}
        refreshControl={
          <RefreshControl
            refreshing={q.isRefetching}
            onRefresh={() => q.refetch()}
            tintColor="transparent"
            colors={['transparent']}
            progressBackgroundColor="transparent"
          />
        }
      >
        <View style={{ backgroundColor: '#1E1B4B', borderRadius: 20, minHeight: 150, overflow: 'hidden', padding: 20, justifyContent: 'center' }}>
          <Image
            source={require('../../assets/backgrounds/brokeriq-architecture-v1.webp')}
            accessible={false}
            contentFit="cover"
            style={{ position: 'absolute', top: 0, bottom: 0, right: -95, width: 300, opacity: 0.28 }}
          />
          <View style={{ width: '76%', gap: 8 }}>
            <Txt v="h2" color="white">
              Your day, in focus.
            </Txt>
            <Txt v="small" color="#D2D6F1">
              Inventory, clients and your next move.
            </Txt>
            <Txt v="caption" color="#C7D2FE">
              {user?.organization?.name ?? 'BrokerIQ'}
            </Txt>
          </View>
        </View>
        {q.isPending && <LoadingArtwork h={128} variant="metrics" />}
        {q.error && <ErrorView error={q.error} onRetry={() => q.refetch()} />}
        <View style={{ flexDirection: expanded ? 'row' : 'column', gap: 16 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 12 }}>
            {isAgent && kycStatus !== 'VERIFIED' && (
              <NativeCard
                onPress={() => router.push('/agent-kyc')}
                style={{
                  backgroundColor: isDark ? 'rgba(245,158,11,0.12)' : 'rgba(245,158,11,0.08)',
                  borderWidth: 1,
                  borderColor: 'rgba(245,158,11,0.3)',
                  padding: 16,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 12,
                      backgroundColor: kycStatus === 'PENDING' ? '#3B82F6' : kycStatus === 'REJECTED' ? '#EF4444' : '#F59E0B',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {kycStatus === 'PENDING' ? <Clock size={20} color="#fff" /> : <ShieldAlert size={20} color="#fff" />}
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                      <Txt v="title" style={{ fontWeight: '600', maxWidth: '100%' }}>
                        Agent KYC Verification
                      </Txt>
                      <View
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 2,
                          borderRadius: 10,
                          maxWidth: '100%',
                          alignSelf: 'flex-start',
                          backgroundColor:
                            kycStatus === 'PENDING' ? 'rgba(59,130,246,0.15)' : kycStatus === 'REJECTED' ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)',
                        }}
                      >
                        <Txt
                          v="caption"
                          style={{
                            fontSize: 10,
                            fontWeight: '600',
                            color: kycStatus === 'PENDING' ? '#3B82F6' : kycStatus === 'REJECTED' ? '#EF4444' : '#D97706',
                          }}
                        >
                          {kycStatus === 'PENDING' ? 'Under Review' : kycStatus === 'REJECTED' ? 'Rejected' : 'Action Req'}
                        </Txt>
                      </View>
                    </View>
                    <Txt v="caption" color="muted">
                      {kycStatus === 'PENDING'
                        ? 'Aadhaar, PAN and Face Liveliness check submitted and under review.'
                        : kycStatus === 'REJECTED'
                          ? `Rejected: ${kyc.data?.reviewNote || 'Please update documents'}. Tap to re-submit.`
                          : 'Submit Aadhaar, PAN and 3-step Face Liveliness to get verified.'}
                    </Txt>
                  </View>
                  <ArrowRight size={18} color={c.brand} />
                </View>
              </NativeCard>
            )}

            {typeof d?.surveyPending === 'number' && (
              <NativeCard onPress={() => router.push('/(broker)/inventory-survey')}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Txt v="bodyStrong">Survey pending</Txt>
                    <Txt v="caption" color="muted">
                      Waiting for calling or confirmation
                    </Txt>
                  </View>
                  <Txt v="h3">{String(d.surveyPending)}</Txt>
                  <ArrowRight size={18} color={c.brand} />
                </View>
              </NativeCard>
            )}
            <View accessibilityLabel="Quick actions" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {[
                {
                  label: 'Add property',
                  icon: Plus,
                  allowed: hasDelegatedAccess(user, 'inventory', 'view', 'create'),
                  onPress: () => router.push('/inventory-edit'),
                },
                { label: 'Capture', icon: Camera, allowed: hasDelegatedAccess(user, 'inbox', 'view', 'create'), onPress: () => router.push('/capture') },
                {
                  label: 'Inventory',
                  icon: Building2,
                  allowed: hasDelegatedAccess(user, 'inventory', 'view'),
                  onPress: () => router.push('/(broker)/inventory'),
                },
                { label: 'Leads', icon: UsersRound, allowed: hasDelegatedAccess(user, 'leads', 'view'), onPress: () => router.push('/(broker)/leads') },
                ...(!expanded ? [{ label: 'Reports', icon: BarChart3, allowed: true, onPress: () => setReportsOpen(true) }] : []),
              ].map((item) => (
                <PressableScale
                  key={item.label}
                  accessibilityLabel={item.label}
                  onPress={item.allowed ? item.onPress : () => toast.info('Ask your Broker Admin for permission to use this action.')}
                  style={{
                    minWidth: 86,
                    flexGrow: 1,
                    minHeight: 76,
                    paddingHorizontal: 8,
                    paddingVertical: 10,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: c.line,
                    backgroundColor: c.surface,
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    opacity: item.allowed ? 1 : 0.55,
                  }}
                >
                  <item.icon size={21} color={c.brand} />
                  <Txt v="caption" numberOfLines={2} style={{ textAlign: 'center' }}>
                    {item.label}
                  </Txt>
                </PressableScale>
              ))}
            </View>
            {hasDelegatedAccess(user, 'leads', 'view') && <Txt v="h3">Follow-ups</Txt>}
            {d?.followUps?.slice(0, allFollowUps ? undefined : 3).map((item: any) => (
              <NativeCard key={item.id} onPress={() => router.push(`/lead/${item.lead.id}` as any)}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Txt v="title">{item.lead.name}</Txt>
                    <Txt v="caption" color="muted">
                      {item.note || item.type}
                    </Txt>
                  </View>
                  <Txt v="caption" color={new Date(item.dueAt) < new Date() ? 'danger' : 'muted'}>
                    {new Date(item.dueAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}
                  </Txt>
                  <ArrowRight size={16} color={c.muted} />
                </View>
              </NativeCard>
            ))}
            {(d?.followUps?.length ?? 0) > 3 && (
              <Button
                title={allFollowUps ? 'Show fewer follow-ups' : `Show all ${d.followUps.length} follow-ups`}
                size="sm"
                variant="ghost"
                onPress={() => setAllFollowUps(!allFollowUps)}
              />
            )}
            {hasDelegatedAccess(user, 'leads', 'view') && d?.followUps?.length === 0 && (
              <NativeCard>
                <Txt color="muted">No pending follow-ups today.</Txt>
              </NativeCard>
            )}
            {hasDelegatedAccess(user, 'leads', 'view') && <Txt v="h3">Site visits</Txt>}
            {d?.visits?.slice(0, allVisits ? undefined : 3).map((item: any) => (
              <NativeCard key={item.id} onPress={() => router.push('/visits')}>
                <Txt v="title">{item.lead.name}</Txt>
                <Txt v="caption" color="muted">
                  {new Date(item.scheduledAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}
                </Txt>
              </NativeCard>
            ))}
            {(d?.visits?.length ?? 0) > 3 && (
              <Button
                title={allVisits ? 'Show fewer visits' : `Show all ${d.visits.length} visits`}
                size="sm"
                variant="ghost"
                onPress={() => setAllVisits(!allVisits)}
              />
            )}
            {hasDelegatedAccess(user, 'leads', 'view') && d?.visits?.length === 0 && (
              <NativeCard>
                <Txt color="muted">No visits scheduled today.</Txt>
              </NativeCard>
            )}
            {!isAgent && d?.inventory?.unknown > 0 && (
              <NativeCard onPress={() => router.push('/(broker)/inventory')}>
                <Txt v="title">Confirm property availability</Txt>
                <Txt color="muted">{`${d.inventory.unknown} properties have unknown availability.`}</Txt>
              </NativeCard>
            )}
          </View>
          {expanded && (
            <View style={{ width: 400, gap: 12 }}>
              <NativeDashboard
                role="broker"
                period={reportPeriod}
                overview={
                  <>
                    <NativeInventoryOverview onMapInteractionChange={setMapInteracting} />
                    <OwnerSubmissions />
                    <AgentAssignments />
                  </>
                }
              />
            </View>
          )}
        </View>
      </ScrollView>
      {!expanded && (
        <Sheet open={reportsOpen} onClose={() => setReportsOpen(false)} title="Reports & insights">
          <NativeDashboard
            role="broker"
            period={reportPeriod}
            overview={
              <>
                <NativeInventoryOverview onMapInteractionChange={setMapInteracting} />
                <OwnerSubmissions />
                <AgentAssignments />
              </>
            }
          />
        </Sheet>
      )}
    </BrokerScreen>
  );
}
