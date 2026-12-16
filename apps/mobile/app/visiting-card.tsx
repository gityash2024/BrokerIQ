import { useState } from 'react';
import { Linking, Share, Switch, View } from 'react-native';
import { Image } from 'expo-image';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Download, ExternalLink, Share2 } from 'lucide-react-native';
import { type VisitingCardSettings, type VisitingCardSettingsView } from '@brokeriq/shared';
import { accountScope, api, captureAccountContext } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFlag } from '@/lib/config';
import { showError } from '@/lib/hooks';
import { toast } from '@/lib/toast';
import { useTheme } from '@/lib/theme';
import { Button, Card, Chip, Empty, ErrorView, Header, Input, Loader, Row, Screen, Segmented, Sheet, Txt } from '@/ui';

export default function VisitingCard() {
  const enabled = useFlag('visiting_card');
  const { user } = useAuth();
  const [scope, setScope] = useState<'me' | 'firm'>('me');
  const q = useQuery({
    queryKey: ['broker-card', accountScope(user ?? undefined), scope],
    queryFn: () => api<VisitingCardSettingsView>('/broker/visiting-card/' + scope, { ownerContext: captureAccountContext() }),
    enabled: enabled && !!user?.organization,
  });
  return (
    <Screen edges={['top', 'bottom']} keyboard contentStyle={{ gap: 12 }}>
      <Header title="Visiting card" />
      {!enabled || !user?.organization ? (
        <Empty title="Visiting cards are currently unavailable" />
      ) : (
        <>
          <Segmented
            value={scope}
            onChange={setScope}
            options={[
              { value: 'me', label: 'My card' },
              { value: 'firm', label: 'Firm card' },
            ]}
          />
          {q.isError ? <ErrorView error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <Loader /> : <CardEditor key={scope + user.id} data={q.data} />}
        </>
      )}
    </Screen>
  );
}

