import { useState } from 'react';
import { ScrollView, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import { brokerWorkspaceGroups, hasDelegatedAccess, moduleAllowed } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { useConfig } from '@/lib/config';
import { toast } from '@/lib/toast';
import { Button, Chip, Sheet } from '@/ui';

export function NativeInventoryTabs({ active }: { active: string }) {
  const { user } = useAuth();
  const { width } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const { modules } = useConfig();
  const role = user?.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : (user?.role ?? '');
  const group = brokerWorkspaceGroups(undefined, 'BROKER_ADMIN').find((entry) => entry.key === 'inventory');
  const sections = (
    <ScrollView horizontal={width >= 900} showsHorizontalScrollIndicator={false} accessibilityLabel="Inventory sections" contentContainerStyle={{ gap: 6, paddingTop: 4, paddingBottom: 6, flexDirection: width >= 900 ? 'row' : 'column' }}>
      {group?.links
        .filter((link) => link.nativeHref && !link.href.includes('?'))
        .map((link) => {
          const canOpen =
            moduleAllowed(modules, link.module, role) &&
            hasDelegatedAccess(user, link.module, 'view') &&
            (!link.adminOnly || ((user?.role === 'BROKER_ADMIN' || user?.role === 'SUB_BROKER_ADMIN') && hasDelegatedAccess(user, 'inventory', 'approve')));
          return (
            <Chip
              key={link.href}
              style={{ minHeight: 48, paddingHorizontal: 12, alignSelf: width >= 900 ? 'flex-start' : 'stretch' }}
              textStyle={{ fontSize: 12, fontWeight: '600' }}
              label={link.label}
              active={active === link.href}
              onPress={() => {
                if (!canOpen)
                  toast.info(
                    link.adminOnly
                      ? 'Publication review requires Broker Admin approval access.'
                      : 'Ask your Broker Admin for access to this inventory section.',
                  );
                else { setOpen(false); if (active !== link.href) router.push(link.href === '/broker/inventory/data' ? '/(broker)/inventory-ledger' : (link.nativeHref as never)); }
              }}
            />
          );
        })}
    </ScrollView>
  );
  return width >= 900 ? sections : <><Button title="Views" size="sm" variant="secondary" onPress={() => setOpen(true)} /><Sheet open={open} onClose={() => setOpen(false)} title="Inventory sections">{sections}</Sheet></>;
}
