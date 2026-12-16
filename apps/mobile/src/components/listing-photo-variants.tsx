import { useState } from 'react';
import { Switch, View } from 'react-native';
import { Image } from 'expo-image';
import { randomUUID } from 'expo-crypto';
import { EncodingType, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as ImagePicker from '@/lib/image-picker';
import { PHOTO_EDIT_MAX_BYTES, PHOTO_EDIT_MAX_FILES, photoEditOptionsSchema, type PhotoBranding, type PhotoEditOptions } from '@brokeriq/shared';
import { api, assertAccountContext, captureAccountContext } from '@/lib/api';
import { showError } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { Button, Card, Chip, Row, Txt } from '@/ui';

type Photo = { uri: string; name: string };
type Variant = { name: string; base64: string; bytes: number };
const CROPS = [
  { value: 'original', label: 'Original' },
  { value: 'square', label: 'Square' },
  { value: 'landscape', label: 'Landscape' },
  { value: 'portrait', label: 'Portrait' },
] as const;
const ROTATIONS = [0, 90, 180, 270] as const;

export function ListingPhotoVariants({ branding }: { branding: PhotoBranding }) {
  const { c } = useTheme();
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [results, setResults] = useState<Variant[]>([]);
  const [options, setOptions] = useState(() => photoEditOptionsSchema.parse({}));
  const [busy, setBusy] = useState(false);
  const adjust = (patch: Partial<PhotoEditOptions>) => {
    setOptions((current) => ({ ...current, ...patch }));
    setResults([]);
  };
  const pick = async () => {
    try {
      const owner = captureAccountContext();
      const selection = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: PHOTO_EDIT_MAX_FILES,
        quality: 1,
      });
      if (selection.canceled) return;
      assertAccountContext(owner);
      const assets = selection.assets.slice(0, PHOTO_EDIT_MAX_FILES);
      const size = assets.reduce((total, asset) => total + (asset.fileSize ?? new File(asset.uri).size), 0);
      if (size > PHOTO_EDIT_MAX_BYTES) throw new Error('Choose up to five photos with a combined size of 12 MB.');
      setPhotos(assets.map((asset, index) => ({ uri: asset.uri, name: (asset.fileName ?? 'property-photo-' + (index + 1) + '.jpg').slice(0, 180) })));
      setResults([]);
    } catch (error) {
      showError(error);
    }
  };
  const preview = async () => {
    if (!photos.length || busy) return;
    setBusy(true);
    const owner = captureAccountContext();
    try {
      const files = await Promise.all(photos.map(async (photo) => ({ name: photo.name, base64: await new File(photo.uri).base64() })));
      const result = await api<{ files: Variant[] }>('/broker/branding/variants', {
        method: 'POST',
        body: { files, branding, options },
        ownerContext: owner,
      });
      assertAccountContext(owner);
      setResults(result.files);
    } catch (error) {
      showError(error);
    } finally {
      setBusy(false);
    }
  };
  const share = async (item: Variant) => {
    let file: File | undefined;
    try {
      const owner = captureAccountContext();
      if (!(await Sharing.isAvailableAsync())) throw new Error('File sharing is unavailable on this device');
      assertAccountContext(owner);
      file = new File(Paths.cache, 'brokeriq-edit-' + randomUUID() + '.jpg');
      file.create();
      file.write(item.base64, { encoding: EncodingType.Base64 });
      await Sharing.shareAsync(file.uri, { mimeType: 'image/jpeg', dialogTitle: item.name });
    } catch (error) {
      showError(error);
    } finally {
      if (file?.exists) file.delete();
    }
  };
  return (
    <Card style={{ gap: 10, padding: 14 }}>
      <Txt v="title">Edit photo copies</Txt>
      <Txt v="caption" color="muted">
        Select up to five photos. Each copy uses the same adjustments.
      </Txt>
      <Button variant="secondary" title={photos.length ? 'Change photo selection' : 'Select photos'} disabled={busy} onPress={pick} />
      {!!photos.length && (
        <Row wrap gap={6}>
          {photos.map((photo, index) => (
            <Image
              key={photo.uri + index}
              source={photo.uri}
              accessibilityLabel={photo.name}
              style={{ width: 64, height: 60, borderRadius: 8 }}
              contentFit="cover"
            />
          ))}
        </Row>
      )}
      <Txt v="bodyStrong">Crop ratio</Txt>
      <Row wrap>
        {CROPS.map((crop) => (
          <Chip key={crop.value} label={crop.label} active={options.crop === crop.value} onPress={() => !busy && adjust({ crop: crop.value })} />
        ))}
      </Row>
      <Button
        variant="secondary"
        size="sm"
        disabled={busy}
        title={'Rotate ' + options.rotation + '°'}
        onPress={() => adjust({ rotation: ROTATIONS[(ROTATIONS.indexOf(options.rotation) + 1) % 4] })}
      />
      <Txt v="bodyStrong">Brightness</Txt>
      <Row wrap>
        {[0.8, 0.9, 1, 1.1, 1.2].map((level) => (
          <Chip
            key={level}
            label={Math.round(level * 100) + '%'}
            active={options.brightness === level}
            onPress={() => !busy && adjust({ brightness: level })}
          />
        ))}
      </Row>
      <Txt v="bodyStrong">Image quality</Txt>
      <Row wrap>
        {[60, 75, 88, 95].map((quality) => (
          <Chip key={quality} label={quality + '%'} active={options.quality === quality} onPress={() => !busy && adjust({ quality })} />
        ))}
      </Row>
      <Row gap={8} wrap>
        <Txt v="small" style={{ flex: 1 }}>
          Include public firm phone
        </Txt>
        <Switch
          accessibilityLabel="Include public firm phone"
          value={options.includeContact}
          disabled={busy}
          trackColor={{ true: c.brand }}
          onValueChange={(includeContact) => adjust({ includeContact })}
        />
      </Row>
      <Button title="Preview edited copies" disabled={!photos.length} loading={busy} onPress={preview} />
      {results.map((file, index) => (
        <View key={file.name + index} style={{ gap: 6, backgroundColor: c.surface2, padding: 8, borderRadius: 10 }}>
          <Image
            source={'data:image/jpeg;base64,' + file.base64}
            accessibilityLabel={file.name}
            style={{ aspectRatio: 4 / 3, width: '100%' }}
            contentFit="contain"
          />
          <Row wrap gap={8}>
            <Txt v="caption" color="muted" style={{ flex: 1 }}>
              {Math.ceil(file.bytes / 1024)} KB
            </Txt>
            <Button size="sm" variant="secondary" title="Save or share copy" onPress={() => share(file)} />
          </Row>
        </View>
      ))}
    </Card>
  );
}
