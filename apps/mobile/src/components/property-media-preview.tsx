import { Alert, Image, Linking, Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

export type PropertyMediaPreviewItem = { url: string; label: string; video?: boolean };
const escapeAttribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function PropertyMediaPreview({ media, onClose }: { media: PropertyMediaPreviewItem | null; onClose: () => void }) {
  if (!media) return null;
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} presentationStyle="fullScreen">
      <SafeAreaView style={{ flex: 1, backgroundColor: '#090D18' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, gap: 12 }}>
          <Text style={{ color: '#fff', flex: 1, fontSize: 16 }}>{media.label}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close media preview" onPress={onClose} style={{ padding: 12 }}>
            <Text style={{ color: '#fff', fontSize: 18 }}>✕</Text>
          </Pressable>
        </View>
        {media.video ? (
          <WebView
            key={media.url}
            style={{ flex: 1, backgroundColor: '#090D18' }}
            source={{
              html: `<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#090d18;display:flex;align-items:center;height:100vh"><video controls playsinline preload="metadata" style="width:100%;max-height:100vh" src="${escapeAttribute(media.url)}"></video></body></html>`,
            }}
            originWhitelist={['about:blank']}
            onShouldStartLoadWithRequest={(request) => request.url === 'about:blank'}
            javaScriptEnabled={false}
            domStorageEnabled={false}
            allowFileAccess={false}
            thirdPartyCookiesEnabled={false}
            allowsFullscreenVideo
            mediaPlaybackRequiresUserAction
            mixedContentMode="never"
          />
        ) : (
          <Image source={{ uri: media.url }} accessibilityLabel={media.label} resizeMode="contain" style={{ flex: 1, width: '100%' }} />
        )}
        {/^https?:\/\//i.test(media.url) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open original media"
            onPress={() => void Linking.openURL(media.url).catch(() => Alert.alert('Preview', 'Unable to open the original media.'))}
            style={{ padding: 18, alignItems: 'center' }}
          >
            <Text style={{ color: '#fff' }}>Open original</Text>
          </Pressable>
        )}
      </SafeAreaView>
    </Modal>
  );
}
