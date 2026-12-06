import { ChoiceField } from '@/launch/form';
import { canRejectVerifiedKyc, KYC_CORRECTION_REASONS } from '@brokeriq/shared';
import { JumpFlatList } from '@/components/list-jump';
import { NativeKycWorkflowActions } from '@/launch/kyc-workflow';
import { KycHistory } from '@/launch/kyc-history';
import { router, useLocalSearchParams } from 'expo-router';
import { KycMedia } from '@/launch/kyc-media';
import { useState, useEffect } from 'react';
import { Alert, Modal, TextInput, TouchableOpacity, View } from 'react-native';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Building2, CheckCircle2, CreditCard, Eye, FileText, Shield, ShieldCheck, Users, X, XCircle } from 'lucide-react-native';
import { BrokerScreen } from '@/launch/screen';
import { Txt, Button, Card, Badge, Avatar, Row } from '@/ui';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/lib/auth';
import { api, patch } from '@/lib/api';
import { canReviewPersonalKyc, moduleAllowed } from '@brokeriq/shared';
import { useConfig } from '@/lib/config';
import AgentKycScreen from '../agent-kyc';

export default function BrokerKycTab() {
  const { user } = useAuth();
  const config = useConfig();
  const { member, view } = useLocalSearchParams<{ member?: string; view?: string }>();
  const [showTeam, setShowTeam] = useState(false);
  const isAdmin =
    user?.role === 'BROKER_ADMIN' ||
    (user?.role === 'SUB_BROKER_ADMIN' && user.delegatedPermissions?.includes('kyc:view') && moduleAllowed(config.modules, 'kyc', 'BROKER_ADMIN'));

  if (isAdmin && user?.role === 'SUB_BROKER_ADMIN' && !showTeam && !member && view !== 'firm') {
    return <AgentKycScreen onOpenTeam={() => setShowTeam(true)} />;
  }

  if (!isAdmin) {
    return <AgentKycScreen />;
  }

  return <BrokerAdminKycManagement onOpenMine={user?.role === 'SUB_BROKER_ADMIN' && !member && view !== 'firm' ? () => setShowTeam(false) : undefined} />;
}

