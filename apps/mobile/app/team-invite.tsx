import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useState } from 'react';
import { roleModulePermissions, delegatedGrant } from '@brokeriq/shared';
import { useConfig } from '@/lib/config';
import { Share, View } from 'react-native';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { router } from 'expo-router';
import { useTheme } from '@/lib/theme';
import { BrokerScreen, NativeCard } from '@/launch/screen';
import { DelegatedPermissions } from '@/components/delegated-permissions';
import { post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation } from '@/lib/hooks';
import { Button, Input, Sheet, Txt } from '@/ui';

export default function TeamInvite() {
  const { c } = useTheme();
  const { isBrokerAdmin } = useAuth();
  const [form, setForm] = useState({ name: '', email: '', role: 'BROKER_AGENT' });
  const [roleOpen, setRoleOpen] = useState(false);
  const roleLabels: Record<string, string> = { BROKER_AGENT: 'Agent', BROKER_ADMIN: 'Admin', SUB_BROKER_ADMIN: 'Sub-Broker Admin', PROPERTY_OWNER: 'Property Owner' };
  const [selection, setPermissions] = useState<string[] | null>(null);
  const { modules, loaded } = useConfig();
  const permissions = selection ?? roleModulePermissions(modules, form.role).flatMap(({ key, actions }) =>
    actions.map((action) => delegatedGrant(key, action)));
  const invite = useApiMutation(
    () =>
      post<{ link: string; emailed: boolean }>('/broker/team/invite', {
        ...form,
        ...(form.role === 'SUB_BROKER_ADMIN' ? { delegatedPermissions: permissions } : {}),
        ...(['BROKER_ADMIN', 'BROKER_AGENT'].includes(form.role) && selection !== null ? { rolePermissions: selection } : {}),
      }),
    {
      invalidate: [['team']],
      success: (result) => (result.emailed ? 'Invite email भेजी गई' : 'Invite link बना'),
      onSuccess: async (result) => {
        await Share.share({ message: `${form.name}, हमारी BrokerIQ team join करें: ${result.link}` });
        router.replace('/team');
      },
    },
  );

  return (
    <BrokerScreen title="Invite Team Member" back>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16 }}>
        <NativeCard style={{ gap: 14, padding: 0, backgroundColor: 'transparent' }}>
          {!isBrokerAdmin ? (
            <Txt>Broker Admin access required.</Txt>
          ) : (
            <>
              <Input label="नाम" value={form.name} onChangeText={(name) => setForm({ ...form, name })} />
              <Input
                label="Email"
                value={form.email}
                onChangeText={(email) => setForm({ ...form, email })}
                keyboardType="email-address"
                autoCapitalize="none"
              />
              <View style={{ gap: 6 }}>
                <Txt v="caption" color="muted">Role</Txt>
                <Button title={roleLabels[form.role]} accessibilityLabel="Choose team role" variant="secondary" onPress={() => setRoleOpen(true)} />
              </View>
              {form.role !== 'PROPERTY_OWNER' && <DelegatedPermissions role={form.role} value={permissions} onChange={setPermissions} />}

            </>
          )}
        </NativeCard>
      </ScrollView>
      {isBrokerAdmin && <View style={{ padding: 12, borderTopWidth: 1, borderTopColor: c.line }}>
        <Button title="Send invite" loading={invite.isPending} disabled={!form.name || !form.email || (form.role !== 'PROPERTY_OWNER' && !loaded)} onPress={() => invite.mutate(undefined)} />
      </View>}
      </KeyboardAvoidingView>
      <Sheet open={roleOpen} onClose={() => setRoleOpen(false)} title="Team role">
        {(['BROKER_AGENT', 'BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'PROPERTY_OWNER'] as const).map((role) => (
          <Button key={role} title={roleLabels[role]} variant={form.role === role ? 'primary' : 'secondary'} onPress={() => { setForm({ ...form, role }); setPermissions(null); setRoleOpen(false); }} />
        ))}
      </Sheet>
    </BrokerScreen>
  );
}
