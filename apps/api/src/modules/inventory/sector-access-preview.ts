import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

const claimSchema = z
  .object({
    organizationId: z.string(),
    actorId: z.string(),
    sector: z.string(),
    scope: z.enum(['SECTOR', 'SURVEY_PENDING']),
    selectionVersion: z.string(),
    requestId: z.string().uuid(),
    durationHours: z.number().int().min(1).max(168),
    issuedAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
  })
  .strict();
type Claim = z.infer<typeof claimSchema>;
export type SectorPreviewContext = Omit<Claim, 'issuedAt' | 'expiresAt'>;
const signature = (body: string, secret: string) =>
  createHmac('sha256', secret)
    .update('inventory-sector-preview/v1.' + body)
    .digest();

export function signSectorPreview(context: SectorPreviewContext, secret: string, now = new Date()) {
  const expiresAt = new Date(now.getTime() + context.durationHours * 3600000).toISOString();
  const body = Buffer.from(JSON.stringify({ ...context, issuedAt: now.toISOString(), expiresAt })).toString('base64url');
  return { previewToken: body + '.' + signature(body, secret).toString('base64url'), serverTime: now.toISOString(), expiresAt };
}

export function verifySectorPreview(token: string, expected: SectorPreviewContext, secret: string, now = new Date()) {
  const [body, encodedSignature, extra] = token.split('.');
  if (!body || !encodedSignature || extra || !/^[\w-]+$/.test(body + encodedSignature)) throw new BadRequestException('Invalid sector preview');
  const received = Buffer.from(encodedSignature, 'base64url');
  const computed = signature(body, secret);
  if (received.length !== computed.length || !timingSafeEqual(received, computed)) throw new BadRequestException('Invalid sector preview');
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    throw new BadRequestException('Invalid sector preview');
  }
  const parsed = claimSchema.safeParse(decoded);
  if (!parsed.success) throw new BadRequestException('Invalid sector preview');
  const claim = parsed.data;
  if (Object.entries(expected).some(([key, value]) => claim[key as keyof Claim] !== value))
    throw new ConflictException('Sector selection changed. Refresh and review access again.');
  const age = now.getTime() - Date.parse(claim.issuedAt);
  if (age < -5000 || age > 5 * 60000 || Date.parse(claim.expiresAt) <= now.getTime())
    throw new ConflictException('Sector preview expired. Refresh and review access again.');
  return new Date(claim.expiresAt);
}
