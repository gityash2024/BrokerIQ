'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, ExternalLink, MessageCircle, QrCode } from 'lucide-react';
import { type VisitingCardSettings as Settings, type VisitingCardSettingsView } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFlag } from '@/lib/config';
import { useApiMutation } from '@/lib/hooks';
import { LoadingArtwork } from '../ui/request-loader';
import { ApiErrorState } from '../ui/api-error';
import { Button } from '../ui/button';
import { Dialog } from '../ui/dialog';
import { Chip, Field, Input, Textarea } from '../ui/field';
import { Switch } from '../ui/misc';
import { Segmented } from '../ui/tabs';
import { CopyField } from '../panel/integration-card';

export function VisitingCardSettings({ slug }: { slug: string }) {
  const { user } = useAuth();
  const enabled = useFlag('visiting_card');
  const [scope, setScope] = useState<'me' | 'firm'>('me');
  const settings = useQuery({
    queryKey: ['broker-card', user?.id, slug, scope],
    queryFn: () => api<VisitingCardSettingsView>('/broker/visiting-card/' + scope),
    enabled: enabled && !!user && !!slug,
  });
  if (!enabled || !user) return null;
  return (
    <div className="max-w-5xl space-y-4">
      <Segmented
        value={scope}
        onChange={setScope}
        options={[
          { value: 'me', label: 'My card' },
          { value: 'firm', label: 'Firm card' },
        ]}
      />
      {settings.isError ? (
        <ApiErrorState error={settings.error} onRetry={() => settings.refetch()} />
      ) : settings.isPending ? (
        <LoadingArtwork className="h-48" />
      ) : (
        <CardSettingsForm key={scope + user.id} data={settings.data} />
      )}
    </div>
  );
}

function CardSettingsForm({ data }: { data: VisitingCardSettingsView }) {
  const [form, setForm] = useState(data.settings);
  const [specialties, setSpecialties] = useState(form.specialties.join(', '));
  const [localityQuery, setLocalityQuery] = useState('');
  const [preview, setPreview] = useState(false);
  const [live, setLive] = useState(data.settings.enabled);
  const save = useApiMutation(
    () =>
      api<VisitingCardSettingsView>('/broker/visiting-card/' + data.scope, {
        method: 'PUT',
        body: {
          ...form,
          specialties: specialties
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean),
        },
      }),
    {
      success: 'Visiting card updated',
      onSuccess: (response) => {
        setLive(response.settings.enabled);
        setForm(response.settings);
      },
    },
  );
  const chosen = data.localities
    .filter((item) => form.localityIds.includes(item.id) || item.name.toLowerCase().includes(localityQuery.trim().toLowerCase()))
    .sort((a, b) => Number(form.localityIds.includes(b.id)) - Number(form.localityIds.includes(a.id)))
    .slice(0, 14);
  const field = (
    key: keyof Pick<Settings, 'displayName' | 'title' | 'contactPhone' | 'contactWhatsApp' | 'contactEmail'>,
    label: string,
    placeholder?: string,
  ) => (
    <Field label={label}>
      <Input
        value={form[key] ?? ''}
        placeholder={placeholder}
        onChange={(event) => setForm((old) => ({ ...old, [key]: event.target.value }))}
        disabled={!data.editable}
      />
    </Field>
  );
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,21rem)]">
      <section className="card space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display font-semibold">Public profile</h2>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={form.enabled} disabled={!data.editable} onCheckedChange={(enabled) => setForm((old) => ({ ...old, enabled }))} /> Card active
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {field('displayName', 'Display name', data.profileName)}
          {field('title', 'Role or title', data.profileTitle)}
        </div>
        <Field label="About">
          <Textarea
            rows={3}
            maxLength={360}
            value={form.about ?? ''}
            disabled={!data.editable}
            onChange={(event) => setForm({ ...form, about: event.target.value })}
          />
        </Field>
        <Field label="Specialties (up to five, comma separated)">
          <Input value={specialties} maxLength={244} disabled={!data.editable} onChange={(event) => setSpecialties(event.target.value)} />
        </Field>
        <Field label="Service areas">
          <Input placeholder="Find a locality" value={localityQuery} onChange={(event) => setLocalityQuery(event.target.value)} />
          <div className="mt-2 flex flex-wrap gap-2">
            {chosen.map((item) => (
              <Chip
                key={item.id}
                active={form.localityIds.includes(item.id)}
                onClick={
                  !data.editable
                    ? undefined
                    : () =>
                        setForm({
                          ...form,
                          localityIds: form.localityIds.includes(item.id)
                            ? form.localityIds.filter((id) => id !== item.id)
                            : [...form.localityIds, item.id].slice(0, 8),
                        })
                }
              >
                {item.name}
              </Chip>
            ))}
          </div>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          {field('contactPhone', 'Public phone', data.publicFirmContacts.phone ?? '')}
          {field('contactWhatsApp', 'Public WhatsApp', data.publicFirmContacts.whatsapp ?? '')}
          {field('contactEmail', 'Public email', data.publicFirmContacts.email ?? '')}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setPreview(true)}>
            Preview profile
          </Button>
          {data.editable && (
            <Button loading={save.isPending} onClick={() => save.mutate()}>
              Save public card
            </Button>
          )}
        </div>
      </section>
      <aside className="card flex flex-col items-center gap-4 self-start p-4 text-center sm:p-5">
        <h2 className="font-display font-semibold">Share card</h2>
        {live ? (
          <>
            <img src={data.qrUrl} alt="Visiting card QR" className="size-44 rounded-xl bg-white p-2" />
            <div className="w-full text-start">
              <CopyField label="Card link" value={data.url} />
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button size="sm" variant="whatsapp" external href={'https://wa.me/?text=' + encodeURIComponent(data.url)}>
                <MessageCircle className="size-4" /> WhatsApp
              </Button>
              <Button size="sm" variant="secondary" href={data.url} external>
                <ExternalLink className="size-4" /> Open
              </Button>
              <Button size="sm" variant="secondary" href={data.contactUrl} external>
                <Download className="size-4" /> Contact
              </Button>
              <Button size="sm" variant="ghost" href={data.qrUrl} external>
                <QrCode className="size-4" /> QR
              </Button>
            </div>
          </>
        ) : (
          <p className="text-sm text-muted">Card sharing is paused.</p>
        )}
      </aside>
      <Dialog open={preview} onOpenChange={setPreview} title="Card preview">
        <div className="space-y-2 rounded-xl border border-line p-4">
          <p className="break-words text-xl font-semibold">{form.displayName || data.profileName}</p>
          {(form.title || data.profileTitle) && <p className="text-sm text-muted">{form.title || data.profileTitle}</p>}
          {form.about && <p className="break-words text-sm">{form.about}</p>}
          {specialties && <p className="break-words text-sm font-medium">{specialties}</p>}
          {[
            form.contactPhone || data.publicFirmContacts.phone,
            form.contactWhatsApp || data.publicFirmContacts.whatsapp,
            form.contactEmail || data.publicFirmContacts.email,
          ]
            .filter(Boolean)
            .map((contact, index) => (
              <p key={index} className="break-all text-sm text-muted">
                {contact}
              </p>
            ))}
        </div>
      </Dialog>
    </div>
  );
}
