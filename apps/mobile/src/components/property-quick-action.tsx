import type { ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/lib/theme';
import { useT } from '@/lib/i18n';
import { Txt } from '@/ui';

/** Compact property actions keep full names for assistive technology and the original handlers. */
export function PropertyQuickAction({
  label,
  accessibilityLabel,
  icon,
  badge,
  onPress,
  style,
}: {
  label: string;
  accessibilityLabel?: string;
  icon: ReactNode;
  badge?: number;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  const t = useT();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(accessibilityLabel ?? label)}
      onPress={onPress}
      style={({ pressed }) => [
        {
          flexBasis: '30%',
          flexGrow: 1,
          minWidth: 92,
          maxWidth: 180,
          minHeight: 56,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: c.line,
          backgroundColor: pressed ? c.surface2 : c.surface,
          paddingHorizontal: 8,
          paddingVertical: 8,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 4,
        },
        style,
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {icon}
        {badge != null && (
          <Txt v="caption" color="brand">
            {badge}
          </Txt>
        )}
      </View>
      <Txt v="caption" style={{ textAlign: 'center', fontWeight: '600', flexShrink: 1 }}>
        {label}
      </Txt>
    </Pressable>
  );
}
