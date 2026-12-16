import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type LocalityReviewStatus, type TokenPayment, type TokenStatus } from '@prisma/client';
import { canVerifyTokenPayment, formatINR, haversineKm, normalizeIndianPhone } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { MailService } from '../../core/mail/mail.service';
import { AuditService } from '../../core/audit/audit.service';
import { LeadsService } from '../leads/leads.service';
import { randomOtp, requireOrg, sha256 } from '../../common/utils';
import type { RequestUser } from '../../common/decorators';
import { LocalStorageService } from '../../core/media/local-storage.service';
import { IntegrationNotConfiguredException } from '../../common/exceptions';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

/** Consumer mailboxes don't prove employment. */
export const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.in',
  'yahoo.in',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'rediffmail.com',
  'zoho.com',
  'zohomail.in',
  'gmx.com',
  'yandex.com',
  'mail.com',
  'tutanota.com',
]);

/** Max distance of an on-site photo from the listing pin (or locality centre when there's no pin). */
export const VISIT_RADIUS_M = { pin: 300, locality: 1500 };

export interface ReviewInput {
  societyName?: string | null;
  water: number;
  power: number;
  safety: number;
  parking: number;
  connectivity: number;
  maintenance: number;
  pros?: string | null;
  cons?: string | null;
  isResident?: boolean;
  livedYears?: number | null;
}
const DIMENSIONS = ['water', 'power', 'safety', 'parking', 'connectivity', 'maintenance'] as const;

/**
 * Trust features: on-site "Visit verified" listings, verified tenant profiles (work email / KYC),
 * resident locality & society reviews, and a manual record of token money paid to a broker.
 */
