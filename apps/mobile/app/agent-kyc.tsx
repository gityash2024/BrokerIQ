import { toast } from '@/lib/toast';
import { captureGuidedFaces, hasPendingFaceCaptures, discardFaceCaptures } from '@/lib/native-face-capture';
import { KycHistory } from '@/launch/kyc-history';
import { KycMedia } from '@/launch/kyc-media';
import { useState, useEffect, useRef } from 'react';
import { Alert, Modal, TextInput, TouchableOpacity, View } from 'react-native';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { requestCameraPermissionsAsync } from 'expo-image-picker';
import { getDocumentAsync } from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Building2, CheckCircle2, Clock, CreditCard, Eye, FileText, Camera, ShieldCheck, ShieldAlert, Shield, Upload, UserCheck, X } from 'lucide-react-native';
import { BrokerScreen } from '@/launch/screen';
import { Txt, Button, Card, Badge, Row, ErrorView, Loader } from '@/ui';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/lib/auth';
import { api, post, uploadUri, captureAccountContext, assertAccountContext } from '@/lib/api';
import { hasDelegatedAccess, moduleAllowed } from '@brokeriq/shared';
import { useConfig } from '@/lib/config';

interface KycResponse {
  status: 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  aadhaarNumber: string | null;
  aadhaarPhotoUrl: string | null;
  panNumber: string | null;
  panPhotoUrl: string | null;
  livelinessStraightUrl: string | null;
  livelinessLeftUrl: string | null;
  livelinessRightUrl: string | null;
  reviewNote: string | null;
  reviewedAt: string | null;
}

