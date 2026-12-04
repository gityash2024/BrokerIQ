import { DeviceEventEmitter } from 'react-native';
import { usePathname } from 'expo-router';
import { Button, IconBtn } from '@/ui';
import { Sparkles } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/lib/auth';
import { useConfig } from '@/lib/config';
import { nativeAssistantEnabled, nativeAssistantUsesMenu, OPEN_NATIVE_ASSISTANT } from '@/lib/assistant-launcher';

export function AssistantMenuAction({ onOpen, compact = false }: { onOpen: () => void; compact?: boolean }) {
  const path = usePathname();
  const { c } = useTheme();
  const { user } = useAuth();
  const config = useConfig();
  if (!nativeAssistantUsesMenu(path) || !nativeAssistantEnabled(user, config, path)) return null;
  if (compact)
    return (
      <IconBtn
        accessibilityLabel="AI assistant"
        onPress={() => {
          onOpen();
          DeviceEventEmitter.emit(OPEN_NATIVE_ASSISTANT);
        }}
      >
        <Sparkles size={20} color={c.brand} />
      </IconBtn>
    );
  return (
    <Button
      title="AI assistant"
      variant="secondary"
      onPress={() => {
        onOpen();
        DeviceEventEmitter.emit(OPEN_NATIVE_ASSISTANT);
      }}
    />
  );
}