@Injectable()
export class TrustService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly local: LocalStorageService,
    private readonly leads: LeadsService,
  ) {}

  // ------------------------------------------------------------------ visit verification (BrokerIQ field team = super admins)
  async verificationQueue(near?: string) {
    const [lat, lng] = (near ?? '').split(',').map(Number);
    const rows = await this.prisma.listing.findMany({
      where: { status: 'ACTIVE', deletedAt: null, visitVerifiedAt: null },
      orderBy: { publishedAt: 'desc' },
      take: 300,
      select: {
        id: true,
        slug: true,
        title: true,
        coverUrl: true,
        address: true,
        societyName: true,
        latitude: true,
        longitude: true,
        locality: { select: { name: true, latitude: true, longitude: true } },
        organization: { select: { name: true, phone: true } },
      },
    });
    const withDist = rows.map((l) => {
      const p = l.latitude != null && l.longitude != null ? { lat: l.latitude, lng: l.longitude } : { lat: l.locality.latitude, lng: l.locality.longitude };
      return { ...l, point: p, km: Number.isFinite(lat) && Number.isFinite(lng) ? Math.round(haversineKm({ lat, lng }, p) * 10) / 10 : null };
    });
    return withDist.sort((a, b) => (a.km ?? 0) - (b.km ?? 0)).slice(0, 60);
  }

  async verifyVisit(admin: RequestUser, listingId: string, photos: { url: string; lat: number; lng: number }[]) {
    const l = await this.prisma.listing.findUnique({ where: { id: listingId }, include: { locality: { select: { latitude: true, longitude: true } } } });
    if (!l || l.deletedAt) throw new NotFoundException();
    const pinned = l.latitude != null && l.longitude != null;
    const target = pinned ? { lat: l.latitude!, lng: l.longitude! } : { lat: l.locality.latitude, lng: l.locality.longitude };
    const limit = pinned ? VISIT_RADIUS_M.pin : VISIT_RADIUS_M.locality;
    const measured = photos.map((p) => ({ ...p, distanceM: Math.round(haversineKm(target, p) * 1000) }));
    if (!measured.some((p) => p.distanceM <= limit)) {
      throw new BadRequestException(`Photos property से दूर हैं (${measured.map((p) => `${p.distanceM}m`).join(', ')}) — ${limit}m के अंदर से photo लें`);
    }
    await this.prisma.listingVerificationPhoto.createMany({
      data: measured.map((p) => ({ listingId, url: p.url, lat: p.lat, lng: p.lng, distanceM: p.distanceM, takenById: admin.id })),
    });
    const updated = await this.prisma.listing.update({
      where: { id: listingId },
      data: { visitVerifiedAt: new Date(), visitVerifiedById: admin.id },
      select: { id: true, visitVerifiedAt: true },
    });
    await this.notifications.notify(l.postedById, {
      kind: 'VISIT_VERIFIED',
      title: '✅ आपकी listing "Visit verified" हुई',
      body: l.title,
      link: `/property/${l.slug}`,
    });
    await this.audit.log(admin, 'listing.visit_verify', 'Listing', listingId, {
      photos: measured.length,
      bestM: Math.min(...measured.map((p) => p.distanceM)),
    });
    return { ...updated, photos: measured };
  }

  async removeVisitVerification(admin: RequestUser, listingId: string) {
    await this.prisma.listing.update({ where: { id: listingId }, data: { visitVerifiedAt: null, visitVerifiedById: null } });
    await this.audit.log(admin, 'listing.visit_unverify', 'Listing', listingId);
    return { ok: true };
  }

  // ------------------------------------------------------------------ verified tenant
  async tenantProfile(userId: string) {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { occupation: true, employer: true, workEmail: true, workEmailVerifiedAt: true, tenantVerifiedAt: true },
    });
    const kyc = await this.prisma.kycDocument.findMany({
      where: { userId, supersededAt: null },
      select: { id: true, docType: true, status: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
    return { ...u, kyc };
  }

  updateTenantProfile(userId: string, body: { occupation?: string | null; employer?: string | null }) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { occupation: body.occupation ?? undefined, employer: body.employer ?? undefined },
      select: { occupation: true, employer: true },
    });
  }

  async requestWorkEmail(userId: string, raw: string) {
    const email = raw.trim().toLowerCase();
    const domain = email.split('@')[1] ?? '';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new BadRequestException('Email सही नहीं है');
    if (FREE_EMAIL_DOMAINS.has(domain)) throw new BadRequestException('Office / company का email डालें (Gmail, Yahoo वगैरह नहीं चलेंगे)');
    const recent = await this.prisma.otpCode.count({ where: { email, purpose: 'WORK_EMAIL', createdAt: { gt: new Date(Date.now() - 10 * 60_000) } } });
    if (recent >= 3) throw new BadRequestException('थोड़ी देर बाद फिर कोशिश करें');
    const code = randomOtp();
    await this.prisma.otpCode.create({ data: { email, purpose: 'WORK_EMAIL', codeHash: sha256(code), expiresAt: new Date(Date.now() + 10 * 60_000) } });
    await this.prisma.user.update({ where: { id: userId }, data: { workEmail: email, workEmailVerifiedAt: null } });
    await this.mail.sendTemplate('auth.otp', email, { code });
    return { sent: true, email };
  }

  async verifyWorkEmail(userId: string, code: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { workEmail: true } });
    if (!u.workEmail) throw new BadRequestException('पहले office email डालें');
    const otp = await this.prisma.otpCode.findFirst({
      where: { email: u.workEmail, purpose: 'WORK_EMAIL', consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (!otp || otp.attempts >= 5) throw new BadRequestException('Code expire हो गया — दोबारा भेजें');
    if (otp.codeHash !== sha256(code.trim())) {
      await this.prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      throw new BadRequestException('Code गलत है');
    }
    await this.prisma.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });
    const now = new Date();
    return this.prisma.user.update({
      where: { id: userId },
      data: { workEmailVerifiedAt: now, tenantVerifiedAt: now },
      select: { workEmail: true, workEmailVerifiedAt: true, tenantVerifiedAt: true },
    });
  }

  // ------------------------------------------------------------------ locality / society reviews
  async submitReview(user: RequestUser, localitySlug: string, body: ReviewInput) {
    const loc = await this.prisma.locality.findUnique({ where: { slug: localitySlug }, select: { id: true, name: true } });
    if (!loc) throw new NotFoundException('Locality नहीं मिली');
    const societyName = body.societyName?.trim() || '';
    const data = { ...body, societyName, status: 'PENDING' as const };
    const review = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.localityReview.upsert({
        where: { localityId_userId_societyName: { localityId: loc.id, userId: user.id, societyName } },
        create: { ...data, localityId: loc.id, userId: user.id },
        update: { ...data, revision: { increment: 1 } },
      });
      await tx.contentReport.updateMany({
        where: { type: 'LOCALITY_REVIEW', targetId: saved.id, status: 'OPEN' },
        data: { status: 'DISMISSED', resolution: 'Review resubmitted', resolvedAt: new Date() },
      });
      return saved;
    });
    const admins = await this.prisma.user.findMany({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE' }, select: { id: true } });
    await this.notifications.notify(
      admins.map((a) => a.id),
      { kind: 'REVIEW_PENDING', title: `नया locality review: ${loc.name}`, body: societyName || undefined, link: '/admin/locality-reviews', push: false },
    );
    return review;
  }

  async ownReview(userId: string, localitySlug: string, society?: string) {
    const review = await this.prisma.localityReview.findFirst({
      where: { userId, locality: { slug: localitySlug }, ...(society != null ? { societyName: society.trim() } : {}) },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    });
    if (!review) return null;
    const { userId: _userId, ...item } = review;
    return item;
  }

  async reportLocalityReview(user: RequestUser, localitySlug: string, reviewId: string, input: { reason: string; details?: string }) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "LocalityReview" WHERE id = ${reviewId} FOR UPDATE`;
      const review = await tx.localityReview.findFirst({
        where: { id: reviewId, locality: { slug: localitySlug }, status: 'APPROVED' },
        select: { userId: true },
      });
      if (!review) throw new NotFoundException();
      if (review.userId === user.id) throw new BadRequestException('You can edit your own review.');
      const where = { type: 'LOCALITY_REVIEW', targetId: reviewId, reporterId: user.id, status: 'OPEN' as const };
      if (await tx.contentReport.findFirst({ where, select: { id: true } })) return;
      await tx.contentReport.create({ data: { ...where, reason: input.reason, details: input.details } });
    });
    return { reported: true };
  }

  async publicReviews(localitySlug: string, society?: string) {
    const loc = await this.prisma.locality.findUnique({ where: { slug: localitySlug }, select: { id: true } });
    if (!loc) throw new NotFoundException();
    const where: Prisma.LocalityReviewWhereInput = {
      localityId: loc.id,
      status: 'APPROVED',
      ...(society ? { societyName: { equals: society, mode: 'insensitive' } } : {}),
    };
    const [items, agg] = await this.prisma.$transaction(
      [
        this.prisma.localityReview.findMany({ where, orderBy: { createdAt: 'desc' }, take: 30 }),
        this.prisma.localityReview.aggregate({
          where,
          _avg: { water: true, power: true, safety: true, parking: true, connectivity: true, maintenance: true },
          _count: { _all: true },
        }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    const users = await this.prisma.user.findMany({ where: { id: { in: items.map((i) => i.userId) } }, select: { id: true, name: true } });
    const avg = Object.fromEntries(DIMENSIONS.map((d) => [d, agg._avg[d] ? Math.round(agg._avg[d]! * 10) / 10 : null]));
    const vals = Object.values(avg).filter((v): v is number => v != null);
    return {
      count: agg._count._all,
      overall: vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null,
      avg,
      items: items.map(({ userId, ...r }) => ({ ...r, author: (users.find((u) => u.id === userId)?.name ?? 'Resident').split(' ')[0] })),
    };
  }

  async adminReviews(status: LocalityReviewStatus = 'PENDING', reportedOnly = false) {
    const reports = await this.prisma.contentReport.groupBy({
      by: ['targetId'],
      where: { type: 'LOCALITY_REVIEW', status: 'OPEN' },
      _count: { _all: true },
    });
    const reportCounts = new Map(reports.map((report) => [report.targetId, report._count._all]));
    const reviews = await this.prisma.localityReview.findMany({
      where: { status, ...(reportedOnly ? { id: { in: [...reportCounts.keys()] } } : {}) },
      orderBy: { updatedAt: 'desc' },
      take: 200,
      include: { locality: { select: { name: true, slug: true } } },
    });
    return reviews.map((review) => ({ ...review, openReportCount: reportCounts.get(review.id) ?? 0 }));
  }

  async localityReviewReports(id: string) {
    return this.prisma.contentReport.findMany({
      where: { type: 'LOCALITY_REVIEW', targetId: id, status: 'OPEN' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, reason: true, details: true, createdAt: true },
      take: 100,
    });
  }

  async moderateReview(admin: RequestUser, id: string, status: 'APPROVED' | 'REJECTED', revision?: number) {
    const r = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "LocalityReview" WHERE id = ${id} FOR UPDATE`;
      const current = await tx.localityReview.findUnique({ where: { id } });
      if (!current) throw new NotFoundException();
      if (revision != null && revision !== current.revision) throw new ConflictException('This review changed. Reopen it before moderating.');
      const changed = await tx.localityReview.update({ where: { id }, data: { status, revision: { increment: 1 } } });
      if (status === 'REJECTED') {
        await tx.contentReport.updateMany({
          where: { type: 'LOCALITY_REVIEW', targetId: id, status: 'OPEN' },
          data: { status: 'RESOLVED', resolution: 'Review hidden', resolvedById: admin.id, resolvedAt: new Date() },
        });
      }
      return changed;
    });
    await this.audit.log(admin, `locality_review.${status.toLowerCase()}`, 'LocalityReview', id);
    return r;
  }

  async dismissLocalityReviewReports(admin: RequestUser, id: string, revision: number) {
    const dismissed = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "LocalityReview" WHERE id = ${id} FOR UPDATE`;
      const review = await tx.localityReview.findUnique({ where: { id }, select: { revision: true } });
      if (!review) throw new NotFoundException();
      if (review.revision !== revision) throw new ConflictException('This review changed. Reopen it before moderating.');
      return tx.contentReport.updateMany({
        where: { type: 'LOCALITY_REVIEW', targetId: id, status: 'OPEN' },
        data: { status: 'DISMISSED', resolution: 'Review retained', resolvedById: admin.id, resolvedAt: new Date() },
      });
    });
    await this.audit.log(admin, 'locality_review.reports.dismiss', 'LocalityReview', id, dismissed);
    return { dismissed: dismissed.count };
  }

  // ------------------------------------------------------------------ token money (manual record, no gateway)
  async tokenInfo(listingId: string) {
    const l = await this.prisma.listing.findFirst({
      where: { id: listingId, status: 'ACTIVE', deletedAt: null },
      select: { price: true, securityDeposit: true, tokenReceivedAt: true, organization: { select: { name: true, upiId: true, upiName: true } } },
    });
    if (!l) throw new NotFoundException();
    return {
      org: l.organization ? { name: l.organization.name, upiId: l.organization.upiId, upiName: l.organization.upiName } : null,
      rent: l.price,
      deposit: l.securityDeposit,
      alreadyTaken: !!l.tokenReceivedAt,
    };
  }

  async claimToken(user: RequestUser, listingId: string, body: { amount: number; mode: string; ref?: string | null; notes?: string | null }) {
    const l = await this.prisma.listing.findFirst({
      where: { id: listingId, status: 'ACTIVE', deletedAt: null },
      select: { id: true, title: true, organizationId: true, postedById: true },
    });
    if (!l) throw new NotFoundException();
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { name: true, phone: true, email: true } });
    let leadId: string | null = null;
    if (l.organizationId && me.phone) {
      const { lead } = await this.leads.ingest({
        orgId: l.organizationId,
        name: me.name,
        phone: me.phone,
        email: me.email,
        source: 'WEBSITE',
        sourceDetail: `Token paid: ${l.title}`,
        listingId: l.id,
        message: `Tenant ने ${formatINR(body.amount)} token देने की जानकारी दी (${body.mode}${body.ref ? `, ref ${body.ref}` : ''})`,
      });
      leadId = lead.id;
    }
    const t = await this.prisma.tokenPayment.create({
      data: {
        listingId: l.id,
        organizationId: l.organizationId,
        leadId,
        userId: user.id,
        payerName: me.name,
        amount: body.amount,
        mode: body.mode,
        ref: body.ref ?? null,
        notes: body.notes ?? null,
      },
    });
    const note = {
      kind: 'TOKEN_CLAIMED',
      title: `💰 Token की जानकारी: ${formatINR(body.amount)}`,
      body: `${me.name} · ${l.title} — payment मिला हो तो confirm करें`,
      link: '/broker/tokens',
    };
    if (l.organizationId) await this.notifications.notifyOrg(l.organizationId, note, { adminsOnly: true });
    else await this.notifications.notify(l.postedById, { ...note, link: '/account/listings' });
    return this.tokenView(t);
  }

  async myTokens(userId: string) {
    const rows = await this.prisma.tokenPayment.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: { listing: { select: { title: true, slug: true } } },
    });
    return rows.map((token) => this.tokenView(token));
  }

  async brokerTokens(user: RequestUser) {
    const rows = await this.prisma.tokenPayment.findMany({
      where: { organizationId: requireOrg(user) },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 200,
      include: { listing: { select: { id: true, title: true, slug: true } } },
    });
    return rows.map((token) => this.tokenView(token));
  }

  private tokenView<T extends TokenPayment>(token: T) {
    const { proofMediaId, proofSha256: _proofSha256, ...data } = token;
    return { ...data, hasProof: Boolean(proofMediaId) };
  }

  private async claimantToken(userId: string, id: string) {
    const token = await this.prisma.tokenPayment.findFirst({ where: { id, userId } });
    if (!token) throw new NotFoundException();
    return token;
  }

  async tokenProofUpload(userId: string, id: string, contentType: string) {
    const token = await this.claimantToken(userId, id);
    if (token.status !== 'CLAIMED') throw new ConflictException('Only pending claims accept evidence');
    if (!this.local.enabled) throw new IntegrationNotConfiguredException('private_storage');
    const { publicUrl: _publicUrl, key, ...upload } = this.local.presign('tokenproof', contentType, id);
    return { ...upload, proofMediaId: key };
  }

  private async readTokenProof(id: string, key: string) {
    if (!/^tokenproof\/[A-Za-z0-9_-]{1,64}\/\d{6}\/[A-Za-z0-9]{20}$/.test(key) || key.split('/')[1] !== id) throw new NotFoundException();
    const file = await this.local.read(key, undefined, 10 * 1024 * 1024);
    if (file.contentType === 'application/pdf') {
      if (!file.body.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new BadRequestException('Invalid PDF evidence');
    } else {
      const formats: Record<string, string> = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };
      const format = formats[file.contentType];
      const image = format
        ? await sharp(file.body)
            .metadata()
            .catch(() => null)
        : null;
      if (!image || image.format !== format) throw new BadRequestException('Invalid image evidence');
    }
    return { ...file, sha256: createHash('sha256').update(file.body).digest('hex') };
  }

  async attachTokenProof(user: RequestUser, id: string, proofMediaId: string) {
    const token = await this.claimantToken(user.id, id);
    if (token.proofMediaId === proofMediaId && token.proofSha256) return this.tokenView(token);
    if (token.status !== 'CLAIMED' || token.proofMediaId) throw new ConflictException('Payment evidence has already been submitted or reviewed');
    const proof = await this.readTokenProof(id, proofMediaId);
    const updated = await this.prisma.tokenPayment.updateMany({
      where: { id, userId: user.id, status: 'CLAIMED', proofMediaId: null },
      data: { proofMediaId, proofSha256: proof.sha256 },
    });
    const current = await this.claimantToken(user.id, id);
    if (current.proofMediaId !== proofMediaId) throw new ConflictException('Payment evidence has already been submitted or reviewed');
    if (updated.count) await this.audit.log(user, 'token.proof.attach', 'TokenPayment', id);
    return this.tokenView(current);
  }

  async tokenProof(user: RequestUser, id: string, brokerView = false) {
    const scope = brokerView ? { organizationId: requireOrg(user) } : { userId: user.id };
    const token = await this.prisma.tokenPayment.findFirst({ where: { id, ...scope }, select: { proofMediaId: true, proofSha256: true } });
    if (!token?.proofMediaId || !token.proofSha256) throw new NotFoundException();
    const proof = await this.readTokenProof(id, token.proofMediaId);
    if (proof.sha256 !== token.proofSha256) throw new ConflictException('Token evidence integrity check failed');
    return proof;
  }

  async markToken(user: RequestUser, id: string, status: Exclude<TokenStatus, 'CLAIMED'>, notes?: string | null) {
    const organizationId = requireOrg(user);
    const actor = user.delegatedActor ? { ...user, role: 'SUB_BROKER_ADMIN' } : user;
    if (!canVerifyTokenPayment(actor)) throw new ForbiddenException('Token payment verification requires an explicit permission');
    const record = await this.prisma.tokenPayment.findFirst({ where: { id, organizationId }, select: { listingId: true } });
    if (!record) throw new NotFoundException();
    const { listingId } = record;

    const result = await this.prisma.$transaction(async (tx) => {
      // Claims on the same property share a listing hold, so all transitions lock that listing.
      await tx.$queryRaw`SELECT id FROM "Listing" WHERE id = ${listingId} FOR UPDATE`;
      const token = await tx.tokenPayment.findFirst({ where: { id, organizationId } });
      if (!token) throw new NotFoundException();

      if (token.status === status) {
        if (status === 'RECEIVED' && notes != null && notes !== token.notes) {
          const updated = await tx.tokenPayment.update({ where: { id }, data: { notes } });
          return { token: updated, changed: false };
        }
        return { token, changed: false };
      }
      if (token.status === 'REFUNDED' || token.status === 'CANCELLED') throw new ForbiddenException('यह record बंद हो चुका है');
      if (status === 'REFUNDED' && token.status !== 'RECEIVED') throw new BadRequestException('Refund दर्ज करने से पहले payment verify करें।');

      const updated = await tx.tokenPayment.update({
        where: { id },
        data: {
          status,
          markedById: user.id,
          notes: notes ?? token.notes,
          ...(status === 'RECEIVED' ? { verifiedById: user.id, verifiedAt: new Date() } : {}),
        },
      });
      if (status === 'RECEIVED') {
        await tx.listing.updateMany({
          where: { id: listingId, tokenReceivedAt: null },
          data: { tokenReceivedAt: new Date() },
        });
      } else if (token.status === 'RECEIVED') {
        const otherReceived = await tx.tokenPayment.findFirst({
          where: { listingId, status: 'RECEIVED' },
          select: { id: true },
        });
        if (!otherReceived) await tx.listing.update({ where: { id: listingId }, data: { tokenReceivedAt: null } });
      }
      return { token: updated, changed: true };
    });
    const token = result.token;
    if (!result.changed) return this.tokenView(token);

    if (status === 'RECEIVED' && token.leadId) {
      const lead = await this.prisma.lead.findUnique({ where: { id: token.leadId }, select: { stage: true } });
      if (lead && ['NEW', 'CONTACTED', 'FOLLOW_UP', 'INTERESTED', 'PHOTOS_SHARED', 'SITE_VISIT', 'SHORTLISTED'].includes(lead.stage))
        await this.leads.changeStage(token.leadId, 'NEGOTIATION', user).catch(() => undefined);
    }
    await this.audit.log(user, `token.${status.toLowerCase()}`, 'TokenPayment', id);
    if (token.userId) {
      const titles = { RECEIVED: '✅ Broker ने token मिलने की पुष्टि की', REFUNDED: '↩️ Token refund दर्ज हुआ', CANCELLED: 'Token record cancel हुआ' };
      await this.notifications.notify(token.userId, { kind: 'TOKEN_UPDATE', title: titles[status], body: formatINR(token.amount), link: '/account/visits' });
    }
    return this.tokenView(token);
  }

  normalizePhone(p?: string | null) {
    return p ? (normalizeIndianPhone(p) ?? p) : null;
  }
}