function BrokerAdminKycManagement({ onOpenMine }: { onOpenMine?: () => void }) {
  const { c, isDark } = useTheme();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const delegated = user?.role === 'SUB_BROKER_ADMIN';
  const canApprove = !delegated || user.delegatedPermissions?.includes('kyc:approve');

  const params = useLocalSearchParams<{ view?: string; member?: string }>();
  const [rejectingMember, setRejectingMember] = useState<any>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [rejectConfirmed, setRejectConfirmed] = useState(false);
  const [activeTab, setActiveTab] = useState<'team' | 'firm'>('team');
  useEffect(() => {
    setActiveTab(params.view === 'firm' ? 'firm' : 'team');
  }, [params.view]);
  const [filter, setFilter] = useState<'ALL' | 'PENDING' | 'VERIFIED' | 'REJECTED'>('ALL');
  const [previewPhoto, setPreviewPhoto] = useState<{ title: string; url: string } | null>(null);

  const teamQuery = useQuery({
    queryKey: ['team-mobile-kyc'],
    queryFn: () => api<any>(delegated ? '/broker/team/agent-kyc/members' : '/broker/team'),
  });

  const firmQuery = useQuery({
    queryKey: ['firm-mobile-kyc'],
    queryFn: () => api<any>('/broker/firm-kyc'),
  });

  const reviewMutation = useMutation({
    mutationFn: ({
      agentId,
      status,
      reviewNote,
      revokeVerified,
    }: {
      agentId: string;
      status: 'VERIFIED' | 'REJECTED';
      reviewNote?: string;
      revokeVerified?: boolean;
    }) =>
      patch(`/broker/team/agents/${agentId}/kyc`, {
        status,
        reviewNote,
        revokeVerified,
        expectedDocumentIds: (teamQuery.data?.members ?? []).find((m: any) => m.id === agentId)?.kycDocuments?.map((d: any) => d.id),
      }),
    onSuccess: (_, vars) => {
      setRejectingMember(null);
      setRejectNote('');
      Alert.alert(
        vars.status === 'VERIFIED' ? 'KYC स्वीकृत ✅' : 'KYC अस्वीकृत',
        vars.status === 'VERIFIED' ? 'एजेंट का KYC सफलतापूर्वक वेरीफाई हो गया।' : 'एजेंट का KYC रिजेक्ट कर दिया गया है।',
      );
      queryClient.invalidateQueries({ queryKey: ['team-mobile-kyc'] });
      queryClient.invalidateQueries({ queryKey: ['native-kyc-card-status'] });
    },
    onError: (err: any) => {
      Alert.alert('Error', err?.message || 'KYC स्टेटस अपडेट नहीं हो सका');
    },
  });

  const handleApprove = (member: any) => {
    Alert.alert('KYC Approve करें?', `क्या आप ${member.name} का Agent KYC वेरीफाई करना चाहते हैं?`, [
      { text: 'रद्द करें', style: 'cancel' },
      {
        text: 'Approve',
        style: 'default',
        onPress: () => reviewMutation.mutate({ agentId: member.id, status: 'VERIFIED' }),
      },
    ]);
  };

  const handleReject = (member: any) => {
    setRejectingMember(member);
    setRejectReason('');
    setRejectConfirmed(false);
    setRejectNote('');
  };

  const members = teamQuery.data?.members ?? [];
  const filtered = members.filter((m: any) => {
    if (params.member && m.id !== params.member) return false;
    if (filter === 'ALL') return true;
    return m.kycStatus === filter;
  });

  const pendingCount = members.filter((m: any) => m.kycStatus === 'PENDING').length;
  const verifiedCount = members.filter((m: any) => m.kycStatus === 'VERIFIED').length;

  return (
    <BrokerScreen
      title="KYC"
      subtitle="टीम का सत्यापन व फर्म स्टेटस"
      action={<Button title="मेरा KYC" size="sm" variant="secondary" onPress={onOpenMine ?? (() => router.push('/agent-kyc'))} />}
    >
      {/* Header with Tab switcher */}
      <View style={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8, gap: 10 }}>
        {/* Tab switch pills */}
        <Row gap={8}>
          <TouchableOpacity
            onPress={() => setActiveTab('team')}
            accessibilityRole="tab"
            accessibilityLabel={`Team KYC, ${pendingCount} pending`}
            accessibilityState={{ selected: activeTab === 'team' }}
            style={{
              flex: 1,
              minHeight: 44,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              paddingVertical: 10,
              borderRadius: 14,
              backgroundColor: activeTab === 'team' ? c.brand : isDark ? '#1C2138' : '#F1F5F9',
            }}
          >
            <Users size={16} color={activeTab === 'team' ? '#fff' : c.muted} />
            <Txt v="small" style={{ fontWeight: '600', color: activeTab === 'team' ? '#fff' : c.fg }}>
              Team KYC ({pendingCount})
            </Txt>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setActiveTab('firm')}
            accessibilityRole="tab"
            accessibilityLabel="Firm KYC"
            accessibilityState={{ selected: activeTab === 'firm' }}
            style={{
              flex: 1,
              minHeight: 44,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              paddingVertical: 10,
              borderRadius: 14,
              backgroundColor: activeTab === 'firm' ? c.brand : isDark ? '#1C2138' : '#F1F5F9',
            }}
          >
            <Building2 size={16} color={activeTab === 'firm' ? '#fff' : c.muted} />
            <Txt v="small" style={{ fontWeight: '600', color: activeTab === 'firm' ? '#fff' : c.fg }}>
              Firm KYC
            </Txt>
          </TouchableOpacity>
        </Row>

        {/* Filter Pills (when Team KYC is active) */}
        {activeTab === 'team' && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {[
              { id: 'ALL', label: `सभी (${members.length})` },
              { id: 'PENDING', label: `लंबित (${pendingCount})` },
              { id: 'VERIFIED', label: `वेरिफाइड (${verifiedCount})` },
              { id: 'REJECTED', label: 'अस्वीकृत' },
            ].map((tab) => (
              <TouchableOpacity
                key={tab.id}
                onPress={() => setFilter(tab.id as any)}
                accessibilityRole="tab"
                accessibilityLabel={tab.label}
                accessibilityState={{ selected: filter === tab.id }}
                style={{
                  minHeight: 44,
                  justifyContent: 'center',
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: 10,
                  backgroundColor: filter === tab.id ? (isDark ? '#3730A3' : '#EEF2FF') : 'transparent',
                  borderWidth: 1,
                  borderColor: filter === tab.id ? c.brand : c.line,
                }}
              >
                <Txt
                  v="caption"
                  style={{
                    fontWeight: '600',
                    color: filter === tab.id ? c.brand : c.muted,
                  }}
                >
                  {tab.label}
                </Txt>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}
      </View>

      {/* Main Content */}
      {activeTab === 'team' ? (
        <JumpFlatList<(typeof filtered)[number]>
          data={filtered}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: 12, gap: 10, paddingBottom: 60 }}
          ListEmptyComponent={
            <Card style={{ padding: 16, alignItems: 'center', gap: 6 }}>
              <Shield size={36} color={c.muted} />
              <Txt v="bodyStrong">कोई KYC रिकॉर्ड नहीं मिला</Txt>
              <Txt v="caption" color="muted">
                इस फ़िल्टर में कोई सदस्य उपलब्ध नहीं हैं
              </Txt>
            </Card>
          }
          renderItem={({ item: m }) => {
            const docs = m.kycDocuments || [];
            const aadhaar = docs.find((d: any) => d.docType === 'AADHAAR');
            const pan = docs.find((d: any) => d.docType === 'PAN');
            const straight = docs.find((d: any) => d.docType === 'OTHER' && d.docNumber === 'LIVELINESS_STRAIGHT');
            const left = docs.find((d: any) => d.docType === 'OTHER' && d.docNumber === 'LIVELINESS_LEFT');
            const right = docs.find((d: any) => d.docType === 'OTHER' && d.docNumber === 'LIVELINESS_RIGHT');
            const hasSubmission = !!(aadhaar || pan || straight);

            return (
              <Card
                style={{
                  padding: 14,
                  gap: 12,
                  borderColor: m.kycStatus === 'PENDING' ? '#F59E0B' : m.kycStatus === 'VERIFIED' ? '#10B981' : c.line,
                  borderWidth: m.kycStatus === 'PENDING' ? 1.5 : 1,
                }}
              >
                {/* Member header */}
                <Row justify="space-between" align="center">
                  <Row gap={10} align="center">
                    <Avatar name={m.name} uri={m.avatarUrl} size={42} />
                    <View>
                      <Txt v="bodyStrong">{m.name}</Txt>
                      <Txt v="caption" color="muted">
                        {m.email || m.phone}
                      </Txt>
                    </View>
                  </Row>

                  <Badge
                    label={
                      m.kycStatus === 'VERIFIED'
                        ? 'Verified'
                        : m.kycStatus === 'PENDING'
                          ? 'Pending'
                          : m.kycStatus === 'REJECTED'
                            ? 'Rejected'
                            : 'Not Submitted'
                    }
                    color={m.kycStatus === 'VERIFIED' ? '#10B981' : m.kycStatus === 'PENDING' ? '#F59E0B' : m.kycStatus === 'REJECTED' ? '#EF4444' : c.muted}
                  />
                </Row>

                <NativeKycWorkflowActions members={members} member={m} />
                {user && canRejectVerifiedKyc(user, m) && <Button size="sm" variant="danger" title="Reject verified KYC" onPress={() => handleReject(m)} />}
                {/* Document details */}
                {hasSubmission ? (
                  <View style={{ gap: 8, backgroundColor: isDark ? '#111422' : '#F8FAFC', padding: 10, borderRadius: 12 }}>
                    <Row justify="space-between" align="center">
                      <Row gap={6} align="center">
                        <CreditCard size={14} color="#F97316" />
                        <Txt v="caption" style={{ fontWeight: '600' }}>
                          Aadhaar: {aadhaar?.docNumber || 'दर्ज नहीं'}
                        </Txt>
                      </Row>
                      {aadhaar?.fileUrl && (
                        <TouchableOpacity
                          onPress={() => setPreviewPhoto({ title: `${m.name} - आधार`, url: aadhaar.fileUrl })}
                          accessibilityRole="button"
                          accessibilityLabel={`${m.name} Aadhaar photo`}
                          style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4 }}
                        >
                          <Eye size={13} color={c.brand} />
                          <Txt v="caption" color="brand" style={{ fontWeight: '600' }}>
                            फ़ोटो
                          </Txt>
                        </TouchableOpacity>
                      )}
                    </Row>

                    <Row justify="space-between" align="center">
                      <Row gap={6} align="center">
                        <CreditCard size={14} color="#3B82F6" />
                        <Txt v="caption" style={{ fontWeight: '600' }}>
                          PAN: {pan?.docNumber || 'दर्ज नहीं'}
                        </Txt>
                      </Row>
                      {pan?.fileUrl && (
                        <TouchableOpacity
                          onPress={() => setPreviewPhoto({ title: `${m.name} - पैन`, url: pan.fileUrl })}
                          accessibilityRole="button"
                          accessibilityLabel={`${m.name} PAN photo`}
                          style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4 }}
                        >
                          <Eye size={13} color={c.brand} />
                          <Txt v="caption" color="brand" style={{ fontWeight: '600' }}>
                            फ़ोटो
                          </Txt>
                        </TouchableOpacity>
                      )}
                    </Row>

                    {/* Liveliness captures thumbnails */}
                    <View style={{ gap: 4, marginTop: 4 }}>
                      <Txt v="caption" color="muted" style={{ fontWeight: '600' }}>
                        Face Liveliness Captures (चेहरा सत्यापन):
                      </Txt>
                      <Row gap={8}>
                        {[
                          { label: 'सीधा', url: straight?.fileUrl },
                          { label: 'बायाँ', url: left?.fileUrl },
                          { label: 'दायाँ', url: right?.fileUrl },
                        ].map((pose, idx) => (
                          <TouchableOpacity
                            key={idx}
                            disabled={!pose.url}
                            onPress={() => pose.url && setPreviewPhoto({ title: `${m.name} - ${pose.label}`, url: pose.url })}
                            accessibilityRole="button"
                            accessibilityLabel={`${m.name} ${pose.label} face photo`}
                            accessibilityState={{ disabled: !pose.url }}
                            style={{
                              flex: 1,
                              height: 52,
                              borderRadius: 8,
                              backgroundColor: isDark ? '#1E2337' : '#E2E8F0',
                              alignItems: 'center',
                              justifyContent: 'center',
                              overflow: 'hidden',
                            }}
                          >
                            {pose.url ? (
                              <KycMedia uri={pose.url} style={{ width: '100%', height: '100%' }} />
                            ) : (
                              <Txt v="caption" color="subtle">
                                {pose.label}
                              </Txt>
                            )}
                          </TouchableOpacity>
                        ))}
                      </Row>
                    </View>
                  </View>
                ) : (
                  <View style={{ padding: 8, borderRadius: 10, backgroundColor: isDark ? '#141829' : '#F1F5F9' }}>
                    <Txt v="caption" color="muted">
                      एजेंट ने अभी तक कोई KYC दस्तावेज़ सबमिट नहीं किए हैं।
                    </Txt>
                  </View>
                )}

                {(m.role === 'BROKER_AGENT' || (!delegated && m.role === 'SUB_BROKER_ADMIN') || m.id === user?.id) && <KycHistory member={m.id} />}
                {/* Action Buttons */}
                {user && canReviewPersonalKyc(user, m) && (
                  <Row gap={8} style={{ marginTop: 2 }}>
                    {m.kycStatus === 'PENDING' && (
                      <TouchableOpacity
                        disabled={!canApprove}
                        onPress={() => handleApprove(m)}
                        style={{
                          flex: 1,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6,
                          backgroundColor: '#10B981',
                          paddingVertical: 9,
                          borderRadius: 12,
                        }}
                      >
                        <CheckCircle2 size={16} color="#fff" />
                        <Txt v="small" style={{ color: '#fff', fontWeight: '600' }}>
                          Approve KYC
                        </Txt>
                      </TouchableOpacity>
                    )}

                    {m.kycStatus === 'PENDING' && (
                      <TouchableOpacity
                        disabled={!canApprove}
                        onPress={() => handleReject(m)}
                        style={{
                          flex: 1,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6,
                          backgroundColor: isDark ? '#3D1C24' : '#FEE2E2',
                          paddingVertical: 9,
                          borderRadius: 12,
                        }}
                      >
                        <XCircle size={16} color="#EF4444" />
                        <Txt v="small" style={{ color: '#EF4444', fontWeight: '600' }}>
                          Reject KYC
                        </Txt>
                      </TouchableOpacity>
                    )}
                  </Row>
                )}
              </Card>
            );
          }}
        />
      ) : (
        /* Firm KYC view */
        <ScrollView contentContainerStyle={{ padding: 12, gap: 10 }}>
          {(() => {
            const firm = firmQuery.data?.organization || user?.organization;
            const reraDoc = firmQuery.data?.reraDocument;
            const gstDoc = firmQuery.data?.gstDocument;
            const panDoc = firmQuery.data?.panDocument;
            const isVerified = firm?.verification === 'VERIFIED';
            const isPending = firm?.verification === 'PENDING';

            return (
              <Card style={{ padding: 18, gap: 14 }}>
                <Row gap={12} align="center">
                  <View
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 12,
                      backgroundColor: 'rgba(99,102,241,0.15)',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Building2 size={24} color={c.brand} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt v="bodyStrong" style={{ fontSize: 16 }}>
                      फर्म सत्यापन (Firm KYC)
                    </Txt>
                    <Txt v="caption" color="muted">
                      SuperAdmin द्वारा जाँचा और प्रमाणित किया जाता है
                    </Txt>
                  </View>
                </Row>

                <View style={{ gap: 10, padding: 14, borderRadius: 12, backgroundColor: isDark ? '#13172C' : '#F8FAFC' }}>
                  <Row justify="space-between">
                    <Txt v="caption" color="muted">
                      फर्म का नाम:
                    </Txt>
                    <Txt v="small" style={{ fontWeight: '600' }}>
                      {firm?.name || 'BrokerIQ Firm'}
                    </Txt>
                  </Row>
                  <Row justify="space-between">
                    <Txt v="caption" color="muted">
                      सत्यापन स्थिति:
                    </Txt>
                    <Badge
                      label={isVerified ? 'Verified by SuperAdmin' : isPending ? 'Under Review' : 'Unverified'}
                      color={isVerified ? '#10B981' : isPending ? '#F59E0B' : '#EF4444'}
                    />
                  </Row>
                </View>

                {/* Documents section */}
                <View style={{ gap: 8 }}>
                  <Txt v="caption" color="muted" style={{ fontWeight: '600', textTransform: 'uppercase' }}>
                    फर्म दस्तावेज़ व अनुमतियाँ
                  </Txt>

                  {/* RERA */}
                  <Card style={{ padding: 12, gap: 6, backgroundColor: isDark ? '#111528' : '#FFFFFF' }}>
                    <Row justify="space-between" align="center">
                      <Row gap={8} align="center">
                        <ShieldCheck size={16} color={c.brand} />
                        <Txt v="small" style={{ fontWeight: '600' }}>
                          RERA Registration
                        </Txt>
                      </Row>
                      {reraDoc?.fileUrl && (
                        <TouchableOpacity
                          onPress={() => setPreviewPhoto({ title: 'RERA Certificate', url: reraDoc.fileUrl })}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                        >
                          <Eye size={13} color={c.brand} />
                          <Txt v="caption" color="brand" style={{ fontWeight: '600' }}>
                            सर्टिफिकेट देखें
                          </Txt>
                        </TouchableOpacity>
                      )}
                    </Row>
                    <Txt v="caption" color="muted">
                      नंबर: {firm?.reraNumber || reraDoc?.docNumber || 'दर्ज नहीं'}
                    </Txt>
                  </Card>

                  {/* GST */}
                  <Card style={{ padding: 12, gap: 6, backgroundColor: isDark ? '#111528' : '#FFFFFF' }}>
                    <Row justify="space-between" align="center">
                      <Row gap={8} align="center">
                        <FileText size={16} color="#10B981" />
                        <Txt v="small" style={{ fontWeight: '600' }}>
                          GSTIN / Trade Tax
                        </Txt>
                      </Row>
                      {gstDoc?.fileUrl && (
                        <TouchableOpacity
                          onPress={() => setPreviewPhoto({ title: 'GST Certificate', url: gstDoc.fileUrl })}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                        >
                          <Eye size={13} color={c.brand} />
                          <Txt v="caption" color="brand" style={{ fontWeight: '600' }}>
                            सर्टिफिकेट देखें
                          </Txt>
                        </TouchableOpacity>
                      )}
                    </Row>
                    <Txt v="caption" color="muted">
                      नंबर: {firm?.gstNumber || gstDoc?.docNumber || 'दर्ज नहीं'}
                    </Txt>
                  </Card>

                  {/* PAN */}
                  {panDoc && (
                    <Card style={{ padding: 12, gap: 6, backgroundColor: isDark ? '#111528' : '#FFFFFF' }}>
                      <Row justify="space-between" align="center">
                        <Row gap={8} align="center">
                          <CreditCard size={16} color="#3B82F6" />
                          <Txt v="small" style={{ fontWeight: '600' }}>
                            Company PAN
                          </Txt>
                        </Row>
                        {panDoc.fileUrl && (
                          <TouchableOpacity
                            onPress={() => setPreviewPhoto({ title: 'Company PAN', url: panDoc.fileUrl })}
                            style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                          >
                            <Eye size={13} color={c.brand} />
                            <Txt v="caption" color="brand" style={{ fontWeight: '600' }}>
                              दस्तावेज़ देखें
                            </Txt>
                          </TouchableOpacity>
                        )}
                      </Row>
                      <Txt v="caption" color="muted">
                        नंबर: {panDoc.docNumber || 'दर्ज नहीं'}
                      </Txt>
                    </Card>
                  )}
                </View>
              </Card>
            );
          })()}
        </ScrollView>
      )}

      {/* Photo Preview Modal */}
      <Modal visible={!!rejectingMember} transparent animationType="fade" onRequestClose={() => setRejectingMember(null)}>
        <View style={{ flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,.75)', padding: 16 }}>
          <Card style={{ padding: 12, gap: 8 }}>
            <Txt v="bodyStrong">{rejectingMember?.name}: अस्वीकृति का कारण</Txt>
            <ChoiceField
              label="Reason"
              value={rejectReason || null}
              choices={[...KYC_CORRECTION_REASONS]}
              emptyLabel="Choose reason"
              onChange={(value) => {
                setRejectReason(value || '');
                setRejectConfirmed(false);
              }}
            />
            <TextInput
              value={rejectNote}
              onChangeText={setRejectNote}
              multiline
              maxLength={430}
              placeholder="कौन-सा document या जानकारी सुधारनी है?"
              placeholderTextColor={c.muted}
              style={{ minHeight: 90, color: c.fg, borderWidth: 1, borderColor: c.line, borderRadius: 10, padding: 10 }}
            />
            <Button
              size="sm"
              variant={rejectConfirmed ? 'primary' : 'secondary'}
              title={rejectConfirmed ? 'Rejection confirmed ✓' : 'Confirm rejection — keep documents and app access'}
              onPress={() => setRejectConfirmed(!rejectConfirmed)}
            />
            <Button
              title="Reject KYC"
              disabled={!rejectConfirmed || !rejectReason || (rejectReason === 'Other' && rejectNote.trim().length < 3) || reviewMutation.isPending}
              onPress={() =>
                reviewMutation.mutate({
                  agentId: rejectingMember.id,
                  status: 'REJECTED',
                  reviewNote: [rejectReason === 'Other' ? '' : rejectReason, rejectNote.trim()].filter(Boolean).join(': '),
                  revokeVerified: rejectingMember.kycStatus === 'VERIFIED',
                })
              }
            />
            <Button title="रद्द करें" variant="secondary" onPress={() => setRejectingMember(null)} />
          </Card>
        </View>
      </Modal>
      <Modal visible={!!previewPhoto} transparent animationType="fade" onRequestClose={() => setPreviewPhoto(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <TouchableOpacity
            onPress={() => setPreviewPhoto(null)}
            style={{ position: 'absolute', top: 50, right: 20, zIndex: 10, padding: 8, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.2)' }}
          >
            <X size={24} color="#fff" />
          </TouchableOpacity>
          {previewPhoto && (
            <View style={{ width: '100%', alignItems: 'center', gap: 12 }}>
              <Txt style={{ color: '#fff', fontWeight: '600', fontSize: 16 }}>{previewPhoto.title}</Txt>
              <KycMedia uri={previewPhoto.url} style={{ width: '100%', height: 380, borderRadius: 14 }} />
            </View>
          )}
        </View>
      </Modal>
    </BrokerScreen>
  );
}
