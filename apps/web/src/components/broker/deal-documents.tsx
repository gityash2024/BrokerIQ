'use client';
import { useState } from 'react';
import { useQuery, useInfiniteQuery } from '@tanstack/react-query';
import { FileText, History, Paperclip, Plus } from 'lucide-react';
import { formatUiDateTime } from '@brokeriq/shared';
import { api, captureAccountContext, assertAccountContext, errorMessage } from '@/lib/api';
import { post, useApiMutation } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { ApiErrorState } from '@/components/ui/api-error';
import { KycMedia } from '@/components/broker/kyc-media';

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
  const { t, lang } = useI18n();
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
  const [form, setForm] = useState({ title: '', documentKey: '', filename: '', idempotencyKey: crypto.randomUUID(), replacesId: '' }),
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
      onSuccess: () => setForm({ title: '', documentKey: '', filename: '', idempotencyKey: crypto.randomUUID(), replacesId: '' }),
    },
  );
  const busy = uploading || save.isPending;
  async function upload(file?: File) {
    if (!file || busy) return;
    setUploading(true);
    setError('');
    const owner = captureAccountContext();
    try {
      if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 10 * 1024 * 1024)
        throw new Error('Choose a PDF or image up to 10 MB.');
      const signed = await post<Upload>(`/deals/${dealId}/documents/upload`, { contentType: file.type });
      assertAccountContext(owner);
      if (file.size > signed.maxBytes) throw new Error('Choose a PDF or image up to 10 MB.');
      const response = await fetch(signed.uploadUrl, { method: 'PUT', headers: signed.headers, body: file });
      if (!response.ok) throw new Error('Document upload failed. Try again.');
      assertAccountContext(owner);
      setForm((current) => ({
        ...current,
        documentKey: signed.documentKey,
        filename: file.name,
        title: current.title || file.name,
        idempotencyKey: crypto.randomUUID(),
      }));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setUploading(false);
    }
  }
  function requestClose() {
    if (!busy && (!(form.title || form.documentKey) || window.confirm(t('Discard unsaved document details?')))) close();
  }
  return (
    <Dialog
      open
      title="Deal documents"
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <div dir={lang === 'ur' ? 'rtl' : 'ltr'} className="space-y-4">
        {query.isError ? (
          <ApiErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : !query.data ? (
          <p role="status">Loading documents…</p>
        ) : (
          <>
            <h3 className="font-semibold">Document history</h3>
            {!query.data.pages.flatMap((page) => page.items).length && <p className="text-sm text-muted">No deal documents yet.</p>}
            <div className="divide-y divide-line">
              {query.data.pages
                .flatMap((page) => page.items)
                .map((item) => (
                  <article key={item.id} className="space-y-1 py-3">
                    <p className="break-words font-semibold" data-no-i18n>
                      {item.title}
                    </p>
                    <p className="text-xs text-muted" data-no-i18n>
                      {t('Version {n}').replace('{n}', String(item.version))} · {formatUiDateTime(item.createdAt)} · {Math.ceil(item.bytes / 1024)} KB
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setPreview(item)}>
                        <FileText className="size-4" />
                        View document
                      </Button>
                      {canEdit && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() =>
                            setForm({ title: item.title, documentKey: '', filename: '', replacesId: item.id, idempotencyKey: crypto.randomUUID() })
                          }
                        >
                          <History className="size-4" />
                          Replace document
                        </Button>
                      )}
                    </div>
                  </article>
                ))}
            </div>
            {query.hasNextPage && (
              <Button size="sm" variant="ghost" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
                More documents
              </Button>
            )}
            {canEdit && (
              <section className="space-y-3 border-t border-line pt-3">
                <h3 className="font-semibold">{form.replacesId ? 'Replace document' : 'Add document'}</h3>
                <Field label="Document title">
                  <Input
                    disabled={busy}
                    value={form.title}
                    maxLength={160}
                    onChange={(e) => setForm({ ...form, title: e.target.value, idempotencyKey: crypto.randomUUID() })}
                  />
                </Field>
                <p className="text-xs text-muted">Choose a PDF or image up to 10 MB.</p>
                {!!form.filename && (
                  <p className="break-all text-xs text-muted" data-no-i18n>
                    {form.filename}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold">
                    <Paperclip className="size-4" />
                    <span>Choose document</span>
                    <input
                      type="file"
                      className="sr-only"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      disabled={busy}
                      onChange={(e) => {
                        void upload(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <Button
                    size="sm"
                    disabled={busy || !form.documentKey || form.title.trim().length < 2}
                    loading={save.isPending}
                    onClick={() => save.mutate(undefined)}
                  >
                    <Plus className="size-4" />
                    Save document
                  </Button>
                  {!!form.replacesId && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setForm({ title: '', documentKey: '', filename: '', replacesId: '', idempotencyKey: crypto.randomUUID() })}
                    >
                      Cancel replacement
                    </Button>
                  )}
                </div>
              </section>
            )}
          </>
        )}
        {!!error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
      <Dialog
        open={!!preview}
        title="View document"
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
      >
        {preview && (
          <>
            <p className="mb-2 break-words font-semibold" data-no-i18n>
              {preview.title}
            </p>
            <KycMedia src={`/deals/${dealId}/documents/${preview.id}/preview`} alt="Deal document" />
          </>
        )}
      </Dialog>
    </Dialog>
  );
}
