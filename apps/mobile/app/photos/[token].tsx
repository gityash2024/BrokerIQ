import { isPropertyGalleryToken } from '@brokeriq/shared';
import { useRef, useState } from 'react';
import { FlatList, View, Linking, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { BrokerScreen } from '@/launch/screen';
import { Button, ErrorView, Loader, Row, Txt } from '@/ui';

export default function PropertyPhotoGallery() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const list = useRef<FlatList<string>>(null);
  const gallery = useQuery({
    queryKey: ['public-photo-gallery', token],
    queryFn: () => api<{ caption: string; photos: string[]; videos?: string[] }>(`/public/photo-galleries/${token}`),
    enabled: isPropertyGalleryToken(token),
    staleTime: 0,
    gcTime: token?.startsWith('h.') ? 0 : 5 * 60 * 1000,
    refetchInterval: token?.startsWith('h.') ? 15000 : false,
  });
  const select = (position: number) => {
    setIndex(position);
    list.current?.scrollToIndex({ index: position, animated: true });
  };
  return (
    <BrokerScreen title="Property photos & videos" back>
      {!isPropertyGalleryToken(token) ? (
        <Txt>Photo gallery not found.</Txt>
      ) : gallery.error ? (
        <ErrorView error={gallery.error} onRetry={() => gallery.refetch()} />
      ) : !gallery.data ? (
        <Loader />
      ) : (
        <FlatList
          data={[gallery.data.caption]}
          keyExtractor={() => 'property-gallery'}
          contentContainerStyle={{ gap: 16, paddingBottom: 30 }}
          ListHeaderComponent={
            <>
              {!!gallery.data.photos.length && (
                <>
                  <FlatList
                    ref={list}
                    horizontal
                    pagingEnabled
                    data={gallery.data.photos}
                    keyExtractor={(url) => url}
                    showsHorizontalScrollIndicator={false}
                    getItemLayout={(_, position) => ({ length: width, offset: width * position, index: position })}
                    onMomentumScrollEnd={(event) => setIndex(Math.round(event.nativeEvent.contentOffset.x / width))}
                    renderItem={({ item, index: position }) => (
                      <Image
                        source={item}
                        cachePolicy={token?.startsWith('h.') ? 'none' : 'disk'}
                        accessibilityLabel={`Property photo ${position + 1}`}
                        contentFit="contain"
                        style={{ width, height: 360 }}
                      />
                    )}
                  />
                  <Row style={{ justifyContent: 'space-between', paddingHorizontal: 18 }}>
                    <Button title="Previous" variant="secondary" disabled={index === 0} onPress={() => select(index - 1)} />
                    <Txt>
                      {index + 1} / {gallery.data.photos.length}
                    </Txt>
                    <Button title="Next" variant="secondary" disabled={index === gallery.data.photos.length - 1} onPress={() => select(index + 1)} />
                  </Row>
                </>
              )}
              {!!gallery.data.videos?.length && (
                <View style={{ padding: 18, gap: 10 }}>
                  <Txt v="h3">Property videos</Txt>
                  {gallery.data.videos.map((url, position) => (
                    <Button
                      key={url}
                      title={`▶ Watch property video ${position + 1}`}
                      variant="secondary"
                      onPress={() => {
                        void Linking.openURL(url);
                      }}
                    />
                  ))}
                </View>
              )}
            </>
          }
          renderItem={({ item }) => (
            <View style={{ paddingHorizontal: 18 }}>
              <Txt>{item}</Txt>
            </View>
          )}
        />
      )}
    </BrokerScreen>
  );
}
