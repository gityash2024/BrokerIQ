import { Linking } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { formatINR } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { showError } from '@/lib/hooks';
import { useFlag } from '@/lib/config';
import { Button, Card, ErrorView, Header, Loader, Row, Screen, Txt } from '@/ui';
import { RentProofPanel } from '@/components/owners/rent-proofs';

type RentLease = {
  id: string;
  rent: number;
  rentDueDay: number | null;
  upiLink: string | null;
  upiId: string | null;
  paidThisMonth: boolean;
  owner: { name: string } | null;
  broker: { name: string };
  inventory: { propertyCode: string; sector: string | null } | null;
  listing: { title: string } | null;
  payments: { id: string; month: string; amount: number; receiptUrl: string }[];
};

export default function MyRent() {
  const enabled = useFlag('rent_tracker');
  const q = useQuery({ queryKey: ['my-rent'], enabled, queryFn: () => api<RentLease[]>('/me/rent') });
  return (
    <Screen edges={['top', 'bottom']} keyboard>
      <Header title="My rent" subtitle="Bills, payment proof and receipts" />
      {!enabled ? (
        <Txt color="muted">Rent receipts are currently unavailable.</Txt>
      ) : q.isPending ? (
        <Loader />
      ) : q.isError ? (
        <ErrorView error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <>
          {!q.data.length && <Txt color="muted">No lease is linked to your account yet.</Txt>}
          {q.data.map((lease) => (
            <Card key={lease.id} style={{ padding: 12, gap: 8, marginBottom: 12 }}>
              <Txt v="h3">{lease.listing?.title ?? lease.inventory?.propertyCode ?? 'Linked lease'}</Txt>
              <Txt>
                {formatINR(lease.rent)}/month · {lease.owner?.name ?? lease.broker.name}
              </Txt>
              {lease.rentDueDay && <Txt color="muted">Rent due on day {lease.rentDueDay} each month</Txt>}
              {lease.upiLink && <Button size="sm" title="Pay owner via UPI" onPress={() => void Linking.openURL(lease.upiLink!).catch(showError)} />}
              <RentProofPanel leaseId={lease.id} workspace="tenant" />
              {!!lease.payments.length && <Txt v="bodyStrong">Receipt history</Txt>}
              {lease.payments.map((p) => (
                <Row key={p.id} justify="space-between" wrap>
                  <Txt>
                    {p.month} · {formatINR(p.amount)}
                  </Txt>
                  <Button size="sm" variant="secondary" title="Receipt" onPress={() => void Linking.openURL(p.receiptUrl).catch(showError)} />
                </Row>
              ))}
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}
