import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { ArrowUpDown, BadgeCheck, Images, UsersRound, Video } from 'lucide-react-native';
import { inventoryHighlights, shareablePropertyPhotoUrls, shareablePropertyVideoUrls, type LedgerItem } from '@brokeriq/shared';
import { useTheme } from '@/lib/theme';
import { useT } from '@/lib/i18n';
import { Txt } from '@/ui';

/** Only facts from the current server projection; a list cover never implies access to a gallery. */
export function InventoryHighlights({ item, style, children }: { item: LedgerItem; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const { c } = useTheme();
  const t = useT();
  const facts = inventoryHighlights(item, t);
  if (!facts.length && !children) return null;
  const videoOnly = !shareablePropertyPhotoUrls(item.photoUrls).length && !!shareablePropertyVideoUrls(item.videoUrls).length;
  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }, style]}>
      {facts.map(({ key, label, description }) => {
        const Icon = key === 'grade' ? BadgeCheck : key === 'media' ? (videoOnly ? Video : Images) : key === 'lift' ? ArrowUpDown : UsersRound;
        return (
          <View
            key={key}
            accessible
            accessibilityLabel={description ?? label}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              maxWidth: '100%',
              borderRadius: 8,
              backgroundColor: c.surface2,
              paddingHorizontal: 7,
              paddingVertical: 4,
            }}
          >
            <Icon size={13} color={c.brand} />
            <Txt translate={false} v="caption" style={{ flexShrink: 1 }}>
              {label}
            </Txt>
          </View>
        );
      })}
      {children}
    </View>
  );
}

/** A video-only record gets an honest play tile, never an invented property photograph. */
export function InventoryMediaThumbnail({ item, width = 76, height = 82 }: { item: LedgerItem; width?: number; height?: number }) {
  const { c } = useTheme();
  const photo = item.agentCoverPhotoUrl || item.photoUrls?.[0];
  if (photo) return <Image source={{ uri: photo }} contentFit="cover" accessibilityLabel="Property photograph" style={{ width, height, borderRadius: 10 }} />;
  if (!shareablePropertyVideoUrls(item.videoUrls).length) return null;
  return (
    <View
      accessible
      accessibilityLabel="Property video"
      style={{ width, height, borderRadius: 10, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center', gap: 5 }}
    >
      <Video size={22} color={c.brand} />
      <Txt v="caption" color="brand">
        Video
      </Txt>
    </View>
  );
}
