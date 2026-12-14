import { Body, Controller, Get, Header, Param, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, Feature, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { CoBrokingCompletionService } from './cobroking-completion.service';
const id = z.string().min(1).max(64),
  note = z.string().trim().min(10).max(1500),
  document = z.object({ documentId: id, note, confirmed: z.boolean() }).strict();
@Roles('BROKER_ADMIN', 'BROKER_AGENT')
@Feature('cobroking')
@Controller('cobroking/visits')
export class CoBrokingCompletionController {
  constructor(private readonly svc: CoBrokingCompletionService) {}
  @Get(':id/contacts') @Header('Cache-Control', 'private, no-store') contacts(@CurrentUser() u: RequestUser, @Param('id') id: string) {
    return this.svc.contacts(u, id);
  }
  @Get(':id/documents') documents(@CurrentUser() u: RequestUser, @Param('id') id: string) {
    return this.svc.documents(u, id);
  }
  @Post(':id/documents') upload(
    @CurrentUser() u: RequestUser,
    @Param('id') id: string,
    @Body(
      new ZodPipe(
        z
          .object({
            label: z.string().trim().min(1).max(100),
            kind: z.enum(['LIVE_CAPTURE', 'OWNER_CONFIRMATION', 'DISPUTE', 'PAYMENT_PROOF', 'SUPPORTING']),
            dataUrl: z.string().max(7_100_000),
          })
          .strict(),
      ),
    )
    b: { label: string; kind: string; dataUrl: string },
  ) {
    return this.svc.document(u, id, b.label, b.kind, b.dataUrl);
  }
  @Get(':id/documents/:documentId') @Header('Cache-Control', 'private, no-store') @Header('X-Content-Type-Options', 'nosniff') async download(
    @CurrentUser() u: RequestUser,
    @Param('id') id: string,
    @Param('documentId') d: string,
    @Res() res: Response,
  ) {
    const file = await this.svc.readDocument(u, id, d);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', 'attachment; filename="visit-evidence"');
    res.send(file.body);
  }
  @Post(':id/proof/challenge') challenge(@CurrentUser() u: RequestUser, @Param('id') id: string, @Req() req: { sessionId: string }) {
    return this.svc.challenge(u, id, req.sessionId);
  }
  @Post(':id/proof/capture') capture(
    @CurrentUser() u: RequestUser,
    @Param('id') id: string,
    @Req() req: { sessionId: string },
    @Body(
      new ZodPipe(
        z
          .object({
            proofId: id,
            nonce: z.string().regex(/^[a-f0-9]{48}$/),
            documentIds: z.array(id).length(3),
            latitude: z.number().min(-90).max(90),
            longitude: z.number().min(-180).max(180),
            accuracyMeters: z.number().min(0).max(10000),
          })
          .strict(),
      ),
    )
    b: { proofId: string; nonce: string; documentIds: string[]; latitude: number; longitude: number; accuracyMeters: number },
  ) {
    return this.svc.capture(u, id, req.sessionId, b);
  }
  @Throttle({ default: { limit: 3, ttl: 60000 } }) @Post(':id/proof/otp') otp(
    @CurrentUser() u: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ proofId: id }).strict())) b: { proofId: string },
  ) {
    return this.svc.sendOtp(u, id, b.proofId);
  }
  @Throttle({ default: { limit: 10, ttl: 60000 } }) @Post(':id/proof/verify-otp') verify(
    @CurrentUser() u: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ proofId: id, otp: z.string().regex(/^\d{6}$/) }).strict())) b: { proofId: string; otp: string },
  ) {
    return this.svc.verifyOtp(u, id, b.proofId, b.otp);
  }
  @Get(':id/proof') proof(@CurrentUser() u: RequestUser, @Param('id') id: string) {
    return this.svc.evidenceList(u, id);
  }
  @Post(':id/proof/review') review(
    @CurrentUser() u: RequestUser,
    @Param('id') id: string,
    @Body(
      new ZodPipe(
        z
          .object({ proofId: id.optional(), liveCameraAndLivenessReviewed: z.boolean(), exceptionReason: note.optional(), exceptionDocumentId: id.optional() })
          .strict(),
      ),
    )
    b: { proofId?: string; liveCameraAndLivenessReviewed: boolean; exceptionReason?: string; exceptionDocumentId?: string },
  ) {
    return this.svc.reviewProof(u, id, b);
  }
  @Post(':id/outcome') outcome(
    @CurrentUser() u: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ kind: z.enum(['INTERESTED', 'NOT_INTERESTED', 'NO_SHOW', 'FOLLOW_UP', 'DEAL_AGREED']), note }).strict()))
    b: { kind: string; note: string },
  ) {
    return this.svc.outcome(u, id, b.kind, b.note);
  }
  @Post(':id/owner-confirmation') owner(@CurrentUser() u: RequestUser, @Param('id') id: string, @Body(new ZodPipe(document)) b: z.infer<typeof document>) {
    return this.svc.ownerConfirm(u, id, b);
  }
  @Post(':id/dispute') dispute(
    @CurrentUser() u: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ reason: note, documentId: id }).strict())) b: { reason: string; documentId: string },
  ) {
    return this.svc.dispute(u, id, b.reason, b.documentId);
  }
  @Post(':id/resolve-dispute') resolve(
    @CurrentUser() u: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ reason: note, documentId: id }).strict())) b: { reason: string; documentId: string },
  ) {
    return this.svc.resolve(u, id, b.reason, b.documentId);
  }
  @Get(':id/payout') ledger(@CurrentUser() u: RequestUser, @Param('id') id: string) {
    return this.svc.ledger(u, id);
  }
  @Post(':id/payout') paid(
    @CurrentUser() u: RequestUser,
    @Param('id') id: string,
    @Body(
      new ZodPipe(z.object({ documentId: id, reference: z.string().trim().min(4).max(100), amountPaise: z.number().int().min(0).max(2_000_000_000) }).strict()),
    )
    b: { documentId: string; reference: string; amountPaise: number },
  ) {
    return this.svc.paid(u, id, b);
  }
}
