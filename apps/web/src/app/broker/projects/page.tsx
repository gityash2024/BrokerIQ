'use client';

import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Clock3, ExternalLink, Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  formatINR,
  POSSESSION_LABELS,
  projectDetailsForm,
  projectReservationLabels,
  projectScope,
  projectUnitForm,
  projectUnitPayload,
  saleProjectDetailsPayload,
  type LocalityListItem,
  type ProjectReservationRecord,
  type SaleProject,
  type SaleProjectUnit,
} from '@brokeriq/shared';
import { PageHeader } from '@/components/panel/shell';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { Badge, Empty } from '@/components/ui/misc';
import { ApiErrorState } from '@/components/ui/api-error';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { api, errorMessage } from '@/lib/api';

export default function BrokerProjectsPage() {
  const cache = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [editProject, setEditProject] = useState<SaleProject | 'new' | null>(null);
  const [editUnit, setEditUnit] = useState<{ towerId: string; unit?: SaleProjectUnit } | null>(null);
  const [hold, setHold] = useState<ProjectReservationRecord | null>(null);
  const [tower, setTower] = useState('');
  const list = useQuery({ queryKey: ['sale-projects'], queryFn: () => api<SaleProject[]>('/broker/projects') });
  const reservations = useQuery({
    queryKey: ['sale-project-reservations'],
    queryFn: () => api<ProjectReservationRecord[]>('/broker/projects/reservations'),
  });
  const detail = useQuery({
    queryKey: ['sale-project', selected],
    enabled: !!selected,
    queryFn: () => api<SaleProject>('/broker/projects/' + selected),
  });
  const refresh = () => Promise.all(['sale-projects', 'sale-project', 'sale-project-reservations'].map((key) => cache.invalidateQueries({ queryKey: [key] })));
  const mutation = useMutation({
    mutationFn: ({ path, body }: { path: string; body: unknown }) => api(path, { method: 'POST', body }),
    onSuccess: async () => {
      await refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const project = detail.data;
  return (
    <>
      <PageHeader
        title="New Projects"
        subtitle="Manage projects, units and buyer reservations"
        actions={
          <Button onClick={() => setEditProject('new')}>
            <Plus className="size-4" /> New project
          </Button>
        }
      />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(240px,0.65fr)_minmax(0,1.5fr)]">
        <section className="space-y-3">
          <h2 className="font-semibold">Your projects</h2>
          {list.isPending ? (
            <LoadingArtwork className="h-24" />
          ) : list.isError ? (
            <ApiErrorState error={list.error} onRetry={() => list.refetch()} />
          ) : !list.data?.length ? (
            <Empty icon={<Building2 className="size-6" />} title="No projects yet" text="Create a project to add towers, units and prices." />
          ) : (
            list.data.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={selected === item.id}
                onClick={() => {
                  setSelected(item.id);
                  setTower('');
                }}
                className={`card w-full space-y-2 p-4 text-left hover:border-brand-400 ${selected === item.id ? 'border-brand-500' : ''}`}
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <p className="font-semibold">{item.name}</p>
                  <Badge tone={item.isActive ? 'success' : 'neutral'}>{item.isActive ? 'Published' : 'Draft'}</Badge>
                </div>
                <p className="text-sm text-muted">
                  {item.builder.name} · {item.locality.name}
                </p>
              </button>
            ))
          )}
        </section>
        <section className="space-y-4">
          {selected && detail.isPending && <LoadingArtwork className="h-32" />}
          {detail.isError && <ApiErrorState error={detail.error} onRetry={() => detail.refetch()} />}
          {project && (
            <div className="card space-y-5 p-4 sm:p-5">
              <div className="flex flex-wrap justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-semibold">{project.name}</h2>
                  <p className="text-sm text-muted">
                    {project.builder.name} · {project.locality.name}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setEditProject(project)}>
                    Edit project
                  </Button>
                  <Button
                    size="sm"
                    loading={mutation.isPending}
                    onClick={() =>
                      mutation.mutate({
                        path: `/broker/projects/${project.id}/publication`,
                        body: { published: !project.isActive },
                      })
                    }
                  >
                    {project.isActive ? 'Withdraw' : 'Publish'}
                  </Button>
                  {project.isActive && (
                    <Button size="sm" variant="ghost" external href={`/projects/${project.slug}`}>
                      <ExternalLink className="size-4" /> View project
                    </Button>
                  )}
                </div>
              </div>
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  mutation.mutate({ path: `/broker/projects/${project.id}/towers`, body: { name: tower } }, { onSuccess: () => setTower('') });
                }}
              >
                <Field label="Tower name">
                  <Input value={tower} onChange={(event) => setTower(event.target.value)} required />
                </Field>
                <Button type="submit" size="sm" variant="secondary" disabled={!tower.trim() || mutation.isPending}>
                  Add tower
                </Button>
              </form>
              {project.towers?.map((item) => (
                <article key={item.id} className="rounded-xl border border-line p-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold">{item.name}</h3>
                    <Button size="sm" variant="secondary" onClick={() => setEditUnit({ towerId: item.id })}>
                      Add unit
                    </Button>
                  </div>
                  {item.units.map((unit) => (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2" key={unit.id}>
                      <div>
                        <p className="font-medium">
                          {unit.label} · {unit.configuration}
                        </p>
                        <p className="text-sm text-muted">
                          {formatINR(unit.pricePaise / 100)} · {formatINR(unit.bookingPaise / 100)} booking
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge>{unit.isListed ? 'Listed' : 'Hidden'}</Badge>
                        <Button size="sm" variant="ghost" onClick={() => setEditUnit({ towerId: item.id, unit })}>
                          Edit
                        </Button>
                      </div>
                    </div>
                  ))}
                </article>
              ))}
            </div>
          )}
          <div className="card space-y-3 p-4 sm:p-5">
            <h2 className="flex items-center gap-2 font-semibold">
              <Clock3 className="size-4 text-brand-600" /> Reservations
            </h2>
            {reservations.isError ? (
              <ApiErrorState error={reservations.error} onRetry={() => reservations.refetch()} />
            ) : reservations.isPending ? (
              <LoadingArtwork className="h-20" />
            ) : !reservations.data?.length ? (
              <p className="text-sm text-muted">No reservation requests.</p>
            ) : (
              reservations.data.map((row) => (
                <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2">
                  <div>
                    <p className="font-medium">{projectScope(row)}</p>
                    <p className="text-sm text-muted">
                      {formatINR(row.bookingPaise / 100)} booking{row.payment?.status === 'REVIEW' ? ' · Payment review required' : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{projectReservationLabels[row.status]}</Badge>
                    {row.status === 'REQUESTED' && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={mutation.isPending}
                          onClick={() => mutation.mutate({ path: `/broker/projects/reservations/${row.id}/decline`, body: {} })}
                        >
                          Decline
                        </Button>
                        <Button size="sm" onClick={() => setHold(row)}>
                          Approve hold
                        </Button>
                      </>
                    )}
                    {row.dealId && (
                      <Button size="sm" variant="secondary" href={`/broker/deals/${row.dealId}`}>
                        View deal
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
      {editProject && (
        <ProjectDialog
          project={editProject === 'new' ? undefined : editProject}
          close={() => setEditProject(null)}
          saved={async (id) => {
            setSelected(id);
            setEditProject(null);
            await refresh();
          }}
        />
      )}
      {editUnit && project && (
        <UnitDialog
          project={project.id}
          {...editUnit}
          close={() => setEditUnit(null)}
          saved={async () => {
            setEditUnit(null);
            await refresh();
          }}
        />
      )}
      {hold && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setHold(null);
          }}
          title="Approve reservation hold"
        >
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              const hours = Number(new FormData(event.currentTarget).get('hours'));
              mutation.mutate({ path: `/broker/projects/reservations/${hold.id}/hold`, body: { hours } }, { onSuccess: () => setHold(null) });
            }}
          >
            <p className="text-sm text-muted">{projectScope(hold)}</p>
            <Field label="Hold duration in hours">
              <Input name="hours" type="number" min={1} max={168} defaultValue={48} required />
            </Field>
            <Button type="submit" loading={mutation.isPending}>
              Approve hold
            </Button>
          </form>
        </Dialog>
      )}
    </>
  );
}

