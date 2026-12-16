import { useRef, useState } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Image } from 'expo-image';
import { VISIT_TOKEN_PROOF_TYPES, type VisitTokenProofUpload } from '@brokeriq/shared';
import { api, assertAccountContext, captureAccountContext, AccountScopeChangedError } from '@/lib/api';
import { showError } from '@/lib/hooks';
import { Button, ErrorView, Loader, Row, Sheet, Txt } from '@/ui';

export function TokenProofAction({
  path,
  hasProof,
  canAttach = false,
  onAttached,
}: {
  path: string;
  hasProof: boolean;
  canAttach?: boolean;
  onAttached?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const busy = useRef(false);
  async function attach() {
    if (busy.current || !canAttach || hasProof) return;
    busy.current = true;
    setUploading(true);
    const owner = captureAccountContext();
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: [...VISIT_TOKEN_PROOF_TYPES], copyToCacheDirectory: true });
      if (result.canceled) return;
      assertAccountContext(owner);
      const asset = result.assets[0];
      const contentType = asset.mimeType;
      if (!contentType || !(VISIT_TOKEN_PROOF_TYPES as readonly string[]).includes(contentType)) throw new Error('Choose a JPG, PNG, WebP or PDF.');
      const file = new File(asset.uri);
      if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('Choose a nonempty file up to 10 MB.');
      const upload = await api<VisitTokenProofUpload>(path + '/upload', { method: 'POST', body: { contentType }, ownerContext: owner });
      const bytes = await file.bytes();
      assertAccountContext(owner);
      if (bytes.byteLength > upload.maxBytes) throw new Error('The proof exceeds the upload limit.');
      const response = await fetch(upload.uploadUrl, { method: 'PUT', headers: upload.headers, body: bytes as Uint8Array<ArrayBuffer> });
      if (!response.ok) throw new Error('Proof upload failed. Try again.');
      assertAccountContext(owner);
      await api(path, { method: 'PATCH', body: { proofMediaId: upload.proofMediaId }, ownerContext: owner });
      assertAccountContext(owner);
      onAttached?.();
    } catch (err) {
      if (!(err instanceof AccountScopeChangedError)) showError(err);
    } finally {
      busy.current = false;
      setUploading(false);
    }
  }

  if (hasProof) {
    return (
      <>
        <Button title="View proof" size="sm" variant="ghost" onPress={() => setOpen(true)} />
        {open && <TokenProofPreview path={path} close={() => setOpen(false)} />}
      </>
    );
  }
  if (!canAttach) return null;
  return <Button title="Attach proof" size="sm" variant="secondary" loading={uploading} onPress={() => void attach()} />;
}

function TokenProofPreview({ path, close }: { path: string; close: () => void }) {
  const [owner] = useState(captureAccountContext);
  const [page, setPage] = useState(1);
  const preview = useQuery({
    queryKey: ['token-proof', owner.scope, owner.epoch, path, page],
    queryFn: () => api<{ data: string; contentType: string; pages: number }>(`${path}?render=page&page=${page}`, { ownerContext: owner }),
    staleTime: 0,
    gcTime: 0,
  });
  return (
    <Sheet open title="Token payment proof" onClose={close}>
      {preview.isError ? (
        <ErrorView error={preview.error} onRetry={() => preview.refetch()} />
      ) : !preview.data ? (
        <Loader />
      ) : (
        <View style={{ gap: 10 }}>
          <Image
            accessibilityLabel="Token payment proof"
            contentFit="contain"
            cachePolicy="none"
            source={{ uri: `data:${preview.data.contentType};base64,${preview.data.data}` }}
            style={{ height: 360, width: '100%' }}
          />
          {preview.data.pages > 1 && (
            <Row wrap justify="space-between">
              <Button title="Previous" size="sm" disabled={page === 1} onPress={() => setPage(page - 1)} />
              <Txt>{`${page} / ${preview.data.pages}`}</Txt>
              <Button title="Next" size="sm" disabled={page === preview.data.pages} onPress={() => setPage(page + 1)} />
            </Row>
          )}
        </View>
      )}
    </Sheet>
  );
}
