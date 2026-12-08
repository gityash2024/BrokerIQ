import { ScrollView, Text } from 'react-native';
import { fonts, useTheme } from '@/lib/theme';
import { PressableScale } from '@/ui';

export const INBOX_QUICK_REPLIES = [
  'Hello! How can I help you?',
  'Are you available for a site visit today?',
  'I am sharing the property photos and pricing details.',
];

export function InboxQuickReplies({ onSelect }: { onSelect: (text: string) => void }) {
  const { c } = useTheme();
  return (
    <ScrollView
      horizontal
      keyboardShouldPersistTaps="always"
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0, flexShrink: 0, minHeight: 52 }}
      contentContainerStyle={{ alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 4 }}
    >
      {INBOX_QUICK_REPLIES.map((reply) => (
        <PressableScale
          key={reply}
          accessibilityLabel={reply}
          onPress={() => onSelect(reply)}
          style={{
            flexShrink: 0,
            minHeight: 44,
            justifyContent: 'center',
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderWidth: 1,
            borderColor: c.line,
            borderRadius: 14,
          }}
        >
          <Text numberOfLines={1} style={{ color: c.fg, fontFamily: fonts.body, fontSize: 12, lineHeight: 18, includeFontPadding: false }}>
            {reply}
          </Text>
        </PressableScale>
      ))}
    </ScrollView>
  );
}
