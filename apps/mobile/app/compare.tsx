import { View, ScrollView, useWindowDimensions } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { useQuery } from '@tanstack/react-query';
import { FURNISHING_LABELS, formatINR, type Furnishing } from '@brokeriq/shared';
import { api, img } from '@/lib/api';
import { useFlag } from '@/lib/config';
import { Button, Card, ErrorView, Header, Loader, Screen, Txt } from '@/ui';

type Home = {
  id: string;
  slug: string;
  title: string;
  purpose: string;
  price: number;
  securityDeposit: number | null;
  maintenance: number | null;
  locality: { name: string };
  bedrooms: number | null;
  bathrooms: number | null;
  furnishing: Furnishing | null;
  floor: number | null;
  parking: number | null;
  amenities: string[];
  coverUrl: string | null;
  superArea: number | null;
  builtUpArea: number | null;
  carpetArea: number | null;
};
const price = (value: number | null) => (value === null ? '—' : formatINR(value));

export default function CompareHomes() {
  const params = useLocalSearchParams<{ ids?: string }>();
  const { width } = useWindowDimensions();
  const ids = [...new Set((params.ids ?? '').split(',').filter(Boolean))].slice(0, 4);
  const on = useFlag('compare_shortlist');
  const list = useQuery({
    queryKey: ['compare-homes', ids.join(',')],
    enabled: on && ids.length >= 2,
    queryFn: () => api<Home[]>(`/public/compare?ids=${encodeURIComponent(ids.join(','))}`, { auth: false }),
  });
  const homes = list.data;
  return (
    <Screen edges={['top', 'bottom']}>
      <Header title="Compare homes" />
      {!on ? (
        <Txt color="muted">Comparison is currently unavailable.</Txt>
      ) : ids.length < 2 ? (
        <Txt>Choose two to four saved homes to compare.</Txt>
      ) : list.isError ? (
        <ErrorView error={list.error} onRetry={() => list.refetch()} />
      ) : !homes ? (
        <Loader />
      ) : homes.length < 2 ? (
        <Txt>Fewer than two of these properties are available to compare.</Txt>
      ) : (
        <>
          {homes.length < ids.length && <Txt color="muted">Some selected properties are unavailable.</Txt>}
          <ScrollView horizontal style={{ marginTop: 10 }} contentContainerStyle={{ gap: 8, paddingBottom: 10 }}>
            {homes.map((home) => {
              const area = home.superArea ?? home.builtUpArea ?? home.carpetArea;
              const details = [
                ['Deposit', price(home.securityDeposit)],
                ['Maintenance', price(home.maintenance)],
                ['Configuration', `${home.bedrooms ?? '—'} BHK · ${home.bathrooms ?? '—'} bath`],
                ['Area', area ? `${area} sq.ft` : '—'],
                ['Furnishing', home.furnishing ? FURNISHING_LABELS[home.furnishing] : '—'],
                ['Floor', home.floor ?? '—'],
                ['Parking', home.parking ?? '—'],
                ['Amenities', home.amenities.slice(0, 5).join(', ') || '—'],
              ];
              return (
                <Card key={home.id} style={{ width: Math.max(154, Math.min(230, (width - 44) / 2)), padding: 10, gap: 7 }}>
                  {home.coverUrl && <Image source={{ uri: img(home.coverUrl) }} style={{ width: '100%', height: 90, borderRadius: 9 }} contentFit="cover" />}
                  <View style={{ minHeight: 60 }}>
                    <Txt v="bodyStrong" numberOfLines={2}>
                      {home.title}
                    </Txt>
                    <Txt v="caption" color="muted">
                      {home.locality.name}
                    </Txt>
                  </View>
                  <Txt v="bodyStrong" color="brand">
                    {price(home.price)}
                    {home.purpose === 'RENT' ? '/month' : ''}
                  </Txt>
                  {details.map(([label, value]) => (
                    <View key={label} style={{ minHeight: 40 }}>
                      <Txt v="caption" color="muted">
                        {label}
                      </Txt>
                      <Txt>{value}</Txt>
                    </View>
                  ))}
                  <Button size="sm" title="View property" onPress={() => router.push(`/property/${home.slug}`)} />
                </Card>
              );
            })}
          </ScrollView>
        </>
      )}
    </Screen>
  );
}