export default function AgentKycScreen({ onOpenTeam }: { onOpenTeam?: () => void } = {}) {
  const { c, isDark } = useTheme();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<'my' | 'firm'>('my');
  const [reVerify, setReVerify] = useState(false);
  const config = useConfig();
  const canViewFirm = user?.role !== 'SUB_BROKER_ADMIN' || (hasDelegatedAccess(user, 'kyc', 'view') && moduleAllowed(config.modules, 'kyc', 'BROKER_ADMIN'));
  const firmTab = activeTab === 'firm' && canViewFirm;
  const [previewPhoto, setPreviewPhoto] = useState<{ title: string; url: string } | null>(null);

  const kycQuery = useQuery({
    queryKey: ['agent-kyc-mine-mobile'],
    queryFn: () => api<KycResponse>('/broker/team/agent-kyc/mine'),
  });

  const workflowQuery = useQuery({
    queryKey: ['native-kyc-workflow-mine', user?.id],
    queryFn: () => api<{ request: { reason: string; requestedAt: string } | null }>('/broker/team/agent-kyc/workflow/mine'),
  });

  const firmQuery = useQuery({
    queryKey: ['firm-kyc-agent-mobile'],
    queryFn: () => api<any>('/broker/firm-kyc'),
    enabled: firmTab,
  });

  const [aadhaarNumber, setAadhaarNumber] = useState('');
  const [aadhaarPhotoUrl, setAadhaarPhotoUrl] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [panPhotoUrl, setPanPhotoUrl] = useState('');

  const [straightUrl, setStraightUrl] = useState<string | null>(null);
  const [leftUrl, setLeftUrl] = useState<string | null>(null);
  const [rightUrl, setRightUrl] = useState<string | null>(null);

  const choosingDocument = useRef(false);
  const [uploadingAadhaar, setUploadingAadhaar] = useState(false);
  const [uploadingPan, setUploadingPan] = useState(false);
  const [uploadingPose, setUploadingPose] = useState<string | null>(null);
  const [retryFaceUpload, setRetryFaceUpload] = useState(false);

  const kyc = kycQuery.data;
  const verified = kyc?.status === 'VERIFIED';
  const isVerified = verified && !reVerify;
  const isPending = kyc?.status === 'PENDING';
  const isRejected = kyc?.status === 'REJECTED';

  const toggleReVerification = () => {
    if (reVerify && kyc) {
      setAadhaarNumber(kyc.aadhaarNumber ?? '');
      setAadhaarPhotoUrl(kyc.aadhaarPhotoUrl ?? '');
      setPanNumber(kyc.panNumber ?? '');
      setPanPhotoUrl(kyc.panPhotoUrl ?? '');
      setStraightUrl(kyc.livelinessStraightUrl);
      setLeftUrl(kyc.livelinessLeftUrl);
      setRightUrl(kyc.livelinessRightUrl);
    }
    setReVerify(!reVerify);
  };

  useEffect(() => {
    if (kyc) {
      if (kyc.aadhaarNumber) setAadhaarNumber(kyc.aadhaarNumber);
      if (kyc.aadhaarPhotoUrl) setAadhaarPhotoUrl(kyc.aadhaarPhotoUrl);
      if (kyc.panNumber) setPanNumber(kyc.panNumber);
      if (kyc.panPhotoUrl) setPanPhotoUrl(kyc.panPhotoUrl);
      if (kyc.livelinessStraightUrl) setStraightUrl(kyc.livelinessStraightUrl);
      if (kyc.livelinessLeftUrl) setLeftUrl(kyc.livelinessLeftUrl);
      if (kyc.livelinessRightUrl) setRightUrl(kyc.livelinessRightUrl);
    }
  }, [kyc]);

  const submitMutation = useMutation({
    mutationFn: (body: any) => post('/broker/team/agent-kyc', body),
    onSuccess: () => {
      setReVerify(false);
      Alert.alert('KYC सबमिट हो गया ✅', 'आपका Agent KYC सफलतापूर्वक सबमिट हो चुका है। ब्रोकर एडमिन इसे जल्द वेरिफाई करेंगे।');
      queryClient.invalidateQueries({ queryKey: ['agent-kyc-mine-mobile'] });
      queryClient.invalidateQueries({ queryKey: ['native-kyc-workflow-mine'] });
    },
    onError: (err: any) => {
      Alert.alert('त्रुटि', err?.message || 'KYC सबमिट नहीं हो सका');
    },
  });

  // Pick/Capture Document (Aadhaar / PAN)
  const pickDocument = async (type: 'aadhaar' | 'pan') => {
    if (isVerified || choosingDocument.current) return;
    choosingDocument.current = true;
    const owner = captureAccountContext();
    const setUploading = type === 'aadhaar' ? setUploadingAadhaar : setUploadingPan;
    const setPhoto = type === 'aadhaar' ? setAadhaarPhotoUrl : setPanPhotoUrl;
    let file: File | undefined;
    try {
      const supported = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
      const result = await getDocumentAsync({ type: supported, copyToCacheDirectory: true });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) return;
      file = new File(asset.uri);
      const mime = asset.mimeType?.toLowerCase();
      if (!mime || !supported.includes(mime)) throw new Error('JPG, PNG, WebP या PDF document चुनें।');
      assertAccountContext(owner);
      setUploading(true);
      const { url } = await uploadUri(asset.uri, 'kyc', mime);
      assertAccountContext(owner);
      setPhoto(url);
    } catch (error) {
      Alert.alert('Upload Error', error instanceof Error ? error.message : 'दस्तावेज़ अपलोड नहीं हो पाया');
    } finally {
      try {
        file?.delete();
      } catch {
        /* The OS may already have removed the temporary cache file. */
      }
      choosingDocument.current = false;
      setUploading(false);
    }
  };

  // The guided native activity requires a live blink and every pose, then review/retake.
  const capturePose = async (_pose: 'STRAIGHT' | 'LEFT' | 'RIGHT') => {
    if (isVerified || !user || uploadingPose) return;
    try {
      const { status } = await requestCameraPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('कैमरा परमिशन आवश्यक', 'चेहरे की तस्वीरें लेने के लिए कैमरा परमिशन दें।');
        return;
      }
      setUploadingPose('ALL');
      const result = await captureGuidedFaces(user.id, isDark);
      if (!result) return;
      setStraightUrl(result.straightUrl);
      setLeftUrl(result.leftUrl);
      setRightUrl(result.rightUrl);
      setRetryFaceUpload(false);
    } catch (error: any) {
      setRetryFaceUpload(hasPendingFaceCaptures(user.id));
      Alert.alert('Face capture', error?.message || 'कैप्चर पूरा नहीं हो सका। दोबारा कोशिश करें।');
    } finally {
      setUploadingPose(null);
    }
  };

  const handleSubmit = () => {
    const cleanAadhaar = (aadhaarNumber || kyc?.aadhaarNumber || '').replace(/\D/g, '');
    if (!/^\d{12}$/.test(cleanAadhaar)) {
      Alert.alert('अमान्य आधार नंबर', 'कृपया ठीक 12 अंकों का आधार कार्ड नंबर दर्ज करें।');
      return;
    }
    const finalAadhaarDoc = aadhaarPhotoUrl || kyc?.aadhaarPhotoUrl;
    if (!finalAadhaarDoc) {
      Alert.alert('दस्तावेज़ आवश्यक', 'कृपया आधार कार्ड की फ़ोटो अपलोड करें।');
      return;
    }

    const cleanPan = (panNumber || kyc?.panNumber || '').trim().toUpperCase();
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(cleanPan)) {
      Alert.alert('अमान्य पैन नंबर', 'कृपया मान्य 10 अक्षरों का पैन कार्ड नंबर दर्ज करें (उदा: ABCDE1234F)।');
      return;
    }
    const finalPanDoc = panPhotoUrl || kyc?.panPhotoUrl;
    if (!finalPanDoc) {
      Alert.alert('दस्तावेज़ आवश्यक', 'कृपया पैन कार्ड की फ़ोटो अपलोड करें।');
      return;
    }

    const finalStraight = straightUrl || kyc?.livelinessStraightUrl;
    const finalLeft = leftUrl || kyc?.livelinessLeftUrl;
    const finalRight = rightUrl || kyc?.livelinessRightUrl;

    if (!finalStraight || !finalLeft || !finalRight) {
      Alert.alert('फ़ेस लाइवलीनेस अधूरी', 'कृपया चेहरे के तीनों कोण (सामने, बाईं ओर, दाईं ओर) कैप्चर करें।');
      return;
    }

    submitMutation.mutate({
      aadhaarNumber: cleanAadhaar,
      aadhaarPhotoUrl: finalAadhaarDoc,
      panNumber: cleanPan,
      panPhotoUrl: finalPanDoc,
      livelinessStraightUrl: finalStraight,
      livelinessLeftUrl: finalLeft,
      livelinessRightUrl: finalRight,
      ...(reVerify && verified ? { replaceVerified: true } : {}),
    });
  };

  const currentAadhaar = aadhaarNumber || kyc?.aadhaarNumber || '';
  const currentAadhaarDoc = aadhaarPhotoUrl || kyc?.aadhaarPhotoUrl || '';
  const currentPan = panNumber || kyc?.panNumber || '';
  const currentPanDoc = panPhotoUrl || kyc?.panPhotoUrl || '';

  if (kycQuery.isError || kycQuery.isPending) {
    return (
      <BrokerScreen title="My KYC">
        <View style={{ padding: 16 }}>{kycQuery.isError ? <ErrorView error={kycQuery.error} onRetry={() => kycQuery.refetch()} /> : <Loader />}</View>
      </BrokerScreen>
    );
  }

  return (
    <BrokerScreen
      title="KYC"
      subtitle={!firmTab ? 'आधार, पैन व फ़ेस लाइवलीनेस सत्यापन' : 'फर्म का सत्यापन व RERA लाइसेंस'}
      action={onOpenTeam ? <Button title="Team KYC" size="sm" variant="secondary" onPress={onOpenTeam} /> : undefined}
    >
      <KycHistory />
      {/* Tab Switch Pills */}
      <View style={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 }}>
        <Row gap={8}>
          <TouchableOpacity
            onPress={() => setActiveTab('my')}
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              paddingVertical: 10,
              borderRadius: 14,
              backgroundColor: activeTab === 'my' ? c.brand : isDark ? '#1C2138' : '#F1F5F9',
            }}
          >
            <UserCheck size={16} color={activeTab === 'my' ? '#fff' : c.muted} />
            <Txt v="small" style={{ fontWeight: '800', color: activeTab === 'my' ? '#fff' : c.fg }}>
              My KYC
            </Txt>
          </TouchableOpacity>

          {
            <TouchableOpacity
              onPress={() => (canViewFirm ? setActiveTab('firm') : toast.info('Ask your Broker Admin for firm KYC access.'))}
              style={{
                flex: 1,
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
              <Txt v="small" style={{ fontWeight: '800', color: activeTab === 'firm' ? '#fff' : c.fg }}>
                Firm KYC
              </Txt>
            </TouchableOpacity>
          }
        </Row>
      </View>

      {firmTab ? (
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 50 }}>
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
                      SuperAdmin द्वारा प्रमाणित
                    </Txt>
                  </View>
                </Row>

                <View style={{ gap: 10, padding: 14, borderRadius: 12, backgroundColor: isDark ? '#13172C' : '#F8FAFC' }}>
                  <Row justify="space-between">
                    <Txt v="caption" color="muted">
                      फर्म का नाम:
                    </Txt>
                    <Txt v="small" style={{ fontWeight: '700' }}>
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
                  <Txt v="caption" color="muted" style={{ fontWeight: '800', textTransform: 'uppercase' }}>
                    फर्म दस्तावेज़ व अनुमतियाँ
                  </Txt>

                  {/* RERA */}
                  <Card style={{ padding: 12, gap: 6, backgroundColor: isDark ? '#111528' : '#FFFFFF' }}>
                    <Row justify="space-between" align="center">
                      <Row gap={8} align="center">
                        <ShieldCheck size={16} color={c.brand} />
                        <Txt v="small" style={{ fontWeight: '700' }}>
                          RERA Registration
                        </Txt>
                      </Row>
                      {reraDoc?.fileUrl && (
                        <TouchableOpacity
                          onPress={() => setPreviewPhoto({ title: 'RERA Certificate', url: reraDoc.fileUrl })}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                        >
                          <Eye size={13} color={c.brand} />
                          <Txt v="caption" color="brand" style={{ fontWeight: '800' }}>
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
                        <Txt v="small" style={{ fontWeight: '700' }}>
                          GSTIN / Trade Tax
                        </Txt>
                      </Row>
                      {gstDoc?.fileUrl && (
                        <TouchableOpacity
                          onPress={() => setPreviewPhoto({ title: 'GST Certificate', url: gstDoc.fileUrl })}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                        >
                          <Eye size={13} color={c.brand} />
                          <Txt v="caption" color="brand" style={{ fontWeight: '800' }}>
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
                          <Txt v="small" style={{ fontWeight: '700' }}>
                            Company PAN
                          </Txt>
                        </Row>
                        {panDoc.fileUrl && (
                          <TouchableOpacity
                            onPress={() => setPreviewPhoto({ title: 'Company PAN', url: panDoc.fileUrl })}
                            style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                          >
                            <Eye size={13} color={c.brand} />
                            <Txt v="caption" color="brand" style={{ fontWeight: '800' }}>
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
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 14, paddingBottom: 50 }}>
          {/* Status Card */}
          {verified && reVerify ? null : isVerified ? (
            <View
              style={{
                padding: 16,
                borderRadius: 14,
                backgroundColor: 'rgba(16,185,129,0.12)',
                borderWidth: 1,
                borderColor: 'rgba(16,185,129,0.3)',
                gap: 6,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ShieldCheck size={22} color="#10B981" />
                <Txt style={{ fontSize: 16, fontWeight: '900', color: '#10B981' }}>KYC Verified • सत्यापित</Txt>
              </View>
              <Txt v="small" style={{ color: isDark ? '#A7F3D0' : '#065F46' }}>
                आपके सभी पहचान दस्तावेज़ स्वीकृत हैं। आप वेरिफाइड एजेंट के रूप में प्रमाणित हैं।
              </Txt>
            </View>
          ) : isPending ? (
            <View
              style={{
                padding: 16,
                borderRadius: 14,
                backgroundColor: 'rgba(245,158,11,0.12)',
                borderWidth: 1,
                borderColor: 'rgba(245,158,11,0.3)',
                gap: 6,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Clock size={22} color="#F59E0B" />
                <Txt style={{ fontSize: 16, fontWeight: '900', color: '#F59E0B' }}>Under Review • समीक्षा जारी है</Txt>
              </View>
              <Txt v="small" style={{ color: isDark ? '#FDE68A' : '#92400E' }}>
                दस्तावेज़ जमा हो चुके हैं। ब्रोकर एडमिन की समीक्षा के बाद स्थिति अपडेट होगी।
              </Txt>
            </View>
          ) : isRejected ? (
            <View
              style={{
                padding: 16,
                borderRadius: 14,
                backgroundColor: 'rgba(239,68,68,0.12)',
                borderWidth: 1,
                borderColor: 'rgba(239,68,68,0.3)',
                gap: 6,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ShieldAlert size={22} color="#EF4444" />
                <Txt style={{ fontSize: 16, fontWeight: '900', color: '#EF4444' }}>KYC Rejected • अस्वीकृत</Txt>
              </View>
              <Txt v="small" style={{ color: isDark ? '#FECACA' : '#991B1B' }}>
                कारण: {kyc?.reviewNote || 'दस्तावेज़ साफ़ नहीं थे या जानकारी मेल नहीं खाती।'}
              </Txt>
              <Txt v="caption" style={{ color: isDark ? '#FCA5A5' : '#B91C1C' }}>
                कृपया सही जानकारी व नई फ़ोटो के साथ पुनः सबमिट करें।
              </Txt>
            </View>
          ) : (
            <View
              style={{
                padding: 16,
                borderRadius: 14,
                backgroundColor: isDark ? '#13172C' : '#FFFFFF',
                borderWidth: 1,
                borderColor: c.line,
                gap: 4,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Shield size={20} color={c.muted} />
                <Txt style={{ fontSize: 15, fontWeight: '800', color: c.fg }}>पहचान सत्यापन आवश्यक</Txt>
              </View>
              <Txt v="small" color="muted">
                कृपया नीचे आधार नंबर, पैन नंबर व 3-स्टेप चेहरा सत्यापन पूरा करें।
              </Txt>
            </View>
          )}

          {verified && (user?.role === 'SUB_BROKER_ADMIN' || workflowQuery.data?.request) && (
            <Card style={{ padding: 14, gap: 8 }}>
              <Txt v="small" color="muted">
                {reVerify
                  ? 'Update a document or capture new face photos. Submission starts a new review.'
                  : 'Update your identity documents if a new verification is needed.'}
              </Txt>
              <Button
                size="sm"
                variant="secondary"
                title={reVerify ? 'Cancel re-verification' : 'Re-verify KYC'}
                disabled={submitMutation.isPending || uploadingAadhaar || uploadingPan || !!uploadingPose}
                onPress={toggleReVerification}
              />
            </Card>
          )}
          {workflowQuery.data?.request && (
            <Card style={{ padding: 14, gap: 8 }}>
              <Txt v="bodyStrong">Documents requested again</Txt>
              <Txt v="small">{workflowQuery.data.request.reason}</Txt>
              <Txt v="caption" color="muted">
                Existing documents and history remain available. Update the requested documents and submit for a new review.
              </Txt>
            </Card>
          )}
          {/* Section 1: Aadhaar Card */}
          <View
            style={{
              borderRadius: 22,
              padding: 16,
              backgroundColor: isDark ? '#121524' : '#FFFFFF',
              borderWidth: 1,
              borderColor: c.line,
              gap: 12,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <CreditCard size={18} color="#F97316" />
              <Txt style={{ fontSize: 15, fontWeight: '800', color: c.fg }}>1. Aadhaar Card • आधार कार्ड</Txt>
            </View>

            <View style={{ gap: 4 }}>
              <Txt v="caption" color="muted" style={{ fontWeight: '700' }}>
                आधार नंबर (12 Digits)
              </Txt>
              <TextInput
                value={currentAadhaar}
                editable={!isVerified}
                keyboardType="numeric"
                maxLength={14}
                placeholder="XXXX XXXX XXXX"
                placeholderTextColor={c.muted}
                onChangeText={(t) => {
                  const raw = t.replace(/\D/g, '').slice(0, 12);
                  const formatted = raw.replace(/(\d{4})(?=\d)/g, '$1 ');
                  setAadhaarNumber(formatted);
                }}
                style={{
                  height: 48,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: currentAadhaar.replace(/\D/g, '').length === 12 ? '#10B981' : c.line,
                  backgroundColor: isDark ? '#0A0D1A' : '#F9FAFB',
                  paddingHorizontal: 14,
                  fontSize: 15,
                  fontWeight: '700',
                  color: c.fg,
                  fontFamily: 'monospace',
                  letterSpacing: 1,
                }}
              />
            </View>

            <View style={{ gap: 6 }}>
              <Txt v="caption" color="muted" style={{ fontWeight: '700' }}>
                आधार कार्ड फ़ोटो / डॉक्यूमेंट
              </Txt>
              {currentAadhaarDoc ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, borderWidth: 1, borderColor: c.line, padding: 8 }}>
                  <KycMedia thumbnail uri={currentAadhaarDoc} style={{ width: 50, height: 50, borderRadius: 8 }} />
                  <View style={{ flex: 1 }}>
                    <Txt style={{ fontSize: 12, fontWeight: '700', color: '#10B981' }}>दस्तावेज़ संलग्न ✅</Txt>
                    <Txt v="caption" color="muted" numberOfLines={1}>
                      Private document · देखें
                    </Txt>
                  </View>
                  {!isVerified && (
                    <TouchableOpacity onPress={() => pickDocument('aadhaar')} style={{ paddingHorizontal: 10, paddingVertical: 6 }}>
                      <Txt style={{ color: c.brand, fontSize: 12, fontWeight: '700' }}>बदलें</Txt>
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                <TouchableOpacity
                  disabled={isVerified || uploadingAadhaar}
                  onPress={() => pickDocument('aadhaar')}
                  style={{
                    height: 44,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderStyle: 'dashed',
                    borderColor: c.line,
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexDirection: 'row',
                    gap: 8,
                  }}
                >
                  <Upload size={16} color={c.muted} />
                  <Txt v="small" style={{ fontWeight: '700', color: c.fg }}>
                    {uploadingAadhaar ? 'अपलोड हो रहा है...' : 'आधार फ़ोटो चुनें (Upload)'}
                  </Txt>
                </TouchableOpacity>
              )}
            </View>
          </View>

          {/* Section 2: PAN Card */}
          <View
            style={{
              borderRadius: 22,
              padding: 16,
              backgroundColor: isDark ? '#121524' : '#FFFFFF',
              borderWidth: 1,
              borderColor: c.line,
              gap: 12,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <FileText size={18} color="#6366F1" />
              <Txt style={{ fontSize: 15, fontWeight: '800', color: c.fg }}>2. PAN Card • पैन कार्ड</Txt>
            </View>

            <View style={{ gap: 4 }}>
              <Txt v="caption" color="muted" style={{ fontWeight: '700' }}>
                पैन नंबर (Format: ABCDE1234F)
              </Txt>
              <TextInput
                value={currentPan}
                editable={!isVerified}
                autoCapitalize="characters"
                maxLength={10}
                placeholder="ABCDE1234F"
                placeholderTextColor={c.muted}
                onChangeText={(t) => setPanNumber(t.toUpperCase())}
                style={{
                  height: 48,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(currentPan) ? '#10B981' : c.line,
                  backgroundColor: isDark ? '#0A0D1A' : '#F9FAFB',
                  paddingHorizontal: 14,
                  fontSize: 15,
                  fontWeight: '700',
                  color: c.fg,
                  fontFamily: 'monospace',
                  letterSpacing: 1,
                }}
              />
            </View>

            <View style={{ gap: 6 }}>
              <Txt v="caption" color="muted" style={{ fontWeight: '700' }}>
                पैन कार्ड फ़ोटो / डॉक्यूमेंट
              </Txt>
              {currentPanDoc ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, borderWidth: 1, borderColor: c.line, padding: 8 }}>
                  <KycMedia thumbnail uri={currentPanDoc} style={{ width: 50, height: 50, borderRadius: 8 }} />
                  <View style={{ flex: 1 }}>
                    <Txt style={{ fontSize: 12, fontWeight: '700', color: '#10B981' }}>दस्तावेज़ संलग्न ✅</Txt>
                    <Txt v="caption" color="muted" numberOfLines={1}>
                      Private document · देखें
                    </Txt>
                  </View>
                  {!isVerified && (
                    <TouchableOpacity onPress={() => pickDocument('pan')} style={{ paddingHorizontal: 10, paddingVertical: 6 }}>
                      <Txt style={{ color: c.brand, fontSize: 12, fontWeight: '700' }}>बदलें</Txt>
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                <TouchableOpacity
                  disabled={isVerified || uploadingPan}
                  onPress={() => pickDocument('pan')}
                  style={{
                    height: 44,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderStyle: 'dashed',
                    borderColor: c.line,
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexDirection: 'row',
                    gap: 8,
                  }}
                >
                  <Upload size={16} color={c.muted} />
                  <Txt v="small" style={{ fontWeight: '700', color: c.fg }}>
                    {uploadingPan ? 'अपलोड हो रहा है...' : 'पैन फ़ोटो चुनें (Upload)'}
                  </Txt>
                </TouchableOpacity>
              )}
            </View>
          </View>

          {/* Section 3: Guided Face Capture (3 Poses) */}
          <View
            style={{
              borderRadius: 22,
              padding: 16,
              backgroundColor: isDark ? '#121524' : '#FFFFFF',
              borderWidth: 1,
              borderColor: c.line,
              gap: 12,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Camera size={18} color="#10B981" />
                <Txt style={{ fontSize: 15, fontWeight: '800', color: c.fg }}>3. Guided Face Capture (3 Poses)</Txt>
              </View>
              {straightUrl && leftUrl && rightUrl && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <CheckCircle2 size={14} color="#10B981" />
                  <Txt style={{ fontSize: 11, fontWeight: '700', color: '#10B981' }}>3/3 Complete</Txt>
                </View>
              )}
            </View>

            <Txt v="caption" color="muted">
              सत्यापन हेतु सेल्फी कैमरे से 3 अलग कोणों में अपना चेहरा कैप्चर करें
            </Txt>

            {/* 3 Pose Cards */}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {[
                { key: 'STRAIGHT' as const, label: 'Straight', hint: 'सामने देखें', url: straightUrl },
                { key: 'LEFT' as const, label: 'Turn Left', hint: 'बाईं तरफ', url: leftUrl },
                { key: 'RIGHT' as const, label: 'Turn Right', hint: 'दाईं तरफ', url: rightUrl },
              ].map((pose) => (
                <View
                  key={pose.key}
                  style={{
                    flex: 1,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: pose.url ? '#10B981' : c.line,
                    backgroundColor: isDark ? '#0A0D1A' : '#F9FAFB',
                    padding: 8,
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <View
                    style={{
                      width: '100%',
                      aspectRatio: 1,
                      borderRadius: 10,
                      overflow: 'hidden',
                      backgroundColor: isDark ? '#171B30' : '#E5E7EB',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {pose.url ? <KycMedia uri={pose.url} style={{ width: '100%', height: '100%' }} /> : <Camera size={24} color={c.muted} />}
                    {pose.url && (
                      <View style={{ position: 'absolute', top: 4, right: 4, backgroundColor: '#10B981', borderRadius: 99, padding: 2 }}>
                        <CheckCircle2 size={12} color="#fff" />
                      </View>
                    )}
                  </View>

                  <Txt style={{ fontSize: 11, fontWeight: '800', color: c.fg }}>{pose.label}</Txt>
                  <Txt style={{ fontSize: 10, color: c.muted }}>{pose.hint}</Txt>
                </View>
              ))}
            </View>
            {!isVerified && (
              <Button
                title={
                  retryFaceUpload
                    ? 'कैप्चर की हुई फ़ोटो upload दोबारा करें'
                    : straightUrl && leftUrl && rightUrl
                      ? 'तीनों face poses दोबारा लें'
                      : 'तीनों face poses कैप्चर करें'
                }
                loading={!!uploadingPose}
                onPress={() => capturePose('STRAIGHT')}
              />
            )}
            {retryFaceUpload && !!user && (
              <Button
                title="नई captures लें"
                variant="secondary"
                disabled={!!uploadingPose}
                onPress={async () => {
                  await discardFaceCaptures(user.id);
                  setRetryFaceUpload(false);
                  capturePose('STRAIGHT');
                }}
              />
            )}
          </View>

          {/* Submit Button */}
          {!isVerified && (
            <Button
              size="lg"
              variant="primary"
              title={isRejected ? 'सुधार कर पुनः सबमिट करें' : 'KYC सबमिट करें (Submit KYC)'}
              loading={submitMutation.isPending}
              disabled={!!uploadingPose}
              onPress={handleSubmit}
              style={{ marginTop: 8 }}
            />
          )}
        </ScrollView>
      )}

      {/* Photo Preview Modal */}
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
              <Txt style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>{previewPhoto.title}</Txt>
              <KycMedia uri={previewPhoto.url} style={{ width: '100%', height: 380, borderRadius: 14 }} />
            </View>
          )}
        </View>
      </Modal>
    </BrokerScreen>
  );
}
