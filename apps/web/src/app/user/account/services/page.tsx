'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, ListChecks, Truck } from 'lucide-react';
import { formatServiceQuote, SERVICE_REQUEST_STATUS_LABELS, type ServiceCustomerAction, type ServiceRequestDetails } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { post, useApiMutation } from '@/lib/hooks';
import { formatDateTime } from '@/lib/utils';
import { PageHeader } from '@/components/panel/shell';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { ApiErrorState } from '@/components/ui/api-error';
import { Badge, Empty } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Field, Textarea } from '@/components/ui/field';
import { Dialog } from '@/components/ui/dialog';
import { Segmented } from '@/components/ui/tabs';
import { MoveInServices, ServiceTimeline } from '@/components/site/services';

export default function MoveInServicesPage() {
  const [tab, setTab] = useState<'catalogue' | 'requests'>('catalogue');
  return (
    <>
      <PageHeader title="Move-in services" subtitle="Find a service partner and track your requests." />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'catalogue', label: 'Partners' },
          { value: 'requests', label: 'My requests' },
        ]}
      />
      <div className="mt-5">{tab === 'catalogue' ? <MoveInServices standalone /> : <Requests />}</div>
    </>
  );
}

function Requests() {
  const requests = useQuery({
    queryKey: ['move-in-requests'],
    queryFn: () => api<ServiceRequestDetails[]>('/services/requests'),
  });
  if (requests.isError) return <ApiErrorState error={requests.error} onRetry={() => requests.refetch()} />;
  if (requests.isPending) return <LoadingArtwork className="h-40" />;
  if (!requests.data.length)
    return <Empty icon={<ListChecks className="size-6" />} title="No requests yet" text="Find a move-in partner to request a callback." />;
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {requests.data.map((request) => (
        <RequestCard key={request.id} request={request} />
      ))}
    </div>
  );
}

function RequestCard({ request }: { request: ServiceRequestDetails }) {
  const [dialog, setDialog] = useState<'history' | 'message' | 'cancel' | null>(null);
  const [note, setNote] = useState('');
  const act = useApiMutation((action: ServiceCustomerAction) => post('/services/requests/' + request.id + '/actions', action), {
    success: 'Request updated',
    invalidate: [['move-in-requests']],
    onSuccess: () => {
      setDialog(null);
      setNote('');
    },
  });
  const quote = request.quote;
  const canCancel = !['IN_PROGRESS', 'DONE', 'CANCELLED', 'SPAM'].includes(request.status);
  return (
    <article className="card space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-2 font-semibold">
          <Truck className="size-4 shrink-0 text-brand-600" />{' '}
          <span className="break-words" data-no-i18n>
            {quote?.partnerName ?? request.partner.name}
          </span>
        </h2>
        <Badge>{SERVICE_REQUEST_STATUS_LABELS[request.status] ?? request.status}</Badge>
      </div>
      {quote && (
        <div className="space-y-2 rounded-xl border border-line bg-surface-2 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-lg font-semibold">{formatServiceQuote(quote.amountPaise)}</p>
            <Badge tone={quote.acceptedAt ? 'success' : 'neutral'}>
              Quote {quote.version}
              {quote.acceptedAt ? ' · Accepted' : ''}
            </Badge>
          </div>
          <p className="break-words whitespace-pre-wrap text-sm" data-no-i18n>
            {quote.details}
          </p>
          <p className="text-xs text-muted">Pay the service partner directly.</p>
        </div>
      )}
      {request.slot && (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <CalendarClock className="size-4 text-brand-600" /> {formatDateTime(request.slot)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {quote && request.status === 'QUOTED' && (
          <Button size="sm" loading={act.isPending} onClick={() => act.mutate({ action: 'accept', version: quote.version })}>
            Accept quote
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={() => setDialog('history')}>
          History
        </Button>
        {request.status !== 'SPAM' && (
          <Button size="sm" variant="secondary" onClick={() => setDialog('message')}>
            Contact support
          </Button>
        )}
        {canCancel && (
          <Button size="sm" variant="ghost" onClick={() => setDialog('cancel')}>
            Cancel request
          </Button>
        )}
      </div>
      <Dialog
        open={!!dialog}
        onOpenChange={(open) => !open && setDialog(null)}
        title={dialog === 'history' ? 'Request history' : dialog === 'cancel' ? 'Cancel service request' : 'Contact support'}
        footer={
          dialog === 'history' ? undefined : (
            <Button
              loading={act.isPending}
              disabled={dialog === 'message' && !note.trim()}
              onClick={() => (dialog === 'cancel' ? act.mutate({ action: 'cancel', note }) : act.mutate({ action: 'message', note }))}
            >
              {dialog === 'cancel' ? 'Confirm cancellation' : 'Send to support'}
            </Button>
          )
        }
      >
        {dialog === 'history' ? (
          <ServiceTimeline events={request.timeline} />
        ) : (
          <Field label={dialog === 'cancel' ? 'Reason (optional)' : 'Message'}>
            <Textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={dialog === 'cancel' ? 400 : 600} rows={4} />
          </Field>
        )}
      </Dialog>
    </article>
  );
}