function ProjectDialog({ project, close, saved }: { project?: SaleProject; close: () => void; saved: (id: string) => void }) {
  const [form, setForm] = useState(() => projectDetailsForm(project));
  const localities = useQuery({ queryKey: ['localities-all'], queryFn: () => api<LocalityListItem[]>('/public/localities', { auth: false }) });
  const save = useMutation({
    mutationFn: () =>
      api<SaleProject>(project ? '/broker/projects/' + project.id : '/broker/projects', {
        method: project ? 'PATCH' : 'POST',
        body: saleProjectDetailsPayload(form),
      }),
    onSuccess: (row) => saved(row.id),
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={project ? 'Edit project' : 'New project'}
    >
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Project name">
          <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Builder">
          <Input required value={form.builderName} onChange={(e) => setForm({ ...form, builderName: e.target.value })} />
        </Field>
        <Field label="Locality">
          <Select required value={form.localityId} onChange={(e) => setForm({ ...form, localityId: e.target.value })}>
            <option value="">Select locality</option>
            {localities.data?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="RERA number">
          <Input value={form.reraNumber} onChange={(e) => setForm({ ...form, reraNumber: e.target.value })} />
        </Field>
        <Field label="Possession status">
          <Select value={form.possession} onChange={(e) => setForm({ ...form, possession: e.target.value as typeof form.possession })}>
            <option value="">Select status</option>
            {Object.entries(POSSESSION_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Possession date">
          <Input type="date" value={form.possessionDate} onChange={(e) => setForm({ ...form, possessionDate: e.target.value })} />
        </Field>
        <Field label="Minimum price in ₹">
          <Input type="number" min={1} value={form.minPrice} onChange={(e) => setForm({ ...form, minPrice: e.target.value })} />
        </Field>
        <Field label="Maximum price in ₹">
          <Input type="number" min={1} value={form.maxPrice} onChange={(e) => setForm({ ...form, maxPrice: e.target.value })} />
        </Field>
        <Field label="Brochure URL">
          <Input type="url" value={form.brochureUrl} onChange={(e) => setForm({ ...form, brochureUrl: e.target.value })} />
        </Field>
        <Field label="Amenities">
          <Input value={form.amenities} placeholder="Separate with commas" onChange={(e) => setForm({ ...form, amenities: e.target.value })} />
        </Field>
        <Field label="Photo URLs">
          <Textarea value={form.photos} placeholder="One URL per line" onChange={(e) => setForm({ ...form, photos: e.target.value })} />
        </Field>
        <Field label="Description">
          <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </Field>
        <Button type="submit" loading={save.isPending}>
          {project ? 'Save changes' : 'Create draft'}
        </Button>
      </form>
    </Dialog>
  );
}

function UnitDialog({
  project,
  towerId,
  unit,
  close,
  saved,
}: {
  project: string;
  towerId: string;
  unit?: SaleProjectUnit;
  close: () => void;
  saved: () => void;
}) {
  const [form, setForm] = useState(() => projectUnitForm(unit));
  const save = useMutation({
    mutationFn: () =>
      api(`/broker/projects/${project}/towers/${towerId}/units${unit ? '/' + unit.id : ''}`, {
        method: unit ? 'PATCH' : 'POST',
        body: projectUnitPayload(form),
      }),
    onSuccess: saved,
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={unit ? 'Edit unit' : 'Add unit'}
    >
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        {(
          [
            ['label', 'Unit number', 'text'],
            ['configuration', 'Configuration', 'text'],
            ['floor', 'Floor', 'text'],
            ['areaSqFt', 'Area in sq ft', 'number'],
            ['price', 'Unit price in ₹', 'number'],
            ['booking', 'Booking amount in ₹', 'number'],
          ] as const
        ).map(([key, title, type]) => (
          <Field label={title} key={key}>
            <Input
              type={type}
              step={type === 'number' ? '0.01' : undefined}
              required={!['floor', 'areaSqFt'].includes(key)}
              value={form[key]}
              onChange={(e) => setForm({ ...form, [key]: e.target.value })}
            />
          </Field>
        ))}
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={form.isListed} onChange={(e) => setForm({ ...form, isListed: e.target.checked })} /> Show on public project
        </label>
        <Button type="submit" loading={save.isPending}>
          Save unit
        </Button>
      </form>
    </Dialog>
  );
}
