'use client';

import { useRef, useState } from 'react';
import { Paperclip } from 'lucide-react';
import { VISIT_TOKEN_PROOF_TYPES, type VisitTokenProofUpload } from '@brokeriq/shared';
import { api, assertAccountContext, captureAccountContext, errorMessage, AccountScopeChangedError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { KycPreviewButton } from '@/components/broker/kyc-media';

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
  const picker = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  async function attach(file?: File) {
    if (!file || busy.current || !canAttach || hasProof) return;
    busy.current = true;
    setUploading(true);
    setError('');
    const owner = captureAccountContext();
    try {
      if (!(VISIT_TOKEN_PROOF_TYPES as readonly string[]).includes(file.type)) throw new Error('Choose a JPG, PNG, WebP or PDF.');
      if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('Choose a nonempty file up to 10 MB.');
      const upload = await api<VisitTokenProofUpload>(path + '/upload', {
        method: 'POST',
        body: { contentType: file.type },
        ownerContext: owner,
      });
      assertAccountContext(owner);
      if (file.size > upload.maxBytes) throw new Error('The proof exceeds the upload limit.');
      const response = await fetch(upload.uploadUrl, { method: 'PUT', headers: upload.headers, body: file });
      if (!response.ok) throw new Error('Proof upload failed. Try again.');
      assertAccountContext(owner);
      await api(path, { method: 'PATCH', body: { proofMediaId: upload.proofMediaId }, ownerContext: owner });
      assertAccountContext(owner);
      onAttached?.();
    } catch (err) {
      if (!(err instanceof AccountScopeChangedError)) setError(errorMessage(err));
    } finally {
      busy.current = false;
      setUploading(false);
    }
  }

  if (hasProof) {
    return (
      <KycPreviewButton src={path} title="Token payment proof" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand-600">
        <Paperclip className="size-4" /> View proof
      </KycPreviewButton>
    );
  }
  if (!canAttach) return null;
  return (
    <div>
      <input
        ref={picker}
        type="file"
        className="hidden"
        accept={VISIT_TOKEN_PROOF_TYPES.join(',')}
        onChange={(event) => {
          void attach(event.currentTarget.files?.[0]);
          event.currentTarget.value = '';
        }}
      />
      <Button size="sm" variant="secondary" disabled={uploading} onClick={() => picker.current?.click()}>
        <Paperclip className="size-4" /> {uploading ? 'Attaching…' : 'Attach proof'}
      </Button>
      {error && (
        <p role="alert" className="mt-1 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
