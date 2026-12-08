import { View } from 'react-native';
import Animated, { FadeInDown, ReduceMotion } from 'react-native-reanimated';
import { Txt } from '@/ui';
import { useTheme } from '@/lib/theme';

export function WorkspaceHero({ label, title, description, children }: { label: string; title: string; description?: string; children?: React.ReactNode }) {
  const { c } = useTheme();
  return (
    <Animated.View
      entering={FadeInDown.duration(180).reduceMotion(ReduceMotion.System)}
      style={{ paddingVertical: 12, gap: 8, borderBottomWidth: 1, borderBottomColor: c.line }}
    >
      <View style={{ gap: 4 }}>
        <Txt v="h2" style={{ fontSize: 22, lineHeight: 29 }}>
          {title}
        </Txt>
        {!!description && (
          <Txt v="small" color="muted">
            {description}
          </Txt>
        )}
      </View>
      {children}
    </Animated.View>
  );
}

export function WorkspaceTag({ label, tone = 'brand' }: { label: string; tone?: 'brand' | 'muted' | 'success' | 'warning' }) {
  const { c } = useTheme();
  const color = c[tone];
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        backgroundColor: tone === 'muted' ? c.surface2 : `${color}16`,
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 6,
      }}
    >
      <Txt v="caption" color={color} style={{ fontSize: 11 }}>
        {label}
      </Txt>
    </View>
  );
}
