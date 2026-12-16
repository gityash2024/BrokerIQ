export type VisitTokenStatus = 'CLAIMED' | 'RECEIVED' | 'REFUNDED' | 'CANCELLED';

export type VisitTokenRecord = {
  id: string;
  listing: { id?: string; slug: string; title: string };
  leadId: string | null;
  payerName: string | null;
  amount: number;
  mode: string;
  ref: string | null;
  status: VisitTokenStatus;
  createdAt: string;
  verifiedAt: string | null;
  hasProof: boolean;
};

export const VISIT_TOKEN_PROOF_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;

export type VisitTokenProofUpload = {
  uploadUrl: string;
  headers: Record<string, string>;
  maxBytes: number;
  proofMediaId: string;
};
