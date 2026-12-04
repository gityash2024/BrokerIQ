import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/ui';

import { workspaceIcon } from '@/lib/workspace-icon';
export { workspaceIcon } from '@/lib/workspace-icon';

/** Small, themed section marker; never carries form state or navigation. */
export function FormHeading({ title }: { title: string }) {
  const { c } = useTheme();
  const Icon = workspaceIcon(title);
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: c.surface2,
        borderRadius: 8,
        paddingHorizontal: 8,
        paddingVertical: 7,
        marginBottom: 4,
      }}
    >
      <Icon size={19} color={c.brand} accessible={false} />
      <Txt v="h3" style={{ flex: 1 }}>
        {title}
      </Txt>
    </View>
  );
}

/** A compact task introduction lives inside the scroller, below the native app bar. */
export function FormIntro({ title, detail }: { title: string; detail: string }) {
  const { isDark } = useTheme();
  const Icon = workspaceIcon(title);
  return (
    <LinearGradient
      colors={isDark ? ['#4430A2', '#29204D'] : ['#6543D8', '#39228D']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ borderRadius: 12, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10, overflow: 'hidden' }}
    >
      <View
        pointerEvents="none"
        accessible={false}
        style={{
          position: 'absolute',
          width: 120,
          height: 120,
          borderRadius: 60,
          right: -25,
          top: -64,
          borderWidth: 18,
          borderColor: 'rgba(255,255,255,0.07)',
        }}
      />
      <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }}>
        <Icon size={22} color="#fff" accessible={false} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt v="title" color="white">
          {title}
        </Txt>
        <Txt v="caption" color="#F0EAFF" style={{ fontSize: 11, lineHeight: 16, marginTop: 2 }}>
          {detail}
        </Txt>
      </View>
    </LinearGradient>
  );
}
