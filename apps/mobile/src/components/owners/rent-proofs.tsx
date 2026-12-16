import { useRef, useState } from 'react';
import { Linking } from 'react-native';
import { Image } from 'expo-image';
import { File } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import { randomUUID } from 'expo-crypto';
import { useQuery } from '@tanstack/react-query';
import { formatINR, type RentClaimView, type RentProofLedger } from '@brokeriq/shared';
import { api, assertAccountContext, captureAccountContext } from '@/lib/api';
import { showError, useApiMutation } from '@/lib/hooks';
import { Badge, Button, Card, Chip, ErrorView, Input, Row, Sheet, Txt } from '@/ui';

type Ticket = { proofMediaId: string; uploadUrl: string; headers: Record<string, string>; maxBytes: number };
type Preview = { data: string; contentType: string; pages: number };
const money = (paise: number) => formatINR(paise / 100);
const day = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const statusLabel = { DRAFT: 'Draft', PENDING: 'Awaiting verification', VERIFIED: 'Verified', REJECTED: 'Rejected' } as const;

export function RentProofPanel({ leaseId, workspace }: { leaseId: string; workspace: 'tenant' | 'owner' | 'broker' }) {
  const context = useRef(captureAccountContext()).current;
  const tenant = workspace === 'tenant';
  const base = tenant ? `/me/rent/${leaseId}` : workspace === 'owner' ? `/owner/leases/${leaseId}` : `/broker/tenancies/${leaseId}/rent`;
  const proofs = workspace === 'owner' ? `${base}/rent/proofs` : `${base}/proofs`;
  const key = ['rent-proof-ledger', context.scope, leaseId, workspace];
  const q = useQuery({ queryKey: key, queryFn: () => api<RentProofLedger>(base + '/bills', { ownerContext: context }) });
  const [selected, setSelected] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(day);
  const [reference, setReference] = useState('');
  const [mode, setMode] = useState('UPI');
  const [file, setFile] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const draft = useRef<{ body: string; id: string } | null>(null);
  const [opening, setOpening] = useState<{ month: string; amount: string } | null>(null);
  const [inspect, setInspect] = useState<RentClaimView | null>(null);
  const [page, setPage] = useState(1);
  const [reason, setReason] = useState('');
  const preview = useQuery({
    queryKey: ['rent-proof-preview', context.scope, inspect?.id, page],
    enabled: !!inspect,
    gcTime: 0,
    queryFn: () => api<Preview>(`${proofs}/${inspect!.id}?page=${page}`, { ownerContext: context }),
  });
  const pick = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], copyToCacheDirectory: true });
      assertAccountContext(context);
      if (!result.canceled) setFile(result.assets[0]);
    } catch (error) {
      showError(error);
    }
  };
  const upload = useApiMutation(
    async () => {
      if (!file) throw new Error('Choose a photo or PDF.');
      const doc = new File(file.uri);
      if (!doc.size || doc.size > 10 * 1024 * 1024) throw new Error('Choose a file up to 10 MB.');
      const body = { month: selected, amountPaise: Math.round(Number(amount) * 100), paidOn: date, mode, reference };
      const content = JSON.stringify(body);
      if (draft.current?.body !== content) draft.current = { body: content, id: randomUUID() };
      const claim = await api<RentClaimView>(proofs, { method: 'POST', body: { ...body, clientKey: draft.current.id }, ownerContext: context });
      if (claim.status !== 'DRAFT') return;
      const ticket = await api<Ticket>(`${proofs}/${claim.id}/upload`, {
        method: 'POST',
        body: { contentType: file.mimeType || 'application/octet-stream' },
        ownerContext: context,
      });
      if (doc.size > ticket.maxBytes) throw new Error('The proof exceeds the upload limit.');
      const bytes = await doc.bytes();
      assertAccountContext(context);
      const result = await fetch(ticket.uploadUrl, { method: 'PUT', headers: ticket.headers, body: bytes as Uint8Array<ArrayBuffer> });
      if (!result.ok) throw new Error('The proof could not be uploaded.');
      await api(`${proofs}/${claim.id}`, { method: 'PUT', body: { proofMediaId: ticket.proofMediaId }, ownerContext: context });
    },
    {
      success: 'Payment proof sent for verification',
      invalidate: [key],
      onSuccess: () => {
        setFile(null);
        setAmount('');
        setReference('');
        draft.current = null;
      },
    },
  );
  const saveOpening = useApiMutation(
    () =>
      api(`${base}/opening`, {
        method: 'PUT',
        ownerContext: context,
        body: { trackingMonth: opening?.month, openingPaise: Math.round(Number(opening?.amount) * 100) },
      }),
    { success: 'Opening balance saved', invalidate: [key], onSuccess: () => setOpening(null) },
  );
  const review = useApiMutation(
    (action: 'verify' | 'reject') =>
      api(`${proofs}/${inspect!.id}/review`, { method: 'POST', ownerContext: context, body: action === 'verify' ? { action } : { action, note: reason } }),
    { success: 'Payment review saved', invalidate: [key, ['my-rent'], ['rent-payments']], onSuccess: () => setInspect(null) },
  );
  if (q.isError) return <ErrorView error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Txt color="muted">Loading rent bills…</Txt>;
  const { statement, claims, canReview, canSetOpening } = q.data;
  const bill = statement.periods.find((item) => item.month === selected);
  const amountValid = !!bill && /^\d+(?:\.\d{1,2})?$/.test(amount) && Number(amount) > 0 && Math.round(Number(amount) * 100) <= bill.outstandingPaise;
  return (
    <Card style={{ padding: 12, gap: 8 }}>
      <Txt v="bodyStrong">Rent bills & payment proof</Txt>
      <Txt color="muted">
        Outstanding {money(statement.outstandingPaise)} · Arrears {money(statement.arrearsPaise)}
      </Txt>
      {statement.periods.map((item) => (
        <Card key={item.month} style={{ padding: 8, gap: 4 }}>
          <Txt v="bodyStrong">
            {item.month} · {money(item.outstandingPaise)} due
          </Txt>
          {item.dueOn && <Txt color="muted">Due date {item.dueOn}</Txt>}
          <Txt color="muted">
            Rent {money(item.rentPaise)} · Received {money(item.receivedPaise)}
            {item.openingPaise > 0 && ` · Opening ${money(item.openingPaise)}`}
          </Txt>
          {item.utilities.map((utility, index) => (
            <Txt key={index}>
              {utility.title} · {money(utility.amountPaise)}
            </Txt>
          ))}
          {tenant && item.outstandingPaise > 0 && (
            <Chip
              label="Submit proof for this bill"
              active={selected === item.month}
              onPress={() => {
                setSelected(item.month);
                setAmount('');
              }}
            />
          )}
        </Card>
      ))}
      {canSetOpening && (
        <Button
          size="sm"
          variant="secondary"
          title="Set opening balance"
          onPress={() => setOpening({ month: statement.effectiveMonth, amount: String(statement.openingPaise / 100) })}
        />
      )}
      {opening && (
        <Card style={{ padding: 8, gap: 6 }}>
          <Input label="Tracking month (YYYY-MM)" value={opening.month} maxLength={7} onChangeText={(month) => setOpening({ ...opening, month })} />
          <Input
            label="Opening balance (₹)"
            keyboardType="decimal-pad"
            value={opening.amount}
            onChangeText={(value) => setOpening({ ...opening, amount: value })}
          />
          <Button
            title="Save balance"
            size="sm"
            loading={saveOpening.isPending}
            disabled={!/^\d{4}-\d{2}$/.test(opening.month) || !/^\d+(?:\.\d{1,2})?$/.test(opening.amount)}
            onPress={() => saveOpening.mutate(undefined)}
          />
        </Card>
      )}
      {tenant && bill && bill.outstandingPaise > 0 && (
        <Card style={{ padding: 10, gap: 6 }}>
          <Txt v="bodyStrong">Payment proof · {selected}</Txt>
          <Input label="Amount paid (₹)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
          <Input label="Payment date (YYYY-MM-DD)" value={date} maxLength={10} onChangeText={setDate} />
          <Row wrap>
            {['UPI', 'BANK', 'CASH', 'CHEQUE'].map((value) => (
              <Chip key={value} label={value} active={mode === value} onPress={() => setMode(value)} />
            ))}
          </Row>
          <Input label="Reference (optional)" value={reference} maxLength={100} onChangeText={setReference} />
          <Button title={file?.name ?? 'Choose photo or PDF'} size="sm" variant="secondary" disabled={upload.isPending} onPress={() => void pick()} />
          <Button
            title="Send for verification"
            size="sm"
            loading={upload.isPending}
            disabled={!file || !amountValid || !/^\d{4}-\d{2}-\d{2}$/.test(date)}
            onPress={() => upload.mutate(undefined)}
          />
        </Card>
      )}
      {claims
        .filter((item) => item.status !== 'DRAFT')
        .map((item) => (
          <Row key={item.id} wrap gap={6}>
            <Txt>
              {item.month} · {money(item.amountPaise)}
              {item.reviewNote && ` · ${item.reviewNote}`}
            </Txt>
            <Badge label={statusLabel[item.status]} />
            {canReview && item.hasProof && (
              <Chip
                label="View proof"
                onPress={() => {
                  setPage(1);
                  setReason('');
                  setInspect(item);
                }}
              />
            )}
            {item.receiptUrl && <Chip label="Receipt" onPress={() => void Linking.openURL(item.receiptUrl!).catch(showError)} />}
          </Row>
        ))}
      {inspect && (
        <Sheet open onClose={() => setInspect(null)} title="Rent payment proof">
          {preview.isError ? (
            <ErrorView error={preview.error} />
          ) : preview.data ? (
            <>
              <Image
                accessibilityLabel="Rent payment proof"
                cachePolicy="none"
                contentFit="contain"
                style={{ height: 280, width: '100%' }}
                source={{ uri: `data:${preview.data.contentType};base64,${preview.data.data}` }}
              />
              {preview.data.pages > 1 && (
                <Row justify="space-between">
                  <Button title="Previous" size="sm" disabled={page === 1} onPress={() => setPage(page - 1)} />
                  <Button title="Next" size="sm" disabled={page >= preview.data.pages} onPress={() => setPage(page + 1)} />
                </Row>
              )}
              {inspect.status === 'PENDING' && (
                <>
                  <Button title="Verify and issue receipt" loading={review.isPending} onPress={() => review.mutate('verify')} />
                  <Input label="Reason for rejection" maxLength={500} value={reason} onChangeText={setReason} />
                  <Button
                    title="Reject proof"
                    variant="secondary"
                    disabled={review.isPending || reason.trim().length < 2}
                    onPress={() => review.mutate('reject')}
                  />
                </>
              )}
            </>
          ) : (
            <Txt>Loading proof…</Txt>
          )}
        </Sheet>
      )}
    </Card>
  );
}
