import type { ReactNode } from 'react';
import { Pressable, ScrollView, Text } from 'react-native';
import { useTheme, fonts } from '@/lib/theme';
import { useT, useTextDir } from '@/lib/i18n';

type RailAction = {
  key: string;
  label: string;
  accessibilityLabel?: string;
  icon: ReactNode;
  onPress: () => void;
  selected?: boolean;
  disabled?: boolean;
  count?: number;
};

/** One unwrapped row: larger/localized copy scrolls instead of squeezing or hiding actions. */
export function CompactActionRail({
  actions,
  accessibilityLabel,
  tabs = false,
  inline = false,
}: {
  actions: RailAction[];
  accessibilityLabel: string;
  tabs?: boolean;
  inline?: boolean;
}) {
  const { c } = useTheme();
  const t = useT();
  const dir = useTextDir();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityLabel={t(accessibilityLabel)}
      style={{ flexGrow: 0 }}
      contentContainerStyle={{ flexGrow: 1, gap: 4 }}
    >
      {actions.map((action) => (
        <Pressable
          key={action.key}
          onPress={action.onPress}
          disabled={action.disabled}
          accessibilityRole={tabs ? 'tab' : 'button'}
          accessibilityLabel={t(action.accessibilityLabel ?? action.label)}
          accessibilityState={{ selected: action.selected, disabled: action.disabled }}
          style={({ pressed }) => ({
            flexGrow: 1,
            minWidth: 56,
            minHeight: inline ? 48 : 52,
            flexDirection: inline ? 'row' : 'column',
            paddingHorizontal: inline ? 6 : 8,
            paddingVertical: 5,
            alignItems: 'center',
            justifyContent: 'center',
            gap: inline ? 4 : 3,
            borderRadius: 12,
            backgroundColor: action.selected ? c.brandSoft : pressed ? c.surface2 : 'transparent',
            opacity: action.disabled ? 0.5 : 1,
          })}
        >
          {action.icon}
          <Text style={[{ fontFamily: fonts.semibold, fontSize: 12, lineHeight: 17, textAlign: 'center', color: action.selected ? c.brand : c.muted }, dir]}>
            {t(action.label)}
          </Text>
          {action.count != null && <Text style={{ fontFamily: fonts.semibold, fontSize: 11, color: action.selected ? c.brand : c.muted }}>{action.count}</Text>}
        </Pressable>
      ))}
    </ScrollView>
  );
}
