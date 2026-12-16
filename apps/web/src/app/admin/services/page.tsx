'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ListChecks, Trash2 } from 'lucide-react';
import { AdminCrud } from '@/components/admin/crud';
import { MOVE_IN_SERVICES, SERVICE_REQUEST_STATUS_LABELS, formatServiceQuote, type ServiceRequestDetails, type ServiceStaffAction } from '@brokeriq/shared';
import { ApiErrorState } from '@/components/ui/api-error';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { Badge } from '@/components/ui/misc';
import { api } from '@/lib/api';
import { del, patch, post, useApiMutation } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { formatDateTime } from '@/lib/utils';
import { Dialog } from '@/components/ui/dialog';
import { SERVICE_LABELS, ServiceTimeline } from '@/components/site/services';

/** Move-in service partners shown to tenants (only real partners — nothing is shown while empty). */
export default function Page() {
  const [editing, setEditing] = useState<string | null>(null);
  const reqs = useQuery({ queryKey: ['service-requests'], queryFn: () => api<ServiceRequestDetails[]>('/admin/service-requests'), refetchInterval: 15_000 });
  const selected = reqs.data?.find((request) => request.id === editing);
  const setStatus = useApiMutation((b: { id: string; status: string }) => patch(`/admin/service-requests/${b.id}`, { status: b.status }), {
    invalidate: [['service-requests']],
  });
  const remove = useApiMutation((id: string) => del(`/admin/service-requests/${id}`), { success: 'Request archived', invalidate: [['service-requests']] });
  return (
    <>
      <AdminCrud
        title="Move-in services"
        subtitle="Manage service partners, customer requests, quotes and appointments."
        endpoint="/admin/services"
        deleteLabel="Disable"
        searchKeys={['name', 'category']}
        defaults={{ isActive: true, category: 'PACKERS', sortOrder: 0, visibility: 'PUBLIC' }}
        columns={[
          { key: 'name', label: 'Partner' },
          { key: 'category', label: 'Category', render: (r) => SERVICE_LABELS[r.category] ?? r.category },
          { key: 'offer', label: 'Offer' },
          { key: 'visibility', label: 'Visibility', render: (r) => <Badge>{r.visibility === 'PRIVATE' ? 'Private' : 'Public'}</Badge> },
          { key: 'req', label: 'Requests', render: (r) => r._count?.requests ?? 0 },
          { key: 'isActive', label: 'Status', render: (r) => <Badge tone={r.isActive ? 'success' : 'neutral'}>{r.isActive ? 'Active' : 'Off'}</Badge> },
        ]}
        fields={[
          { key: 'name', label: 'Name', required: true },
          { key: 'category', label: 'Category', type: 'select', options: Object.entries(SERVICE_LABELS).map(([value, label]) => ({ value, label })) },
          {
            key: 'visibility',
            label: 'Visibility',
            type: 'select',
            options: [
              { value: 'PUBLIC', label: 'Public directory' },
              { value: 'PRIVATE', label: 'Private' },
            ],
          },
          { key: 'logoUrl', label: 'Logo', type: 'image' },
          { key: 'description', label: 'Description', type: 'textarea' },
          { key: 'offer', label: 'Offer (जैसे 10% off)' },
          { key: 'phone', label: 'Phone' },
          { key: 'email', label: 'Email (requests यहाँ जाती हैं)' },
          { key: 'website', label: 'Website' },
          { key: 'sortOrder', label: 'Order', type: 'number' },
          { key: 'isActive', label: 'Active', type: 'switch' },
        ]}
        toBody={(f) => ({
          name: f.name,
          category: f.category,
          logoUrl: f.logoUrl || '',
          description: f.description || null,
          offer: f.offer || null,
          phone: f.phone || null,
          email: f.email || '',
          website: f.website || '',
          sortOrder: Number(f.sortOrder ?? 0),
          isActive: !!f.isActive,
          visibility: f.visibility || 'PUBLIC',
          localityIds: f.localityIds ?? [],
        })}
      />
      <div className="card mt-8 p-5">
        <p className="mb-3 font-display font-semibold">Recent requests</p>
        {reqs.isError ? (
          <ApiErrorState error={reqs.error} onRetry={() => reqs.refetch()} />
        ) : reqs.isPending ? (
          <LoadingArtwork className="h-40" />
        ) : !reqs.data?.length ? (
          <p className="text-sm text-muted">अभी कोई request नहीं।</p>
        ) : (
          <div className="divide-y divide-line text-sm">
            {reqs.data.slice(0, 50).map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0 flex-1">
                  <span data-no-i18n>
                    {r.name} · {r.phone}
                  </span>
                  <span className="block text-xs text-muted">
                    {r.partner.name} · {formatDateTime(r.createdAt)}
                  </span>
                </span>
                <Badge>{SERVICE_REQUEST_STATUS_LABELS[r.status] ?? r.status}</Badge>
                <Button size="sm" variant="secondary" onClick={() => setEditing(r.id)}>
                  <ListChecks className="size-4" /> Manage
                </Button>
                {!r.quote && ['NEW', 'CONTACTED', 'DONE', 'SPAM'].includes(r.status) && (
                  <>
                    <Select
                      aria-label="Callback status"
                      className="h-8 w-32 text-xs"
                      value={r.status}
                      onChange={(e) => setStatus.mutate({ id: r.id, status: e.target.value })}
                    >
                      {(['NEW', 'CONTACTED', 'DONE', 'SPAM'] as const).map((status) => (
                        <option key={status} value={status}>
                          {SERVICE_REQUEST_STATUS_LABELS[status]}
                        </option>
                      ))}
                    </Select>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Archive request"
                      onClick={() => confirm('Archive this callback request?') && remove.mutate(r.id)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      {selected && <ManageRequest key={selected.id} request={selected} close={() => setEditing(null)} />}
    </>
  );
}

type Action = ServiceStaffAction['action'];
const actionsFor = (status: ServiceRequestDetails['status']): Action[] => {
  if (status === 'SPAM') return [];
  if (status === 'CANCELLED' || status === 'DONE') return ['message'];
  const actions: Action[] = ['quote', 'message', 'cancel'];
  if (status === 'NEW') actions.push('contact');
  if (status === 'ACCEPTED' || status === 'SCHEDULED') actions.push('schedule');
  if (status === 'SCHEDULED') actions.push('begin');
  if (status === 'IN_PROGRESS') actions.push('complete');
  return actions;
};
const LABELS: Record<Action, string> = {
  quote: 'Send quote',
  schedule: 'Schedule appointment',
  begin: 'Mark in progress',
  complete: 'Mark complete',
  contact: 'Mark contacted',
  cancel: 'Cancel request',
  message: 'Reply to customer',
};

function ManageRequest({ request, close }: { request: ServiceRequestDetails; close: () => void }) {
  const actions = actionsFor(request.status);
  const [selectedAction, setSelectedAction] = useState<Action | null>(null);
  const action = selectedAction && actions.includes(selectedAction) ? selectedAction : actions[0];
  const [amount, setAmount] = useState(request.quote ? String(request.quote.amountPaise / 100) : '');
  const [details, setDetails] = useState(request.quote?.details ?? '');
  const [partnerId, setPartnerId] = useState(request.quote?.partnerId ?? request.partner.id);
  const [appointment, setAppointment] = useState('');
  const [note, setNote] = useState('');
  const vendors = useQuery({
    queryKey: ['move-in-staff-vendors'],
    queryFn: () =>
      api<{ id: string; name: string; category: keyof typeof MOVE_IN_SERVICES; visibility: 'PUBLIC' | 'PRIVATE' }[]>('/admin/service-requests/vendors'),
    enabled: action === 'quote',
  });
  const save = useApiMutation((input: ServiceStaffAction) => post('/admin/service-requests/' + request.id + '/actions', input), {
    success: 'Request updated',
    invalidate: [['service-requests']],
    onSuccess: () => setNote(''),
  });
  const submit = () => {
    if (!action) return;
    if (action === 'quote') save.mutate({ action, amountPaise: Math.round(Number(amount) * 100), details, partnerId });
    else if (action === 'schedule') save.mutate({ action, slot: appointment + ':00+05:30', note });
    else save.mutate({ action, note });
  };
  const disabled =
    !action ||
    (action === 'quote' && (!/^\d+(?:\.\d{1,2})?$/.test(amount) || Number(amount) <= 0 || details.trim().length < 3)) ||
    (action === 'schedule' && !appointment) ||
    ((action === 'message' || action === 'cancel') && note.trim().length < (action === 'cancel' ? 3 : 1));
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && close()}
      title="Manage service request"
      size="lg"
      description={request.name + ' · ' + request.phone}
      footer={
        action ? (
          <Button loading={save.isPending} disabled={disabled} onClick={submit}>
            {LABELS[action]}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{SERVICE_REQUEST_STATUS_LABELS[request.status]}</Badge>
          {request.quote && (
            <p className="text-sm">
              Quote {request.quote.version} · {formatServiceQuote(request.quote.amountPaise)}
              {request.quote.acceptedAt ? ' · Accepted' : ''}
            </p>
          )}
          {request.slot && <p className="text-sm text-muted">{formatDateTime(request.slot)}</p>}
        </div>
        {request.notes && (
          <p className="break-words whitespace-pre-wrap text-sm" data-no-i18n>
            {request.notes}
          </p>
        )}
        {action && (
          <Field label="Action">
            <Select
              value={action}
              onChange={(event) => {
                setSelectedAction(event.target.value as Action);
                setNote('');
              }}
            >
              {actions.map((item) => (
                <option key={item} value={item}>
                  {LABELS[item]}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {action === 'quote' && (
          <>
            <Field label="Vendor">
              <Select value={partnerId} onChange={(event) => setPartnerId(event.target.value)}>
                {!vendors.data?.some((vendor) => vendor.id === partnerId) && (
                  <option value={partnerId}>{request.quote?.partnerName ?? request.partner.name}</option>
                )}
                {vendors.data?.map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>
                    {vendor.name} · {MOVE_IN_SERVICES[vendor.category]}
                    {vendor.visibility === 'PRIVATE' ? ' · Private' : ''}
                  </option>
                ))}
              </Select>
            </Field>
            {vendors.isError && <ApiErrorState error={vendors.error} onRetry={() => vendors.refetch()} />}
            <Field label="Quote amount (₹)">
              <Input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
            </Field>
            <Field label="Included work and terms">
              <Textarea rows={4} value={details} maxLength={1200} onChange={(event) => setDetails(event.target.value)} />
            </Field>
            {request.quote?.acceptedAt && <p className="text-xs text-muted">Changing an accepted quote requires new customer approval.</p>}
          </>
        )}
        {action === 'schedule' && (
          <Field label="Appointment (India time)">
            <Input type="datetime-local" value={appointment} onChange={(event) => setAppointment(event.target.value)} />
          </Field>
        )}
        {action && action !== 'quote' && (
          <Field label={action === 'message' ? 'Message' : action === 'cancel' ? 'Reason' : 'Update (optional)'}>
            <Textarea rows={3} value={note} maxLength={action === 'message' ? 600 : 400} onChange={(event) => setNote(event.target.value)} />
          </Field>
        )}
        <div className="space-y-2">
          <h3 className="font-semibold">Request history</h3>
          <ServiceTimeline events={request.timeline} />
        </div>
      </div>
    </Dialog>
  );
}
