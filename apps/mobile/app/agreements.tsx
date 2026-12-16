import { useState } from 'react';
import { router } from 'expo-router';
import { Linking, Switch, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { FileSignature, Plus } from 'lucide-react-native';
import { agreementDigitalLabel, agreementPartyLabel, formatINR, type RentAgreementRecord } from '@brokeriq/shared';
import { api, post } from '@/lib/api';
import { showError } from '@/lib/hooks';
import { toast } from '@/lib/toast';
import { useTheme } from '@/lib/theme';
import { Badge, Button, Card, Empty, ErrorView, Header, Input, Loader, Row, Screen, Sheet, Txt } from '@/ui';
import { useFlag } from '@/lib/config';

/** Draft 11-month rent agreement PDF (opens in the browser via a short-lived link). */
export default function AgreementsScreen() {
  const { c } = useTheme();
  const q = useQuery({ queryKey: ['agreements'], queryFn: () => api<RentAgreementRecord[]>('/agreements') });
  const [sign, setSign] = useState<RentAgreementRecord | null>(null);
  const [digital, setDigital] = useState<RentAgreementRecord | null>(null);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const esignOn = useFlag('agreement_esign');
  const provider = useQuery({
    queryKey: ['agreement-digital-config'],
    queryFn: () => api<{ available: boolean }>('/agreements/digital-signing/config'),
    enabled: esignOn,
  });
  const refreshDigital = async (id: string) => {
    setRefreshing(id);
    try {
      await post(`/agreements/${id}/digital-sign/refresh`);
      await q.refetch();
    } catch (error) {
      showError(error);
    } finally {
      setRefreshing(null);
    }
  };
  const pdf = (id: string) =>
    post<{ url: string }>(`/agreements/${id}/link`)
      .then((r) => Linking.openURL(r.url))
      .catch(showError);
  return (
    <Screen edges={['top', 'bottom']}>
      <Header
        title="Rent agreement"
        subtitle="Draft PDF · e-stamp: egrashry.nic.in"
        right={<Button title="नया" size="sm" icon={<Plus size={15} color="#fff" />} onPress={() => router.push('/agreements/new')} />}
      />
      <Txt v="caption" color="muted">
        Standard template है, legal सलाह नहीं। e-stamp paper पर print करके sign करें; police verification: harsamay.gov.in
      </Txt>
      {q.isLoading ? (
        <Loader />
      ) : q.isError ? (
        <ErrorView error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data?.length ? (
        <Empty
          icon={<FileSignature size={26} color={c.brand} />}
          title="अभी कोई agreement नहीं"
          action={<Button title="Agreement बनाएँ" onPress={() => router.push('/agreements/new')} />}
        />
      ) : (
        q.data.map((a) => {
          const digitalPending = a.digitalSigning?.status === 'STARTING' || a.digitalSigning?.status === 'SENT';
          return (
            <Card key={a.id} style={{ padding: 14, gap: 4, marginTop: 10 }}>
              <Txt v="bodyStrong">{`${a.landlordName} → ${a.tenantName}`}</Txt>
              <Txt v="caption" color="muted" numberOfLines={1}>{`${a.propertyAddress} · ${formatINR(a.rent)}/month`}</Txt>
              <Row wrap gap={6}>
                <Badge label={'Version ' + a.version} color={c.brand} />
                <Badge
                  label={
                    agreementDigitalLabel(a) ??
                    (a.signStatus === 'SIGNED'
                      ? 'Confirmed'
                      : a.signStatus === 'SIGNING'
                        ? 'Awaiting confirmation'
                        : a.signStatus === 'SUPERSEDED'
                          ? 'Invitations closed'
                          : a.isLatest
                            ? 'Draft'
                            : 'Previous version')
                  }
                  color={a.signStatus === 'SIGNED' ? c.success : c.muted}
                />
              </Row>
              {(a.signStatus === 'SIGNING' || a.signStatus === 'SIGNED') && (
                <Row wrap gap={6}>
                  {(a.signatures ?? []).map((s) => (
                    <Badge
                      key={s.party}
                      label={`${s.party === 'LANDLORD' ? 'Landlord' : 'Tenant'} · ${agreementPartyLabel(s)}`}
                      color={s.signedAt ? c.success : c.warning}
                    />
                  ))}
                </Row>
              )}
              <Row wrap>
                <Button title="PDF खोलें" size="sm" variant="secondary" onPress={() => pdf(a.id)} />
                {a.isLatest && (
                  <Button
                    title="New version"
                    size="sm"
                    variant="secondary"
                    onPress={() => router.push({ pathname: '/agreements/new', params: { revise: a.id } })}
                  />
                )}
                {esignOn && a.isLatest && a.signStatus !== 'SIGNED' && !digitalPending && (
                  <Button title={a.signStatus === 'SIGNING' ? 'दोबारा भेजें' : 'OTP से sign करवाएँ'} size="sm" onPress={() => setSign(a)} />
                )}
                {esignOn && a.isLatest && a.signStatus === 'DRAFT' && !a.digitalSigning && provider.data?.available && (
                  <Button title="Digital signature" size="sm" variant="secondary" onPress={() => setDigital(a)} />
                )}
                {esignOn && digitalPending && (
                  <Button title="Refresh signing status" size="sm" loading={refreshing === a.id} onPress={() => void refreshDigital(a.id)} />
                )}
              </Row>
            </Card>
          );
        })
      )}
      <SignSheet key={sign?.id ?? 'closed'} agreement={sign} onClose={() => setSign(null)} onSent={() => q.refetch()} />
      {digital && <DigitalSignSheet agreement={digital} onClose={() => setDigital(null)} onSent={() => q.refetch()} />}
    </Screen>
  );
}

function DigitalSignSheet({ agreement, onClose, onSent }: { agreement: RentAgreementRecord; onClose: () => void; onSent: () => void }) {
  const [landlordEmail, setLandlord] = useState('');
  const [tenantEmail, setTenant] = useState('');
  const [consentToSendAgreement, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await post(`/agreements/${agreement.id}/digital-sign`, { landlordEmail: landlordEmail.trim(), tenantEmail: tenantEmail.trim(), consentToSendAgreement });
      toast.success('Digital signature request recorded');
      onClose();
    } catch (error) {
      showError(error);
    } finally {
      onSent();
      setBusy(false);
    }
  };
  return (
    <Sheet open onClose={onClose} title="Digital signature">
      <View style={{ gap: 12 }}>
        <Input
          label={`Landlord email · ${agreement.landlordName}`}
          autoCapitalize="none"
          keyboardType="email-address"
          value={landlordEmail}
          onChangeText={setLandlord}
        />
        <Input
          label={`Tenant email · ${agreement.tenantName}`}
          autoCapitalize="none"
          keyboardType="email-address"
          value={tenantEmail}
          onChangeText={setTenant}
        />
        <Row gap={12}>
          <Switch value={consentToSendAgreement} onValueChange={setConsent} accessibilityLabel="Allow agreement and signer emails to be sent to eMudhra" />
          <View style={{ flex: 1 }}>
            <Txt v="small">I have permission to send this agreement and the signer emails to eMudhra for digital signing.</Txt>
          </View>
        </Row>
        <Button
          title="Send for digital signing"
          loading={busy}
          disabled={!landlordEmail.trim() || !tenantEmail.trim() || !consentToSendAgreement}
          onPress={() => void send()}
        />
      </View>
    </Sheet>
  );
}

/** Both parties get a link (email, or the firm's own WhatsApp when there is no email) to read the agreement and confirm it with an OTP. */
function SignSheet({ agreement, onClose, onSent }: { agreement: RentAgreementRecord | null; onClose: () => void; onSent: () => void }) {
  const [f, setF] = useState({
    landlordEmail: agreement?.signatures?.find((party) => party.party === 'LANDLORD')?.email ?? '',
    tenantEmail: agreement?.signatures?.find((party) => party.party === 'TENANT')?.email ?? '',
  });
  const [busy, setBusy] = useState(false);
  const reachable = (email: string, phone?: string | null) => !!email || !!phone;
  // Parties the firm's WhatsApp couldn't reach (24h window): forwarded from the broker's own WhatsApp.
  const [manual, setManual] = useState<{ party: string; name: string; waLink: string }[]>([]);
  const close = () => (setManual([]), onClose());
  const send = async () => {
    if (!agreement) return;
    setBusy(true);
    try {
      const r = await post<{ manual?: { party: string; name: string; waLink: string }[]; failed?: string[] }>(`/agreements/${agreement.id}/sign`, f);
      onSent();
      setManual(r.manual ?? []);
      if (r.failed?.length) {
        toast.error(`Invitation delivery failed: ${r.failed.map((side) => (side === 'LANDLORD' ? 'Landlord' : 'Tenant')).join(', ')}`);
        return;
      }
      if (r.manual?.length) {
        toast.success('Link तैयार — नीचे के button से अपने WhatsApp से भेजें');
        return;
      }
      toast.success('Confirmation invitations sent');
      close();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={!!agreement} onClose={close} title="OTP से sign करवाएँ">
      {manual.length > 0 && (
        <View style={{ gap: 8, marginBottom: 12 }}>
          <Txt v="small">इन्होंने पिछले 24 घंटे में आपके business WhatsApp पर message नहीं किया, इसलिए link अपने WhatsApp से भेजें:</Txt>
          {manual.map((m) => (
            <Button key={m.party} title={`WhatsApp: ${m.name}`} variant="secondary" onPress={() => Linking.openURL(m.waLink)} />
          ))}
        </View>
      )}
      <Input
        label={`Landlord email${agreement ? ` (${agreement.landlordName})` : ''}${agreement?.landlordPhone ? ' — optional' : ''}`}
        value={f.landlordEmail}
        onChangeText={(v) => setF({ ...f, landlordEmail: v.trim() })}
        keyboardType="email-address"
        autoCapitalize="none"
      />
      <Input
        label={`Tenant email${agreement ? ` (${agreement.tenantName})` : ''}${agreement?.tenantPhone ? ' — optional' : ''}`}
        value={f.tenantEmail}
        onChangeText={(v) => setF({ ...f, tenantEmail: v.trim() })}
        keyboardType="email-address"
        autoCapitalize="none"
        containerStyle={{ marginTop: 10 }}
      />
      <Txt v="caption" color="muted" style={{ marginTop: 8 }}>
        Email न हो तो link और OTP आपकी firm के अपने WhatsApp से जाएँगे। Final PDF में confirmation certificate (समय, IP, SHA-256) जुड़ता है। यह stamp duty /
        registration की जगह नहीं लेता।
      </Txt>
      <Button
        title="Link भेजें"
        full
        loading={busy}
        disabled={!agreement || !reachable(f.landlordEmail, agreement.landlordPhone) || !reachable(f.tenantEmail, agreement.tenantPhone)}
        onPress={send}
        style={{ marginTop: 12 }}
      />
    </Sheet>
  );
}
