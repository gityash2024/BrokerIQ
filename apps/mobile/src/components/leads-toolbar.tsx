import { View } from 'react-native';
import { router } from 'expo-router';
import { AlarmClock, CalendarDays, ClipboardList, GitBranch, Plus, Search, SlidersHorizontal } from 'lucide-react-native';
import { Button, IconBtn, Input } from '@/ui';
import { useTheme } from '@/lib/theme';
import { CompactActionRail } from './compact-action-rail';
import { useT } from '@/lib/i18n';

export function LeadsToolbar({
  text,
  onChangeText,
  canCreate,
  activeCount,
  onOpenFilters,
}: {
  text: string;
  onChangeText: (text: string) => void;
  canCreate: boolean;
  activeCount: number;
  onOpenFilters: () => void;
}) {
  const { c } = useTheme();
  const t = useT();
  const destinations = [
    { label: 'Requirements', path: '/requirements', Icon: ClipboardList },
    { label: 'Pipeline', path: '/pipeline', Icon: GitBranch },
    { label: 'Follow-ups', path: '/follow-ups', Icon: AlarmClock },
    { label: 'Visits', path: '/visits', Icon: CalendarDays },
  ] as const;

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Input
          value={text}
          onChangeText={onChangeText}
          placeholder="Lead ID / name / phone"
          accessibilityLabel={t('Lead ID / name / phone')}
          icon={<Search size={17} color={c.muted} />}
          containerStyle={{ flex: 1, minWidth: 0 }}
        />
        <Button
          access={canCreate}
          accessibilityLabel="Add lead"
          icon={<Plus size={20} color={c.onPrimary} />}
          size="sm"
          style={{ width: 48, paddingHorizontal: 0 }}
          onPress={() => router.push('/add-lead')}
        />
        <IconBtn
          accessibilityLabel={t(activeCount > 0 ? `Filters (${activeCount})` : 'Filters')}
          badge={activeCount}
          style={{ borderRadius: 14, backgroundColor: activeCount > 0 ? c.brandSoft : c.surface }}
          onPress={onOpenFilters}
        >
          <SlidersHorizontal size={20} color={c.brand} />
        </IconBtn>
      </View>
      <CompactActionRail
        accessibilityLabel="Lead actions"
        actions={destinations.map(({ label, path, Icon }) => ({
          key: path,
          label,
          icon: <Icon size={18} color={c.brand} />,
          onPress: () => router.push(path),
        }))}
      />
    </View>
  );
}
