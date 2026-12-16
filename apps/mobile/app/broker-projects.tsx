import { useState } from 'react';
import { Switch, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Plus } from 'lucide-react-native';
import {
  formatINR,
  projectDetailsForm,
  projectReservationLabels,
  projectScope,
  projectUnitForm,
  projectUnitPayload,
  saleProjectDetailsPayload,
  type LocalityListItem,
  type ProjectDetailsForm,
  type ProjectReservationRecord,
  type ProjectUnitForm,
  type SaleProject,
  type SaleProjectUnit,
} from '@brokeriq/shared';
import { api, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { showError } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { Badge, Button, Card, Chip, Empty, ErrorView, Header, Input, Loader, Row, Screen, SectionTitle, Sheet, Txt } from '@/ui';

export default function BrokerProjects() {
  const { c } = useTheme();
  const { user } = useAuth();
  const admin = user?.role === 'BROKER_ADMIN' && !user.rolePermissions;
  const cache = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [projectEdit, setProjectEdit] = useState<SaleProject | 'new' | null>(null);
  const [unitEdit, setUnitEdit] = useState<{ towerId: string; unit?: SaleProjectUnit } | null>(null);
  const [hold, setHold] = useState<ProjectReservationRecord | null>(null);
  const [hours, setHours] = useState('48');
  const [tower, setTower] = useState('');
  const projects = useQuery({ queryKey: ['sale-projects'], enabled: admin, queryFn: () => api<SaleProject[]>('/broker/projects') });
  const detail = useQuery({
    queryKey: ['sale-project', selected],
    enabled: admin && !!selected,
    queryFn: () => api<SaleProject>('/broker/projects/' + selected),
  });
  const reservations = useQuery({
    queryKey: ['sale-project-reservations'],
    enabled: admin,
    queryFn: () => api<ProjectReservationRecord[]>('/broker/projects/reservations'),
  });
  const refresh = () => Promise.all(['sale-projects', 'sale-project', 'sale-project-reservations'].map((key) => cache.invalidateQueries({ queryKey: [key] })));
  const mutate = useMutation({
    mutationFn: ({ path, body }: { path: string; body: unknown }) => post(path, body),
    onSuccess: async () => {
      await refresh();
    },
    onError: showError,
  });
  const project = detail.data;
  return (
    <Screen edges={['top', 'bottom']}>
      <Header
        title="New Projects"
        subtitle="Units and buyer reservations"
        right={admin ? <Button size="sm" title="New" icon={<Plus size={16} color="#fff" />} onPress={() => setProjectEdit('new')} /> : undefined}
      />
      {!admin ? (
        <Empty title="Broker Admin access required" />
      ) : (
        <>
          <SectionTitle title="Your projects" />
          {projects.isPending ? (
            <Loader />
          ) : projects.isError ? (
            <ErrorView error={projects.error} onRetry={() => projects.refetch()} />
          ) : !projects.data?.length ? (
            <Empty title="No projects yet" icon={<Building2 size={24} color={c.brand} />} />
          ) : (
            projects.data.map((item) => (
              <Card key={item.id} style={{ padding: 12, marginBottom: 8 }}>
                <Row wrap>
                  <Txt v="bodyStrong" style={{ flex: 1 }}>
                    {item.name}
                  </Txt>
                  <Badge label={item.isActive ? 'Published' : 'Draft'} color={item.isActive ? c.success : c.muted} />
                </Row>
                <Txt v="caption" color="muted">
                  {item.builder.name} · {item.locality.name}
                </Txt>
                <Button
                  size="sm"
                  variant="secondary"
                  title={selected === item.id ? 'Close project' : 'Manage project'}
                  onPress={() => {
                    setSelected(selected === item.id ? null : item.id);
                    setTower('');
                  }}
                />
              </Card>
            ))
          )}
          {!!selected && detail.isPending && <Loader />}
          {detail.isError && <ErrorView error={detail.error} onRetry={() => detail.refetch()} />}
          {project && (
            <Card style={{ padding: 14, gap: 10 }}>
              <Txt v="h3">{project.name}</Txt>
              <Row wrap>
                <Button size="sm" title="Edit project" variant="secondary" onPress={() => setProjectEdit(project)} />
                <Button
                  size="sm"
                  title={project.isActive ? 'Withdraw' : 'Publish'}
                  loading={mutate.isPending}
                  onPress={() =>
                    mutate.mutate({
                      path: `/broker/projects/${project.id}/publication`,
                      body: { published: !project.isActive },
                    })
                  }
                />
                {project.isActive && <Button size="sm" title="View project" variant="secondary" onPress={() => router.push(`/project/${project.slug}`)} />}
              </Row>
              <Input value={tower} onChangeText={setTower} label="Tower name" />
              <Button
                title="Add tower"
                size="sm"
                variant="secondary"
                disabled={!tower.trim() || mutate.isPending}
                onPress={() => mutate.mutate({ path: `/broker/projects/${project.id}/towers`, body: { name: tower } }, { onSuccess: () => setTower('') })}
              />
              {project.towers?.map((item) => (
                <View key={item.id} style={{ borderTopWidth: 1, borderColor: c.line, gap: 5, paddingTop: 10 }}>
                  <Row wrap>
                    <Txt v="bodyStrong" style={{ flex: 1 }}>
                      {item.name}
                    </Txt>
                    <Button size="sm" title="Add unit" variant="secondary" onPress={() => setUnitEdit({ towerId: item.id })} />
                  </Row>
                  {item.units.map((unit) => (
                    <Row key={unit.id} wrap gap={6}>
                      <View style={{ flex: 1, minWidth: 165 }}>
                        <Txt v="bodyStrong">
                          {unit.label} · {unit.configuration}
                        </Txt>
                        <Txt v="caption" color="muted">
                          {formatINR(unit.pricePaise / 100)} · {formatINR(unit.bookingPaise / 100)} booking
                        </Txt>
                      </View>
                      <Badge label={unit.isListed ? 'Listed' : 'Hidden'} color={c.muted} />
                      <Button size="sm" title="Edit" variant="secondary" onPress={() => setUnitEdit({ towerId: item.id, unit })} />
                    </Row>
                  ))}
                </View>
              ))}
            </Card>
          )}
          <SectionTitle title="Reservations" />
          {reservations.isPending ? (
            <Loader />
          ) : reservations.isError ? (
            <ErrorView error={reservations.error} onRetry={() => reservations.refetch()} />
          ) : !reservations.data?.length ? (
            <Txt color="muted">No reservation requests.</Txt>
          ) : (
            reservations.data.map((row) => (
              <Card key={row.id} style={{ padding: 12, gap: 7, marginBottom: 8 }}>
                <Txt v="bodyStrong">{projectScope(row)}</Txt>
                <Txt v="caption" color="muted">
                  {formatINR(row.bookingPaise / 100)} booking{row.payment?.status === 'REVIEW' && ' · Payment review required'}
                </Txt>
                <Row wrap gap={6}>
                  <Badge label={projectReservationLabels[row.status]} color={c.brand} />
                  {row.status === 'REQUESTED' && (
                    <>
                      <Button
                        size="sm"
                        title="Decline"
                        variant="secondary"
                        disabled={mutate.isPending}
                        onPress={() => mutate.mutate({ path: `/broker/projects/reservations/${row.id}/decline`, body: {} })}
                      />
                      <Button
                        size="sm"
                        title="Approve hold"
                        onPress={() => {
                          setHold(row);
                          setHours('48');
                        }}
                      />
                    </>
                  )}
                  {row.dealId && <Button size="sm" title="View deal" variant="secondary" onPress={() => router.push(`/deals/${row.dealId}`)} />}
                </Row>
              </Card>
            ))
          )}
        </>
      )}
      {projectEdit && (
        <ProjectEditor
          project={projectEdit === 'new' ? undefined : projectEdit}
          close={() => setProjectEdit(null)}
          saved={async (id) => {
            setSelected(id);
            setProjectEdit(null);
            await refresh();
          }}
        />
      )}
      {unitEdit && project && (
        <UnitEditor
          projectId={project.id}
          {...unitEdit}
          close={() => setUnitEdit(null)}
          saved={async () => {
            setUnitEdit(null);
            await refresh();
          }}
        />
      )}
      {hold && (
        <Sheet open title="Approve reservation hold" onClose={() => setHold(null)}>
          <View style={{ gap: 12 }}>
            <Txt color="muted">{projectScope(hold)}</Txt>
            <Input label="Hold duration in hours" value={hours} onChangeText={setHours} keyboardType="number-pad" />
            <Button
              title="Approve hold"
              loading={mutate.isPending}
              onPress={() =>
                mutate.mutate(
                  {
                    path: `/broker/projects/reservations/${hold.id}/hold`,
                    body: { hours: Number(hours) },
                  },
                  { onSuccess: () => setHold(null) },
                )
              }
            />
          </View>
        </Sheet>
      )}
    </Screen>
  );
}

function ProjectEditor({ project, close, saved }: { project?: SaleProject; close: () => void; saved: (id: string) => void }) {
  const [form, setForm] = useState(() => projectDetailsForm(project));
  const [locality, setLocality] = useState(project?.locality.name ?? '');
  const places = useQuery({ queryKey: ['localities-all'], queryFn: () => api<LocalityListItem[]>('/public/localities', { auth: false }) });
  const found = places.data?.filter((item) => item.name.toLowerCase().includes(locality.trim().toLowerCase())).slice(0, 7) ?? [];
  const save = useMutation({
    mutationFn: () =>
      api<SaleProject>(project ? '/broker/projects/' + project.id : '/broker/projects', {
        method: project ? 'PATCH' : 'POST',
        body: saleProjectDetailsPayload(form),
      }),
    onSuccess: (row) => saved(row.id),
    onError: showError,
  });
  const field = (key: keyof ProjectDetailsForm, label: string, numeric = false) => (
    <Input label={label} value={form[key]} keyboardType={numeric ? 'decimal-pad' : 'default'} onChangeText={(value) => setForm({ ...form, [key]: value })} />
  );
  return (
    <Sheet open title={project ? 'Edit project' : 'New project'} onClose={close}>
      <View style={{ gap: 10 }}>
        {field('name', 'Project name')}
        {field('builderName', 'Builder')}
        <Input
          label="Locality"
          value={locality}
          onChangeText={(text) => {
            setLocality(text);
            setForm({ ...form, localityId: '' });
          }}
        />
        {!form.localityId && (
          <Row wrap gap={6}>
            {found.map((item) => (
              <Chip
                key={item.id}
                label={item.name}
                onPress={() => {
                  setForm({ ...form, localityId: item.id });
                  setLocality(item.name);
                }}
              />
            ))}
          </Row>
        )}
        {places.isError && <ErrorView error={places.error} onRetry={() => places.refetch()} />}
        {field('reraNumber', 'RERA number')}
        <Row wrap gap={6}>
          <Chip
            label="Ready to move"
            active={form.possession === 'READY_TO_MOVE'}
            onPress={() => setForm({ ...form, possession: form.possession === 'READY_TO_MOVE' ? '' : 'READY_TO_MOVE' })}
          />
          <Chip
            label="Under construction"
            active={form.possession === 'UNDER_CONSTRUCTION'}
            onPress={() => setForm({ ...form, possession: form.possession === 'UNDER_CONSTRUCTION' ? '' : 'UNDER_CONSTRUCTION' })}
          />
        </Row>
        {field('possessionDate', 'Possession date (YYYY-MM-DD)')}
        {field('minPrice', 'Minimum price in ₹', true)}
        {field('maxPrice', 'Maximum price in ₹', true)}
        {field('brochureUrl', 'Brochure URL')}
        {field('amenities', 'Amenities (comma separated)')}
        <Input label="Photo URLs (one per line)" multiline value={form.photos} onChangeText={(photos) => setForm({ ...form, photos })} />
        <Input label="Description" multiline value={form.description} onChangeText={(description) => setForm({ ...form, description })} />
        <Button
          title={project ? 'Save changes' : 'Create draft'}
          loading={save.isPending}
          disabled={!form.name.trim() || !form.builderName.trim() || !form.localityId}
          onPress={() => save.mutate()}
        />
      </View>
    </Sheet>
  );
}

function UnitEditor({
  projectId,
  towerId,
  unit,
  close,
  saved,
}: {
  projectId: string;
  towerId: string;
  unit?: SaleProjectUnit;
  close: () => void;
  saved: () => void;
}) {
  const [form, setForm] = useState<ProjectUnitForm>(() => projectUnitForm(unit));
  const save = useMutation({
    mutationFn: () =>
      api(`/broker/projects/${projectId}/towers/${towerId}/units${unit ? '/' + unit.id : ''}`, {
        method: unit ? 'PATCH' : 'POST',
        body: projectUnitPayload(form),
      }),
    onSuccess: saved,
    onError: showError,
  });
  return (
    <Sheet open title={unit ? 'Edit unit' : 'Add unit'} onClose={close}>
      <View style={{ gap: 10 }}>
        {(
          [
            ['label', 'Unit number'],
            ['configuration', 'Configuration'],
            ['floor', 'Floor'],
            ['areaSqFt', 'Area in sq ft'],
            ['price', 'Unit price in ₹'],
            ['booking', 'Booking amount in ₹'],
          ] as const
        ).map(([key, label]) => (
          <Input
            key={key}
            label={label}
            value={form[key]}
            keyboardType={['price', 'booking', 'areaSqFt'].includes(key) ? 'decimal-pad' : 'default'}
            onChangeText={(value) => setForm({ ...form, [key]: value })}
          />
        ))}
        <Row gap={10}>
          <Switch accessibilityLabel="Show on public project" value={form.isListed} onValueChange={(isListed) => setForm({ ...form, isListed })} />
          <Txt style={{ flex: 1 }}>Show on public project</Txt>
        </Row>
        <Button
          title="Save unit"
          loading={save.isPending}
          disabled={!form.label.trim() || !form.configuration.trim() || !form.price || !form.booking}
          onPress={() => save.mutate()}
        />
      </View>
    </Sheet>
  );
}
