import { formatUiDateTime } from '@brokeriq/shared';
import { Linking, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { CalendarCheck, MessageCircle, Video, Wallet, XCircle } from 'lucide-react-native';
import { formatINR, whatsappLink, type VisitTokenRecord } from '@brokeriq/shared';
import { api, patch } from '@/lib/api';
import { showError } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { useFlag } from '@/lib/config';
import { TokenProofAction } from '@/components/token-proof-action';
import { Badge, Button, Card, Empty, ErrorView, Header, Loader, Row, Screen, SectionTitle, Txt } from '@/ui';

const TOKEN: Record<string, [string, string]> = {
  CLAIMED: ['Broker की पुष्टि बाकी', '#F59E0B'],
  RECEIVED: ['Broker ने पुष्टि की', '#10B981'],
  REFUNDED: ['Refund', '#0EA5E9'],
  CANCELLED: ['Cancelled', '#94A3B8'],
};
const when = (d: string) => formatUiDateTime(new Date(d), { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Tenant: booked site visits + token records. */
export default function MyVisits() {
  const { c } = useTheme();
  const visits = useQuery({ queryKey: ['my-visits'], queryFn: () => api<any[]>('/me/visits') });
  const tokensEnabled = useFlag('visit_tokens');
  const tokens = useQuery({ queryKey: ['my-tokens'], queryFn: () => api<VisitTokenRecord[]>('/me/tokens'), enabled: tokensEnabled });
  return (
    <Screen edges={['top', 'bottom']}>
      <Header title="My site visits" />
      {visits.isLoading ? (
        <Loader />
      ) : visits.isError ? (
        <ErrorView error={visits.error} onRetry={() => visits.refetch()} />
      ) : !visits.data?.length ? (
        <Empty icon={<CalendarCheck size={26} color={c.brand} />} title="अभी कोई visit नहीं" text="Broker listing पर 'Visit' दबाकर खाली समय चुनें।" />
      ) : (
        visits.data.map((v) => {
          const upcoming = new Date(v.scheduledAt) > new Date() && ['SCHEDULED', 'CONFIRMED'].includes(v.status);
          const phone = v.organization?.whatsapp ?? v.organization?.phone;
          return (
            <Card key={v.id} style={{ padding: 14, gap: 6, marginTop: 10 }} onPress={v.listing ? () => router.push(`/property/${v.listing.slug}`) : undefined}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt v="bodyStrong">{when(v.scheduledAt)}</Txt>
                <Row gap={6}>
                  {v.mode === 'VIDEO' && <Badge label="Video" color={c.info} />}
                  <Badge label={upcoming ? 'Upcoming' : v.status} color={upcoming ? c.brand : c.muted} />
                </Row>
              </Row>
              {!!v.listing && (
                <Txt v="small" color="brand" numberOfLines={1}>
                  {v.listing.title}
                </Txt>
              )}
              <Txt v="caption" color="muted" numberOfLines={2}>{`${v.address ?? ''} · ${v.organization?.name ?? ''}`}</Txt>
              <Row wrap>
                {upcoming && v.mode === 'VIDEO' && !!v.meetingUrl && (
                  <Button title="Video call join करें" icon={<Video size={17} color={c.onPrimary} />} size="sm" onPress={() => Linking.openURL(v.meetingUrl)} />
                )}
                {!!phone && (
                  <Button
                    title="WhatsApp"
                    icon={<MessageCircle size={17} color="#fff" />}
                    size="sm"
                    variant="whatsapp"
                    onPress={() => Linking.openURL(whatsappLink(phone, `नमस्ते, site visit ${when(v.scheduledAt)} के बारे में`))}
                  />
                )}
                {upcoming && (
                  <Button
                    title="Cancel"
                    icon={<XCircle size={17} color={c.danger} />}
                    size="sm"
                    variant="ghost"
                    onPress={() =>
                      patch(`/me/visits/${v.id}/cancel`)
                        .then(() => visits.refetch())
                        .catch(showError)
                    }
                  />
                )}
              </Row>
            </Card>
          );
        })
      )}
      {tokensEnabled && (
        <View style={{ gap: 10, marginTop: 16 }}>
          <SectionTitle title="Token records" />
          {tokens.isLoading ? (
            <Loader />
          ) : tokens.isError ? (
            <ErrorView error={tokens.error} onRetry={() => tokens.refetch()} />
          ) : tokens.data?.length ? (
            tokens.data.map((t) => (
              <Card key={t.id} style={{ padding: 14, gap: 7 }}>
                <Row wrap justify="space-between">
                  <Txt v="bodyStrong">{formatINR(t.amount)}</Txt>
                  <Badge label={TOKEN[t.status][0]} color={TOKEN[t.status][1]} />
                </Row>
                <Txt>{t.listing.title}</Txt>
                <Txt v="caption" color="muted">
                  {[t.mode, t.ref].filter(Boolean).join(' · ')}
                </Txt>
                <Row wrap>
                  <TokenProofAction
                    path={`/me/tokens/${t.id}/proof`}
                    hasProof={t.hasProof}
                    canAttach={t.status === 'CLAIMED'}
                    onAttached={() => void tokens.refetch()}
                  />
                </Row>
              </Card>
            ))
          ) : (
            <Empty icon={<Wallet size={26} color={c.brand} />} title="No token records" />
          )}
        </View>
      )}
    </Screen>
  );
}
