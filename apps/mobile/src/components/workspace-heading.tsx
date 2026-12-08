import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { elevation, useTheme } from '@/lib/theme';
import { IconTile, Txt } from '@/ui';
import { workspaceIcon } from '@/lib/workspace-icon';
export { workspaceIcon } from '@/lib/workspace-icon';

/** Section context is presentation only; form state and actions stay with the caller. */
export function FormHeading({ title }: { title: string }) {
  const { c } = useTheme();
  const Icon = workspaceIcon(title);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, marginTop: 4, marginBottom: 6 }}>
      <IconTile size={38} icon={<Icon size={21} color={c.brand} strokeWidth={2.1} />} />
      <Txt v="h3" style={{ flex: 1 }}>
        {title}
      </Txt>
    </View>
  );
}

/** A calm, readable task summary complements the app bar without replacing navigation. */
export function FormIntro({ title, detail }: { title: string; detail: string }) {
  const { c, isDark } = useTheme();
  const Icon = workspaceIcon(title);
  return (
    <LinearGradient
      colors={[c.surface, isDark ? c.surface2 : '#F3EEFF']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{
        borderRadius: 22,
        borderWidth: 1,
        borderColor: c.line,
        padding: 16,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        ...elevation.card,
        shadowOpacity: isDark ? 0 : 0.06,
      }}
    >
      <IconTile size={48} icon={<Icon size={26} color={c.brand} strokeWidth={2.1} />} />
      <View style={{ flex: 1 }}>
        <Txt v="h3">{title}</Txt>
        <Txt color="muted" style={{ marginTop: 4 }}>
          {detail}
        </Txt>
      </View>
    </LinearGradient>
  );
}
