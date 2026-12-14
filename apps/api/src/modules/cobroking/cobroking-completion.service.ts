import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import sharp from 'sharp';
import { Prisma, type CoBrokeVisit } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { LocalStorageService } from '../../core/media/local-storage.service';
import { IntegrationNotConfiguredException } from '../../common/exceptions';
import { env } from '../../config/env';
import type { RequestUser } from '../../common/decorators';
import { WhatsAppService } from '../whatsapp/whatsapp.service';
import { sendOtpOnWhatsApp, maskContact } from '../rentals/otp';
import { CoBrokingActorService } from './cobroking-actor.service';
import { CoBrokingVisitsService } from './cobroking-visits.service';
const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
const hashOtp = (id: string, otp: string) =>
  createHmac('sha256', env().ENCRYPTION_MASTER_KEY)
    .update('cobroke-visit-otp:' + id + ':' + otp)
    .digest('hex');
const equal = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
@Injectable()
export class CoBrokingCompletionService {
  constructor(
    private readonly db: PrismaService,
    private readonly actors: CoBrokingActorService,
    private readonly visits: CoBrokingVisitsService,
    private readonly storage: LocalStorageService,
    private readonly wa: WhatsAppService,
  ) {}
  private admin(u: RequestUser) {
    if (u.role !== 'BROKER_ADMIN' || u.delegatedActor) throw new ForbiddenException('Current firm Broker Admin is required');
  }
  private accepted(u: RequestUser, r: CoBrokeVisit) {
    return r.acceptedUserId === u.id && r.acceptedOrgId === u.orgId;
  }
  private partyAdmin(u: RequestUser, r: CoBrokeVisit) {
    this.admin(u);
    if (![r.requesterOrgId, r.propertyOrgId].includes(u.orgId!)) throw new ForbiddenException();
  }
  private async lock(tx: Prisma.TransactionClient, u: RequestUser, id: string, live = true) {
    const f = await this.visits.scope(tx, u, id, false, live);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-network:${f.networkId}`},0))`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-visit:${id}`},0))`;
    return this.visits.scope(tx, u, id, false, live);
  }
  async contacts(user: RequestUser, id: string) {
    const u = await this.actors.current(user.id, user.orgId ?? undefined);
    return this.db.$transaction(async (tx) => {
      const r = await this.lock(tx, u, id);
      if (!this.accepted(u, r) || !['ACCEPTED', 'PROOF_PENDING', 'PROVED'].includes(r.state))
        throw new ForbiddenException('Only the currently accepted partner may open visit directions');
      const listing = await tx.listing.findUniqueOrThrow({
          where: { id: r.listingId },
          select: { address: true, latitude: true, longitude: true, locality: { select: { name: true } } },
        }),
        lead = r.clientContactApproved ? await tx.lead.findUnique({ where: { id: r.leadId }, select: { name: true, phone: true } }) : null;
      await this.visits.audit(tx, u, 'contacts.view', r, { clientContact: r.clientContactApproved, propertyDirections: r.propertyContactApproved });
      return { client: lead, property: r.propertyContactApproved ? listing : { locality: listing.locality }, ownerContact: null };
    });
  }
  async documents(user: RequestUser, id: string) {
    const u = await this.actors.current(user.id, user.orgId ?? undefined);
    return this.db.$transaction(async (tx) => {
      const r = await this.lock(tx, u, id, false);
      this.partyAdmin(u, r);
      await this.visits.audit(tx, u, 'documents.view', r);
      return tx.coBrokeVisitDocument.findMany({
        where: { visitId: id },
        orderBy: { createdAt: 'desc' },
        select: { id: true, kind: true, label: true, contentType: true, sha256: true, createdAt: true, organizationId: true },
      });
    });
  }
  async document(user: RequestUser, id: string, label: string, kind: string, dataUrl: string) {
    const u = await this.actors.current(user.id, user.orgId ?? undefined, 'edit');
    const row = await this.db.$transaction((tx) => this.visits.scope(tx, u, id, false, false));
    if (!this.accepted(u, row)) this.partyAdmin(u, row);
    const m = /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!m) throw new BadRequestException('Choose an image or PDF');
    const bytes = Buffer.from(m[2], 'base64');
    if (bytes.length < 10 || bytes.length > 5 * 1024 * 1024) throw new BadRequestException('File must be under5MB');
    if (m[1].startsWith('image/')) {
      const meta = await sharp(bytes, { limitInputPixels: 30_000_000 }).metadata();
      if (!meta.width || !meta.height) throw new BadRequestException('Invalid image');
    } else if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new BadRequestException('Invalid PDF');
    if (!this.storage.enabled) throw new IntegrationNotConfiguredException('private_storage');
    const key = await this.storage.putKyc(bytes, m[1], u.id);
    return this.db.$transaction(async (tx) => {
      const r = await this.lock(tx, u, id, false);
      if (!this.accepted(u, r)) this.partyAdmin(u, r);
      const doc = await tx.coBrokeVisitDocument.create({
        data: { visitId: id, organizationId: u.orgId!, uploadedById: u.id, kind, label, storageKey: key, contentType: m[1], sha256: sha(bytes) },
      });
      await this.visits.audit(tx, u, 'document.add', r, { documentId: doc.id, kind, sha256: doc.sha256 });
      return { id: doc.id, label: doc.label, kind: doc.kind };
    });
  }
  async readDocument(user: RequestUser, id: string, docId: string) {
    const u = await this.actors.current(user.id, user.orgId ?? undefined);
    const d = await this.db.$transaction(async (tx) => {
      const r = await this.lock(tx, u, id, false),
        doc = await tx.coBrokeVisitDocument.findFirst({ where: { id: docId, visitId: id } });
      if (!doc) throw new NotFoundException();
      if (!this.accepted(u, r) || doc.uploadedById !== u.id) this.partyAdmin(u, r);
      await this.visits.audit(tx, u, 'document.download', r, { documentId: docId });
      return doc;
    });
    return this.storage.read(d.storageKey, undefined, 6 * 1024 * 1024);
  }
  private async evidence(tx: Prisma.TransactionClient, id: string, docId: string) {
    const d = await tx.coBrokeVisitDocument.findFirst({ where: { id: docId, visitId: id } });
    if (!d) throw new BadRequestException('Upload supporting private evidence for this visit');
    return d;
  }
  async challenge(user: RequestUser, id: string, sessionId: string) {
    const u = await this.actors.current(user.id, user.orgId ?? undefined);
    if (!sessionId) throw new ForbiddenException('A current device session is required');
    return this.db.$transaction(async (tx) => {
      const r = await this.lock(tx, u, id);
      if (!this.accepted(u, r) || !['ACCEPTED', 'PROOF_PENDING'].includes(r.state))
        throw new ForbiddenException('Only the current accepted partner can record visit proof');
      if (Math.abs(Date.now() - r.scheduledAt.getTime()) > 12 * 3600000)
        throw new BadRequestException('Visit proof must be captured around the scheduled visit');
      await tx.coBrokeVisitProof.updateMany({ where: { visitId: id, userId: u.id, consumedAt: null }, data: { consumedAt: new Date() } });
      const nonce = randomBytes(24).toString('hex'),
        p = await tx.coBrokeVisitProof.create({
          data: {
            visitId: id,
            visitRevision: r.revision,
            userId: u.id,
            sessionId,
            challengeHash: sha(nonce),
            expiresAt: new Date(Date.now() + 10 * 60000),
            // The native guided capture uses this same ordered sequence; the nonce and session bind each fresh attempt.
            livenessReference: 'STRAIGHT_BLINK_LEFT_RIGHT',
          },
        });
      await this.visits.audit(tx, u, 'proof.challenge', r, { proofId: p.id });
      return { id: p.id, nonce, expiresAt: p.expiresAt, poses: p.livenessReference, reviewRequired: true };
    });
  }
  async capture(
    user: RequestUser,
    id: string,
    sessionId: string,
    input: { proofId: string; nonce: string; documentIds: string[]; latitude: number; longitude: number; accuracyMeters: number },
  ) {
    const u = await this.actors.current(user.id, user.orgId ?? undefined);
    return this.db.$transaction(async (tx) => {
      const r = await this.lock(tx, u, id),
        p = await tx.coBrokeVisitProof.findFirst({
          where: { id: input.proofId, visitId: id, userId: u.id, sessionId, visitRevision: r.revision, consumedAt: null, expiresAt: { gt: new Date() } },
        });
      if (!p || !this.accepted(u, r) || !['ACCEPTED', 'PROOF_PENDING'].includes(r.state) || !equal(p.challengeHash, sha(input.nonce)))
        throw new ConflictException('Proof challenge expired or changed');
      if (input.accuracyMeters > 100) throw new BadRequestException('GPS accuracy is too low; retry or request a documented exception');
      const docs = await tx.coBrokeVisitDocument.findMany({
        where: { id: { in: input.documentIds }, visitId: id, uploadedById: u.id, kind: 'LIVE_CAPTURE', createdAt: { gte: p.createdAt } },
      });
      if (docs.length !== 3 || new Set(docs.map((d) => d.sha256)).size !== 3 || docs.some((d) => !d.contentType.startsWith('image/')))
        throw new BadRequestException('Three fresh distinct live-camera captures are required');
      const listing = await tx.listing.findUniqueOrThrow({ where: { id: r.listingId }, select: { latitude: true, longitude: true } });
      if (listing.latitude !== null && listing.longitude !== null) {
        const lat = (input.latitude - listing.latitude) * 111000,
          lon = (input.longitude - listing.longitude) * 111000 * Math.cos((listing.latitude * Math.PI) / 180);
        if (Math.hypot(lat, lon) > 500 + input.accuracyMeters)
          throw new BadRequestException('You are away from the property. Retry GPS or request an Admin exception');
      } else throw new BadRequestException('Property location is missing. Admin must document an exception');
      await tx.coBrokeVisitProof.update({
        where: { id: p.id },
        data: {
          consumedAt: new Date(),
          latitude: input.latitude,
          longitude: input.longitude,
          accuracyMeters: input.accuracyMeters,
          mediaId: JSON.stringify(input.documentIds),
        },
      });
      await tx.coBrokeVisit.update({ where: { id }, data: { state: 'PROOF_PENDING' } });
      await this.visits.audit(tx, u, 'proof.capture', r, { proofId: p.id, liveReviewPending: true });
      return { proofId: p.id, state: 'PROOF_PENDING', livenessReviewRequired: true };
    });
  }
  async sendOtp(user: RequestUser, id: string, proofId: string) {
    const u = await this.actors.current(user.id, user.orgId ?? undefined);
    const otp = String(randomInt(100000, 1000000));
    const result = await this.db.$transaction(async (tx) => {
      const r = await this.lock(tx, u, id),
        p = await tx.coBrokeVisitProof.findFirst({
          where: { id: proofId, visitId: id, visitRevision: r.revision, userId: u.id, consumedAt: { not: null }, verifiedAt: null },
        });
      if (!p || !this.accepted(u, r) || !r.clientContactApproved || r.state !== 'PROOF_PENDING')
        throw new ForbiddenException('Current accepted visit and approved client contact are required');
      if (p.clientOtpExpiresAt && p.clientOtpExpiresAt.getTime() > Date.now() + 9 * 60000) throw new BadRequestException('Wait before requesting another OTP');
      const lead = await tx.lead.findFirstOrThrow({
        where: { id: r.leadId, organizationId: r.requesterOrgId, deletedAt: null },
        select: { name: true, phone: true },
      });
      await tx.coBrokeVisitProof.update({
        where: { id: p.id },
        data: { clientOtpHash: hashOtp(p.id, otp), clientOtpExpiresAt: new Date(Date.now() + 10 * 60000), clientOtpAttempts: 0 },
      });
      await this.visits.audit(tx, u, 'proof.otp.request', r, { proofId: p.id });
      return { lead, orgId: r.requesterOrgId };
    });
    await sendOtpOnWhatsApp(
      this.wa,
      result.orgId,
      { name: result.lead.name ?? 'Client', phone: result.lead.phone },
      { text: 'BrokerIQ visit confirmation code: ' + otp + '. Share it only after your property visit.', otp, code: 'VISIT' },
    );
    return { sent: true, to: maskContact(result.lead.phone) };
  }
  async verifyOtp(user: RequestUser, id: string, proofId: string, otp: string) {
    const u = await this.actors.current(user.id, user.orgId ?? undefined);
    const result = await this.db.$transaction(async (tx) => {
      const r = await this.lock(tx, u, id),
        p = await tx.coBrokeVisitProof.findFirst({ where: { id: proofId, visitId: id, visitRevision: r.revision, userId: u.id } });
      if (!p || !this.accepted(u, r) || !p.clientOtpHash || !p.clientOtpExpiresAt || p.clientOtpExpiresAt <= new Date() || p.clientOtpAttempts >= 5)
        throw new BadRequestException('OTP is unavailable or expired');
      if (p.otpVerifiedAt) return true;
      const valid = equal(p.clientOtpHash, hashOtp(p.id, otp));
      await tx.coBrokeVisitProof.update({
        where: { id: p.id },
        data: { clientOtpAttempts: { increment: 1 }, ...(valid ? { otpVerifiedAt: new Date(), clientOtpHash: null } : {}) },
      });
      await this.visits.audit(tx, u, valid ? 'proof.otp.verified' : 'proof.otp.rejected', r, { proofId: p.id });
      return valid;
    });
    if (!result) throw new BadRequestException('Incorrect OTP');
    return { verified: true };
  }
  async reviewProof(
    user: RequestUser,
    id: string,
    input: { proofId?: string; liveCameraAndLivenessReviewed: boolean; exceptionReason?: string; exceptionDocumentId?: string },
  ) {
    const u = await this.actors.current(user.id, user.orgId ?? undefined, 'approve');
    this.admin(u);
    return this.db.$transaction(async (tx) => {
      const r = await this.lock(tx, u, id);
      if (u.orgId !== r.propertyOrgId) throw new ForbiddenException('Property firm Admin must review visit evidence');
      if (r.proofVerifiedAt) return { state: r.state };
      if (!['ACCEPTED', 'PROOF_PENDING'].includes(r.state)) throw new BadRequestException('Visit must be accepted');
      const exception = !!input.exceptionReason;
      if (exception) {
        if (input.exceptionReason!.trim().length < 15 || !input.exceptionDocumentId)
          throw new BadRequestException('Document the failed checks, reason and supporting evidence');
        await this.evidence(tx, id, input.exceptionDocumentId);
        await tx.coBrokeVisitProof.create({
          data: {
            visitId: id,
            visitRevision: r.revision,
            userId: r.acceptedUserId!,
            challengeHash: 'ADMIN_EXCEPTION',
            expiresAt: new Date(),
            consumedAt: new Date(),
            verifiedAt: new Date(),
            exceptionById: u.id,
            exceptionReason: input.exceptionReason,
            exceptionEvidence: input.exceptionDocumentId,
          },
        });
      } else {
        const p = await tx.coBrokeVisitProof.findFirst({
          where: {
            id: input.proofId ?? '',
            visitId: id,
            visitRevision: r.revision,
            userId: r.acceptedUserId!,
            consumedAt: { not: null },
            otpVerifiedAt: { not: null },
            mediaId: { not: null },
          },
        });
        if (!p || !input.liveCameraAndLivenessReviewed)
          throw new BadRequestException('Review live-camera/liveness evidence, GPS and verified client OTP before approval');
        await tx.coBrokeVisitProof.update({
          where: { id: p.id },
          data: { verifiedAt: new Date(), livenessReference: (p.livenessReference ?? '') + ';ADMIN_REVIEW:' + u.id },
        });
      }
      await tx.coBrokeVisit.update({ where: { id }, data: { state: 'PROVED', proofVerifiedAt: new Date() } });
      await this.visits.audit(tx, u, exception ? 'proof.exception' : 'proof.approve', r, {
        reason: input.exceptionReason ?? null,
        documentId: input.exceptionDocumentId ?? null,
        proofId: input.proofId ?? null,
      });
      return { state: 'PROVED' };
    });
  }
  async evidenceList(user: RequestUser, id: string) {
    const u = await this.actors.current(user.id, user.orgId ?? undefined);
    return this.db.$transaction(async (tx) => {
      const r = await this.lock(tx, u, id, false);
      if (!this.accepted(u, r)) this.partyAdmin(u, r);
      await this.visits.audit(tx, u, 'proof.view', r);
      const list = await tx.coBrokeVisitProof.findMany({
        where: { visitId: id, visitRevision: r.revision },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          createdAt: true,
          expiresAt: true,
          consumedAt: true,
          latitude: true,
          longitude: true,
          accuracyMeters: true,
          mediaId: true,
          livenessReference: true,
          otpVerifiedAt: true,
          verifiedAt: true,
          exceptionReason: true,
          exceptionEvidence: true,
        },
      });
      return list.map((p) => ({ ...p, documentIds: p.mediaId ? JSON.parse(p.mediaId) : [] }));
    });
  }
  async outcome(user: RequestUser, id: string, kind: string, note: string) {
    const u = await this.actors.current(user.id, user.orgId ?? undefined, 'edit');
    return this.db.$transaction(async (tx) => {
      const r = await this.lock(tx, u, id, false);
      if (!this.accepted(u, r)) throw new ForbiddenException('Only the accepted partner records the outcome');
      if (r.outcome) {
        if (r.outcome === kind && r.outcomeNote === note) return { state: r.state };
        throw new ConflictException('Outcome exists; ask both firms to resolve corrections with a dispute');
      }
      if (r.state !== 'PROVED' || !r.proofVerifiedAt) throw new BadRequestException('Complete verified proof or a documented Admin exception first');
      await tx.coBrokeVisit.update({ where: { id }, data: { state: 'OWNER_PENDING', outcome: kind, outcomeNote: note, outcomeAt: new Date() } });
      await this.visits.audit(tx, u, 'outcome', r, { kind, note });
      return { state: 'OWNER_PENDING' };
    });
  }
  async ownerConfirm(user: RequestUser, id: string, input: { documentId: string; note: string; confirmed: boolean }) {
    const u = await this.actors.current(user.id, user.orgId ?? undefined, 'approve');
    this.admin(u);
    return this.db.$transaction(async (tx) => {
      const r = await this.lock(tx, u, id, false);
      if (u.orgId !== r.propertyOrgId) throw new ForbiddenException('Property firm Admin records the owner response');
      await this.evidence(tx, id, input.documentId);
      if (!r.outcome || !r.proofVerifiedAt) throw new BadRequestException('Outcome and visit proof are mandatory');
      if (!input.confirmed) {
        await tx.coBrokeVisit.update({ where: { id }, data: { state: 'DISPUTED', disputeReason: input.note } });
        await this.visits.audit(tx, u, 'owner.issue', r, input);
        return { state: 'DISPUTED' };
      }
      if (r.state === 'CLEARED' || r.state === 'PAID') return { state: r.state };
      if (r.state !== 'OWNER_PENDING') throw new BadRequestException('Resolve the open dispute before clearance');
      const now = new Date();
      await tx.coBrokeVisit.update({
        where: { id },
        data: { state: 'CLEARED', ownerConfirmedAt: now, ownerConfirmedById: u.id, ownerConfirmationEvidence: input.documentId, clearedAt: now },
      });
      const payee = r.payerOrgId === r.requesterOrgId ? r.propertyOrgId : r.requesterOrgId;
      await tx.coBrokeVisitPayout.create({
        data: {
          visitId: id,
          organizationId: r.payerOrgId,
          payeeOrgId: payee,
          amountPaise: r.payoutPaise,
          targetAt: new Date(now.getTime() + 2 * 3600000),
          overdueAt: new Date(now.getTime() + 24 * 3600000),
        },
      });
      await this.visits.audit(tx, u, 'owner.confirm', r, { ...input, recordsOwnerResponse: true, doesNotImpersonateOwner: true });
      return { state: 'CLEARED' };
    });
  }
  async dispute(user: RequestUser, id: string, reason: string, documentId: string) {
    const u = await this.actors.current(user.id, user.orgId ?? undefined, 'edit');
    this.admin(u);
    return this.db.$transaction(async (tx) => {
      const r = await this.lock(tx, u, id, false);
      if (![r.requesterOrgId, r.propertyOrgId].includes(u.orgId!)) throw new ForbiddenException();
      if (r.state === 'PAID' || r.state === 'CANCELLED') throw new BadRequestException('Retain completed history and request an audited correction');
      await this.evidence(tx, id, documentId);
      await tx.coBrokeVisit.update({ where: { id }, data: { state: 'DISPUTED', disputeReason: reason, revision: { increment: 1 } } });
      await tx.coBrokeVisitPayout.updateMany({ where: { visitId: id, state: 'PENDING' }, data: { state: 'HELD' } });
      await this.visits.audit(tx, u, 'dispute.open', r, { reason, documentId });
      return { state: 'DISPUTED' };
    });
  }
  async resolve(user: RequestUser, id: string, reason: string, documentId: string) {
    const u = await this.actors.current(user.id, user.orgId ?? undefined, 'approve');
    this.admin(u);
    return this.db.$transaction(async (tx) => {
      const r = await this.lock(tx, u, id, false);
      if (![r.requesterOrgId, r.propertyOrgId].includes(u.orgId!) || r.state !== 'DISPUTED')
        throw new BadRequestException('Current participating firm and open dispute are required');
      await this.evidence(tx, id, documentId);
      const meta = { reason, documentId, revision: r.revision, firmId: u.orgId! };
      const previous = await tx.auditLog.findMany({
        where: { entityId: id, action: 'cobroke.visit.dispute.resolve', meta: { path: ['revision'], equals: r.revision } },
        select: { organizationId: true, actorId: true },
      });
      if (!previous.some((p) => p.organizationId === u.orgId)) await this.visits.audit(tx, u, 'dispute.resolve', r, meta);
      const other = previous.find((p) => p.organizationId !== u.orgId);
      if (other?.actorId) {
        const actor = await this.actors.current(other.actorId, other.organizationId ?? undefined, 'approve');
        this.admin(actor);
        const state = r.clearedAt ? 'CLEARED' : r.outcome ? 'OWNER_PENDING' : r.proofVerifiedAt ? 'PROVED' : 'ACCEPTED';

        await tx.coBrokeVisit.update({ where: { id }, data: { state, disputeReason: null } });
        await tx.coBrokeVisitPayout.updateMany({ where: { visitId: id, state: 'HELD' }, data: { state: 'PENDING' } });
        return { state };
      }
      return { state: 'DISPUTED', waitingForOtherFirm: true };
    });
  }
  async ledger(user: RequestUser, id: string) {
    const u = await this.actors.current(user.id, user.orgId ?? undefined);
    this.admin(u);
    return this.db.$transaction(async (tx) => {
      const r = await this.lock(tx, u, id, false);
      if (![r.requesterOrgId, r.propertyOrgId].includes(u.orgId!)) throw new ForbiddenException();
      await this.visits.audit(tx, u, 'payout.view', r);
      const payouts = await tx.coBrokeVisitPayout.findMany({
        where: { visitId: id },
        select: {
          id: true,
          amountPaise: true,
          state: true,
          organizationId: true,
          payeeOrgId: true,
          targetAt: true,
          overdueAt: true,
          proofMediaId: true,
          paymentReference: true,
          paidAt: true,
        },
      });
      return { state: r.state, outcome: r.outcome, outcomeNote: r.outcomeNote, disputeReason: r.disputeReason, ownerConfirmedAt: r.ownerConfirmedAt, payouts };
    });
  }
  async paid(user: RequestUser, id: string, input: { documentId: string; reference: string; amountPaise: number }) {
    const u = await this.actors.current(user.id, user.orgId ?? undefined, 'approve');
    this.admin(u);
    return this.db.$transaction(async (tx) => {
      const r = await this.lock(tx, u, id, false);
      if (u.orgId !== r.payerOrgId) throw new ForbiddenException('Only the agreed paying firm records payment');
      if (r.state === 'PAID') return { state: 'PAID' };
      if (r.state !== 'CLEARED' || !r.ownerConfirmedAt || r.disputeReason) throw new BadRequestException('Owner clearance and no active dispute are mandatory');
      await this.evidence(tx, id, input.documentId);
      const payout = await tx.coBrokeVisitPayout.findFirstOrThrow({ where: { visitId: id, state: 'PENDING' } });
      if (input.amountPaise !== payout.amountPaise) throw new BadRequestException('Record the exact agreed payout; changes need a reviewed correction');
      const now = new Date();
      await tx.coBrokeVisitPayout.update({
        where: { id: payout.id },
        data: { state: 'PAID', proofMediaId: input.documentId, paymentReference: input.reference, paidAt: now, recordedById: u.id },
      });
      await tx.coBrokeVisit.update({ where: { id }, data: { state: 'PAID', paidAt: now } });
      await this.visits.audit(tx, u, 'payout.record', r, {
        payoutId: payout.id,
        amountPaise: input.amountPaise,
        documentId: input.documentId,
        reference: input.reference,
        manualOnly: true,
      });
      return { state: 'PAID' };
    });
  }
  @Cron('0 */5 * * * *') async overdue() {
    if (!env().JOBS_ENABLED) return;
    return this.processOverdue();
  }
  async processOverdue() {
    const rows = await this.db.coBrokeVisit.findMany({
      where: { state: 'CLEARED', overdueNotifiedAt: null, clearedAt: { lte: new Date(Date.now() - 24 * 3600000) } },
      select: { id: true, requesterOrgId: true, propertyOrgId: true },
      take: 100,
    });
    for (const r of rows)
      await this.db.$transaction(async (tx) => {
        const changed = await tx.coBrokeVisit.updateMany({
          where: { id: r.id, overdueNotifiedAt: null, state: 'CLEARED' },
          data: { overdueNotifiedAt: new Date() },
        });
        if (!changed.count) return;
        const users = await tx.user.findMany({
          where: {
            status: 'ACTIVE',
            deletedAt: null,
            OR: [{ role: 'SUPER_ADMIN' }, { role: 'BROKER_ADMIN', organizationId: { in: [r.requesterOrgId, r.propertyOrgId] } }],
          },
          select: { id: true },
        });
        await tx.notification.createMany({
          data: users.map((u) => ({
            userId: u.id,
            kind: 'COBROKE_PAYOUT_OVERDUE',
            title: 'Co-broking payout overdue · Operations review',
            link: '/broker/network?tab=visits',
            data: { visitId: r.id },
          })),
        });
        await tx.auditLog.create({
          data: {
            actorRole: 'COBROKING_WORKER',
            action: 'cobroke.payout.overdue',
            entity: 'CoBrokeVisit',
            entityId: r.id,
            meta: { afterHours: 24, automaticPayment: false },
          },
        });
      });
  }
}
