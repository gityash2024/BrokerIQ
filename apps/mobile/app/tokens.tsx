import { useQuery } from '@tanstack/react-query';
import { Wallet } from 'lucide-react-native';
import { canVerifyTokenPayment, formatINR, type VisitTokenRecord, type VisitTokenStatus } from '@brokeriq/shared';
import { api, patch } from '@/lib/api';
import { useApiMutation } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/lib/auth';
import { TokenProofAction } from '@/components/token-proof-action';
import { Badge, Button, Card, Empty, ErrorView, Header, Loader, Row, Screen, Txt } from '@/ui';

const TONE: Record<string, string> = { CLAIMED: '#F59E0B', RECEIVED: '#10B981', REFUNDED: '#0EA5E9', CANCELLED: '#94A3B8' };

/** Broker: confirm tokens tenants say they paid. */
export default function Tokens() {
  const { c } = useTheme();
  const { user } = useAuth();
  const canVerify = canVerifyTokenPayment(user);
  const q = useQuery({ queryKey: ['broker-tokens'], queryFn: () => api<VisitTokenRecord[]>('/broker/tokens') });
  const mark = useApiMutation((b: { id: string; status: Exclude<VisitTokenStatus, 'CLAIMED'> }) => patch(`/broker/tokens/${b.id}`, { status: b.status }), {
    success: 'Updated',
    invalidate: [['broker-tokens']],
  });
  return (
    <Screen edges={['top', 'bottom']}>
      <Header title="Token records" subtitle="मिला हो तो Received करें" />
      {q.isLoading ? (
        <Loader />
      ) : q.isError ? (
        <ErrorView error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data?.length ? (
        <Empty icon={<Wallet size={26} color={c.brand} />} title="अभी कोई token record नहीं" />
      ) : (
        q.data.map((t) => (
          <Card key={t.id} style={{ padding: 14, gap: 6, marginTop: 10 }}>
            <Row wrap style={{ justifyContent: 'space-between' }}>
              <Txt v="bodyStrong">{`${formatINR(t.amount)} · ${t.mode}${t.ref ? ` · ${t.ref}` : ''}`}</Txt>
              <Badge label={t.status} color={TONE[t.status]} />
            </Row>
            <Txt v="small" color="muted" numberOfLines={1}>
              {t.listing.title}
            </Txt>
            {!!t.payerName && <Txt v="caption">{t.payerName}</Txt>}
            <Row wrap>
              <TokenProofAction path={`/broker/tokens/${t.id}/proof`} hasProof={t.hasProof} />
              {canVerify && t.status === 'CLAIMED' && (
                <Button title="Received" size="sm" disabled={mark.isPending} onPress={() => mark.mutate({ id: t.id, status: 'RECEIVED' })} />
              )}
              {canVerify && t.status === 'RECEIVED' && (
                <Button
                  title="Refunded"
                  size="sm"
                  variant="secondary"
                  disabled={mark.isPending}
                  onPress={() => mark.mutate({ id: t.id, status: 'REFUNDED' })}
                />
              )}
              {canVerify && ['CLAIMED', 'RECEIVED'].includes(t.status) && (
                <Button title="Cancel" size="sm" variant="ghost" disabled={mark.isPending} onPress={() => mark.mutate({ id: t.id, status: 'CANCELLED' })} />
              )}
            </Row>
          </Card>
        ))
      )}
    </Screen>
  );
}
