import { useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { File } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import { randomUUID } from 'expo-crypto';
import { useQuery, useInfiniteQuery } from '@tanstack/react-query';
import { FileText, History, Paperclip, Plus } from 'lucide-react-native';
import { formatUiDateTime } from '@brokeriq/shared';
import { api, post, captureAccountContext, assertAccountContext, errorMessage } from '@/lib/api';
import { useApiMutation } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { alert, useT } from '@/lib/i18n';
import { Button, ErrorView, Input, Row, Sheet, Txt } from '@/ui';

type DocumentRecord = {
  id: string;
  documentId: string;
  version: number;
  title: string;
  contentType: string;
  bytes: number;
  createdAt: string;
  createdById: string;
  supersedesId: string | null;
  previewUrl: string;
};
type Upload = { documentKey: string; uploadUrl: string; headers: Record<string, string>; maxBytes: number };
export function DealDocuments({ dealId, canEdit, close }: { dealId: string; canEdit: boolean; close: () => void }) {
  const { c } = useTheme(),
    t = useT();
  const query = useInfiniteQuery({
    queryKey: ['deal-documents', dealId],
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<{ items: DocumentRecord[]; dealUpdatedAt: string; nextCursor: string | null }>(
        `/deals/${dealId}/documents${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ''}`,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
  const [form, setForm] = useState({ title: '', documentKey: '', filename: '', idempotencyKey: randomUUID(), replacesId: '' }),
    [uploading, setUploading] = useState(false),
    [error, setError] = useState(''),
    [preview, setPreview] = useState<DocumentRecord | null>(null);
  const save = useApiMutation(
    () =>
      post(`/deals/${dealId}/documents`, {
        title: form.title.trim(),
        documentKey: form.documentKey,
        replacesId: form.replacesId || undefined,
        idempotencyKey: form.idempotencyKey,
        expectedDealUpdatedAt: query.data?.pages[0]?.dealUpdatedAt,
      }),
    {
      success: 'Document saved',
      invalidate: [['deal-documents', dealId], ['deals']],
      onSuccess: () => setForm({ title: '', documentKey: '', filename: '', idempotencyKey: randomUUID(), replacesId: '' }),
    },
  );
  const busy = uploading || save.isPending;
  async function upload() {
    if (busy) return;
    setUploading(true);
    setError('');
    const owner = captureAccountContext();
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], copyToCacheDirectory: true });
      assertAccountContext(owner);
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0],
        file = new File(asset.uri);
      if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('Choose a PDF or image up to 10 MB.');
      const signed = await post<Upload>(`/deals/${dealId}/documents/upload`, { contentType: asset.mimeType || 'application/octet-stream' });
      assertAccountContext(owner);
      if (file.size > signed.maxBytes) throw new Error('Choose a PDF or image up to 10 MB.');
      const body = await file.bytes();
      assertAccountContext(owner);
      const response = await fetch(signed.uploadUrl, { method: 'PUT', headers: signed.headers, body: body as Uint8Array<ArrayBuffer> });
      if (!response.ok) throw new Error('Document upload failed. Try again.');
      assertAccountContext(owner);
      setForm((current) => ({
        ...current,
        documentKey: signed.documentKey,
        filename: asset.name,
        title: current.title || asset.name,
        idempotencyKey: randomUUID(),
      }));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setUploading(false);
    }
  }
  function requestClose() {
    if (busy) return;
    if (!(form.title || form.documentKey)) return close();
    alert('Discard unsaved document details?', 'Your changes have not been saved.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: close },
    ]);
  }
  return (
    <Sheet open title="Deal documents" onClose={requestClose}>
      <View style={{ gap: 12 }}>
        {query.isError ? (
          <ErrorView error={query.error} />
        ) : !query.data || query.isFetching ? (
          <Txt>Loading documents…</Txt>
        ) : (
          <>
            <Txt v="caption" color="muted">
              Document history
            </Txt>
            {!query.data.pages.flatMap((page) => page.items).length && <Txt color="muted">No deal documents yet.</Txt>}
            {query.data.pages
              .flatMap((page) => page.items)
              .map((item) => (
                <View key={item.id} style={{ gap: 5, borderBottomWidth: 1, borderBottomColor: c.line, paddingVertical: 8 }}>
                  <Txt v="bodyStrong" translate={false}>
                    {item.title}
                  </Txt>
                  <Txt v="caption" color="muted" translate={false}>
                    {t('Version {n}').replace('{n}', String(item.version))} · {formatUiDateTime(item.createdAt)} · {Math.ceil(item.bytes / 1024)} KB
                  </Txt>
                  <Row wrap gap={4}>
                    <Button title="View document" variant="ghost" size="sm" icon={<FileText size={16} color={c.brand} />} onPress={() => setPreview(item)} />
                    {canEdit && (
                      <Button
                        title="Replace document"
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        icon={<History size={16} color={c.brand} />}
                        onPress={() => setForm({ title: item.title, documentKey: '', filename: '', replacesId: item.id, idempotencyKey: randomUUID() })}
                      />
                    )}
                  </Row>
                </View>
              ))}
            {query.hasNextPage && (
              <Button title="More documents" size="sm" variant="ghost" loading={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} />
            )}
            {canEdit && (
              <View style={{ gap: 10, paddingTop: 8 }}>
                <Txt v="title">{form.replacesId ? 'Replace document' : 'Add document'}</Txt>
                <Input
                  label="Document title"
                  editable={!busy}
                  value={form.title}
                  maxLength={160}
                  onChangeText={(title) => {
                    if (!busy) setForm({ ...form, title, idempotencyKey: randomUUID() });
                  }}
                />
                <Txt v="caption" color="muted">
                  Choose a PDF or image up to 10 MB.
                </Txt>
                {!!form.filename && (
                  <Txt v="caption" translate={false} numberOfLines={2}>
                    {form.filename}
                  </Txt>
                )}
                <Row wrap>
                  <Button
                    title="Choose document"
                    variant="ghost"
                    size="sm"
                    loading={uploading}
                    disabled={busy}
                    icon={<Paperclip size={16} color={c.brand} />}
                    onPress={() => void upload()}
                  />
                  <Button
                    title="Save document"
                    size="sm"
                    loading={save.isPending}
                    disabled={busy || !form.documentKey || form.title.trim().length < 2}
                    icon={<Plus size={16} color={c.onPrimary} />}
                    onPress={() => save.mutate(undefined)}
                  />
                  {!!form.replacesId && (
                    <Button
                      title="Cancel replacement"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onPress={() => setForm({ title: '', documentKey: '', filename: '', replacesId: '', idempotencyKey: randomUUID() })}
                    />
                  )}
                </Row>
              </View>
            )}
          </>
        )}
        {!!error && (
          <Txt color="danger" accessibilityRole="alert">
            {error}
          </Txt>
        )}
      </View>
      {preview && <DocumentPreview dealId={dealId} document={preview} close={() => setPreview(null)} />}
    </Sheet>
  );
}
function DocumentPreview({ dealId, document, close }: { dealId: string; document: DocumentRecord; close: () => void }) {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['deal-document-preview', dealId, document.id, page],
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    queryFn: () =>
      api<{ data: string; contentType: string; pages: number; page: number }>(`/deals/${dealId}/documents/${document.id}/preview?render=page&page=${page}`),
  });
  return (
    <Sheet open title="View document" onClose={close}>
      {query.isError ? (
        <ErrorView error={query.error} />
      ) : !query.data || query.isFetching ? (
        <Txt>Loading document…</Txt>
      ) : (
        <View style={{ gap: 8 }}>
          <Txt translate={false}>{document.title}</Txt>
          <Image
            source={{ uri: `data:${query.data.contentType};base64,${query.data.data}` }}
            cachePolicy="none"
            contentFit="contain"
            style={{ height: 380, width: '100%' }}
          />
          {query.data.pages > 1 && (
            <Row justify="space-between">
              <Button title="Previous" size="sm" disabled={page <= 1} onPress={() => setPage(page - 1)} />
              <Txt>
                {page} / {query.data.pages}
              </Txt>
              <Button title="Next" size="sm" disabled={page >= query.data.pages} onPress={() => setPage(page + 1)} />
            </Row>
          )}
        </View>
      )}
    </Sheet>
  );
}
