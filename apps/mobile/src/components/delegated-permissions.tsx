import { FormHeading, workspaceIcon } from '@/components/workspace-heading';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { ChevronDown, ChevronRight } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { roleModulePermissions, delegatedGrant } from '@brokeriq/shared';
import { useConfig } from '@/lib/config';
import { Card, Chip, Txt } from '@/ui';

export function DelegatedPermissions({ value, onChange, role = 'SUB_BROKER_ADMIN' }: { value: string[]; onChange: (value: string[]) => void; role?: string }) {
  const { modules, loaded } = useConfig();
  const { c } = useTheme();
  const [expanded, setExpanded] = useState<string[]>([]);
  if (!loaded) return <Txt color="muted">Loading available permissions…</Txt>;
  return (
    <View style={{ gap: 10 }}>
      <FormHeading title="Module access" />
      <Txt v="caption" color="muted">
        Choose individual actions. Unchecked actions remain restricted.
      </Txt>
      {roleModulePermissions(modules, role).map((module) => {
        const Icon = workspaceIcon(module.name);
        return (
          <Card key={module.key} style={{ paddingHorizontal: 12, paddingVertical: 2, gap: 0, borderWidth: 0, borderBottomWidth: 1, borderRadius: 0 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: expanded.includes(module.key) }}
              accessibilityLabel={`${module.name} permissions`}
              onPress={() => setExpanded((current) => (current.includes(module.key) ? current.filter((key) => key !== module.key) : [...current, module.key]))}
              style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 }}
            >
              <View
                accessible={false}
                style={{ width: 30, height: 30, borderRadius: 8, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}
              >
                <Icon size={18} color={c.brand} />
              </View>
              <Txt v="bodyStrong" style={{ flex: 1 }}>
                {module.name}
              </Txt>
              <Txt v="caption" color="muted">
                {module.actions.filter((action) => value.includes(delegatedGrant(module.key, action))).length}/{module.actions.length}
              </Txt>
              {expanded.includes(module.key) ? <ChevronDown size={18} color={c.muted} /> : <ChevronRight size={18} color={c.muted} />}
            </Pressable>
            {expanded.includes(module.key) && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {module.actions.map((action) => {
                  const grant = delegatedGrant(module.key, action);
                  return (
                    <Chip
                      key={grant}
                      label={
                        action === 'confirm_availability'
                          ? 'Confirm availability / edit assigned properties'
                          : action === 'verify_token_payment'
                            ? 'Verify token payments'
                            : action === 'approve_details'
                              ? 'Approve property details access'
                              : (action[0].toUpperCase() + action.slice(1)).replaceAll('_', ' ')
                      }
                      active={value.includes(grant)}
                      onPress={() => onChange(value.includes(grant) ? value.filter((item) => item !== grant) : [...value, grant])}
                    />
                  );
                })}
              </View>
            )}
          </Card>
        );
      })}
    </View>
  );
}