function CardEditor({ data }: { data: VisitingCardSettingsView }) {
  const { c } = useTheme();
  const [form, setForm] = useState(data.settings);
  const [specialties, setSpecialties] = useState(form.specialties.join(', '));
  const [area, setArea] = useState('');
  const [preview, setPreview] = useState(false);
  const [live, setLive] = useState(data.settings.enabled);
  const set = (patch: Partial<VisitingCardSettings>) => setForm((current) => ({ ...current, ...patch }));
  const save = useMutation({
    mutationFn: () =>
      api<VisitingCardSettingsView>('/broker/visiting-card/' + data.scope, {
        method: 'PUT',
        body: {
          ...form,
          specialties: specialties
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean),
        },
        ownerContext: captureAccountContext(),
      }),
    onSuccess: (response) => {
      setForm(response.settings);
      setLive(response.settings.enabled);
      toast.success('Visiting card updated');
    },
    onError: showError,
  });
  const areas = data.localities
    .filter((item) => form.localityIds.includes(item.id) || item.name.toLowerCase().includes(area.trim().toLowerCase()))
    .sort((left, right) => Number(form.localityIds.includes(right.id)) - Number(form.localityIds.includes(left.id)))
    .slice(0, 14);
  return (
    <>
      <Card style={{ padding: 14, gap: 10 }}>
        <Row gap={10}>
          <Txt v="title" style={{ flex: 1 }}>
            Public profile
          </Txt>
          <Txt v="caption">Card active</Txt>
          <Switch
            accessibilityLabel="Card active"
            value={form.enabled}
            disabled={!data.editable}
            onValueChange={(enabled) => set({ enabled })}
            trackColor={{ true: c.brand }}
          />
        </Row>
        <Input
          label="Display name"
          placeholder={data.profileName}
          maxLength={80}
          value={form.displayName ?? ''}
          editable={data.editable}
          onChangeText={(displayName) => set({ displayName })}
        />
        <Input
          label="Role or title"
          placeholder={data.profileTitle}
          maxLength={60}
          value={form.title ?? ''}
          editable={data.editable}
          onChangeText={(title) => set({ title })}
        />
        <Input label="About" maxLength={360} multiline value={form.about ?? ''} editable={data.editable} onChangeText={(about) => set({ about })} />
        <Input label="Specialties (comma separated)" maxLength={244} value={specialties} editable={data.editable} onChangeText={setSpecialties} />
        <Input label="Service areas" placeholder="Find a locality" value={area} onChangeText={setArea} />
        <Row wrap>
          {areas.map((item) => (
            <Chip
              key={item.id}
              label={item.name}
              active={form.localityIds.includes(item.id)}
              onPress={() =>
                data.editable &&
                set({
                  localityIds: form.localityIds.includes(item.id)
                    ? form.localityIds.filter((id) => id !== item.id)
                    : [...form.localityIds, item.id].slice(0, 8),
                })
              }
            />
          ))}
        </Row>
        <Input
          label="Public phone"
          keyboardType="phone-pad"
          placeholder={data.publicFirmContacts.phone ?? ''}
          maxLength={25}
          value={form.contactPhone ?? ''}
          editable={data.editable}
          onChangeText={(contactPhone) => set({ contactPhone })}
        />
        <Input
          label="Public WhatsApp"
          keyboardType="phone-pad"
          placeholder={data.publicFirmContacts.whatsapp ?? ''}
          maxLength={25}
          value={form.contactWhatsApp ?? ''}
          editable={data.editable}
          onChangeText={(contactWhatsApp) => set({ contactWhatsApp })}
        />
        <Input
          label="Public email"
          keyboardType="email-address"
          autoCapitalize="none"
          placeholder={data.publicFirmContacts.email ?? ''}
          maxLength={150}
          value={form.contactEmail ?? ''}
          editable={data.editable}
          onChangeText={(contactEmail) => set({ contactEmail })}
        />
        <Row wrap gap={7}>
          <Button title="Preview profile" size="sm" variant="secondary" onPress={() => setPreview(true)} />
          {data.editable && <Button title="Save public card" size="sm" loading={save.isPending} onPress={() => save.mutate()} />}
        </Row>
      </Card>
      <Card style={{ padding: 14, gap: 10, alignItems: 'center' }}>
        <Txt v="title">Share card</Txt>
        {live ? (
          <>
            <Image
              source={data.qrUrl}
              cachePolicy="none"
              accessibilityLabel="Visiting card QR"
              style={{ width: 190, height: 190, backgroundColor: '#fff', borderRadius: 12 }}
              contentFit="contain"
            />
            <Row wrap gap={7}>
              <Button
                title="Share"
                variant="whatsapp"
                size="sm"
                icon={<Share2 size={15} color="#fff" />}
                onPress={() => void Share.share({ message: data.url }).catch(showError)}
              />
              <Button
                title="Open card"
                variant="secondary"
                size="sm"
                icon={<ExternalLink size={15} color={c.brand} />}
                onPress={() => void Linking.openURL(data.url).catch(showError)}
              />
              <Button
                title="Contact file"
                variant="ghost"
                size="sm"
                icon={<Download size={15} color={c.brand} />}
                onPress={() => void Linking.openURL(data.contactUrl).catch(showError)}
              />
            </Row>
          </>
        ) : (
          <Txt color="muted">Card sharing is paused.</Txt>
        )}
      </Card>
      <Sheet open={preview} onClose={() => setPreview(false)} title="Card preview">
        <View style={{ gap: 8 }}>
          <Txt v="h3" translate={false}>
            {form.displayName || data.profileName}
          </Txt>
          {(form.title || data.profileTitle) && (
            <Txt v="small" color="muted" translate={false}>
              {form.title || data.profileTitle}
            </Txt>
          )}
          {form.about && <Txt translate={false}>{form.about}</Txt>}
          {specialties && (
            <Txt v="bodyStrong" translate={false}>
              {specialties}
            </Txt>
          )}
          {[
            form.contactPhone || data.publicFirmContacts.phone,
            form.contactWhatsApp || data.publicFirmContacts.whatsapp,
            form.contactEmail || data.publicFirmContacts.email,
          ]
            .filter(Boolean)
            .map((item, index) => (
              <Txt v="small" color="muted" key={index} translate={false}>
                {item}
              </Txt>
            ))}
        </View>
      </Sheet>
    </>
  );
}
