import { View } from 'react-native';
import { router } from 'expo-router';
import { Building2, ClipboardCheck, Database, FileText, Megaphone } from 'lucide-react-native';
import { brokerWorkspaceGroups, hasDelegatedAccess, moduleAllowed } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { useConfig } from '@/lib/config';
import { useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { Chip } from '@/ui';

const icons: Record<string, typeof Building2> = {
  '/broker/inventory': Building2,
  '/broker/inventory/data': Database,
  '/broker/inventory/pdf': FileText,
  '/broker/publications': ClipboardCheck,
  '/broker/listings': Megaphone,
};

export function NativeInventoryTabs({ active }: { active: string }) {
  const { user } = useAuth();
  const { c } = useTheme();
  const { modules } = useConfig();
  const role = user?.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : (user?.role ?? '');
  const group = brokerWorkspaceGroups(undefined, 'BROKER_ADMIN').find((entry) => entry.key === 'inventory');
  return (
    <View accessibilityLabel="Inventory sections" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingVertical: 6 }}>
      {group?.links
        .filter((link) => link.nativeHref && !link.href.includes('?'))
        .map((link) => {
          const canOpen =
            moduleAllowed(modules, link.module, role) &&
            hasDelegatedAccess(user, link.module, 'view') &&
            (!link.adminOnly || ((user?.role === 'BROKER_ADMIN' || user?.role === 'SUB_BROKER_ADMIN') && hasDelegatedAccess(user, 'inventory', 'approve')));
          const Icon = icons[link.href] ?? Building2;
          return (
            <Chip
              key={link.href}
              style={{ minHeight: 44, paddingHorizontal: 10 }}
              textStyle={{ fontSize: 12, fontWeight: '600' }}
              icon={<Icon size={16} color={active === link.href ? c.brand : c.muted} />}
              label={link.label}
              active={active === link.href}
              onPress={() => {
                if (!canOpen)
                  toast.info(
                    link.adminOnly
                      ? 'Publication review requires Broker Admin approval access.'
                      : 'Ask your Broker Admin for access to this inventory section.',
                  );
                else if (active !== link.href) router.push(link.href === '/broker/inventory/data' ? '/(broker)/inventory-ledger' : (link.nativeHref as never));
              }}
            />
          );
        })}
    </View>
  );
}
