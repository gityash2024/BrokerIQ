import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { View, ScrollView } from 'react-native';
import { formatINR, formatUiDate, type OwnerLeasesResponse } from '@brokeriq/shared';
import { api, captureAccountContext } from '@/lib/api';
import { Badge, Button, Card, ErrorView, Loader, Row, Txt } from '@/ui';
import { LeaseOperationsPanel } from './lease-operations';
import { RentProofPanel } from './rent-proofs';
import { useFlag } from '@/lib/config';
export function OwnerLeases() {
  const rentEnabled = useFlag('rent_tracker');
  const context = useRef(captureAccountContext()).current,
    [selected, setSelected] = useState<string | null>(null);
  const read = useQuery({
      queryKey: ['owner-leases', context.scope],
      queryFn: () => api<OwnerLeasesResponse>('/owner/leases', { ownerContext: context }),
      refetchInterval: 15000,
    }),
    data = read.isError ? undefined : read.data;
  return (
    <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 60, gap: 12 }}>
      <Txt v="caption" color="muted">
        Only leases for properties explicitly linked to your account appear here.
      </Txt>
      {data && (
        <Txt v="small">
          {data.activeLeases} active · {formatINR(data.monthlyRent)}/month agreed rent
        </Txt>
      )}
      {read.isError ? (
        <ErrorView error={read.error} onRetry={() => void read.refetch()} />
      ) : read.isPending ? (
        <Loader />
      ) : !data?.items.length ? (
        <Card>
          <Txt color="muted">No linked leases yet. Ask your broker to link your property and lease.</Txt>
        </Card>
      ) : (
        data.items.map((lease) => (
          <Card key={lease.id} style={{ padding: 12, gap: 8 }}>
            <Row wrap justify="space-between" align="flex-start">
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt v="bodyStrong" translate={false}>
                  {[lease.inventory?.propertyCode, lease.inventory?.sector, lease.inventory?.houseNo].filter(Boolean).join(' · ') || 'Linked property'}
                </Txt>
                <Txt v="small" color="muted" translate={false}>
                  {lease.tenantName}
                </Txt>
              </View>
              <Badge label={lease.status} />
            </Row>
            <Txt v="h3">
              {formatINR(lease.rent)}
              <Txt v="small" color="muted">
                {' '}
                /month
              </Txt>
            </Txt>
            <Txt v="small" color="muted">
              {formatUiDate(lease.startDate)} → {formatUiDate(lease.endDate)}
            </Txt>
            <Row wrap>
              {!!lease.rentDueDay && <Txt v="caption">Due day {lease.rentDueDay}</Txt>}
              {lease.terms?.deposit != null && <Txt v="caption">Deposit {formatINR(lease.terms.deposit)}</Txt>}
              {lease.terms?.noticeDays != null && <Txt v="caption">Notice {lease.terms.noticeDays} days</Txt>}
            </Row>
            <Button
              title={selected === lease.id ? 'Close activity' : 'Bills, requests & move-out'}
              size="sm"
              variant="secondary"
              onPress={() => setSelected(selected === lease.id ? null : lease.id)}
            />
            {selected === lease.id && <LeaseOperationsPanel leaseId={lease.id} workspace="owner" />}
            {selected === lease.id && rentEnabled && <RentProofPanel leaseId={lease.id} workspace="owner" />}
          </Card>
        ))
      )}
    </ScrollView>
  );
}
