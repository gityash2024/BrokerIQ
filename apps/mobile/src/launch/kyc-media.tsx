import { LoadingArtwork } from '@/components/request-loader';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ImageStyle } from 'react-native';
import { RefreshCw } from 'lucide-react-native';
import { Image } from 'expo-image';
import { privateMediaPath } from '@brokeriq/shared';
import { api, API_URL } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { Button, Row, Txt } from '@/ui';

type Preview = { data: string; contentType: string; pages: number; page: number; scope: string; src: string };
export function KycMedia({ uri, style, thumbnail = false }: { uri: string; style?: StyleProp<ImageStyle>; thumbnail?: boolean }) {
  const { user } = useAuth();
  const { c } = useTheme();
  const scope = `${user?.id}:${user?.role}:${user?.organization?.id}`;
  const [page, setPage] = useState(1),
    [attempt, setAttempt] = useState(0);
  const [preview, setPreview] = useState<Preview | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    setPage(1);
  }, [uri, scope]);
  useEffect(() => {
    let active = true;
    setError('');
    setPreview(null);
    const path = privateMediaPath(uri, API_URL);
    if (!path || !/^\/media\/(?:kyc\/|f\/kyc\/)/.test(path)) {
      setError('Private document URL invalid है। दोबारा upload करें।');
      return;
    }
    const query = path.includes('?') ? '&' : '?';
    api<Preview>(`${path}${query}render=page&page=${page}`)
      .then((data) => {
        if (active) setPreview({ ...data, src: uri, scope });
      })
      .catch((e) => active && setError(e.message || 'दस्तावेज़ नहीं खुली।'));
    return () => {
      active = false;
    };
  }, [uri, scope, page, attempt]);
  const current = preview?.scope === scope && preview.src === uri && preview.page === page ? preview : null;
  return (
    <View style={[{ flexShrink: 1, width: '100%' }, style]}>
      {error && thumbnail ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry KYC document preview"
          accessibilityHint={error}
          onPress={() => setAttempt(attempt + 1)}
          style={{ flex: 1, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
        >
          <RefreshCw size={20} color={c.danger} />
        </Pressable>
      ) : error ? (
        <View>
          <Txt v="caption">{error}</Txt>
          <Button title="Retry" size="sm" variant="secondary" onPress={() => setAttempt(attempt + 1)} />
        </View>
      ) : !current ? (
        <LoadingArtwork variant="media" style={StyleSheet.absoluteFill} />
      ) : (
        <>
          <Image
            source={{ uri: `data:${current.contentType};base64,${current.data}` }}
            cachePolicy="none"
            contentFit="contain"
            style={{ flex: 1, minHeight: 40, width: '100%' }}
          />
          {current.pages > 1 && (
            <Row gap={6} justify="space-between">
              <Button title="पिछला" size="sm" variant="secondary" disabled={page === 1} onPress={() => setPage(page - 1)} />
              <Txt v="caption">
                {page} / {current.pages}
              </Txt>
              <Button title="अगला" size="sm" variant="secondary" disabled={page === current.pages} onPress={() => setPage(page + 1)} />
            </Row>
          )}
        </>
      )}
    </View>
  );
}
