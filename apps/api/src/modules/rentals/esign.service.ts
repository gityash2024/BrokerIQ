import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, type OnModuleInit } from '@nestjs/common';
import type { AgreementSignature, Prisma, RentAgreement } from '@prisma/client';
import { formatINR, whatsappLink } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../../core/mail/mail.service';
import { WhatsAppService } from '../whatsapp/whatsapp.service';
import { EventsService } from '../../core/events/events.service';
import { WhatsAppWindowClosedException } from '../../common/exceptions';
import { CommunityService } from '../community/community.service';
import { randomToken, sha256 } from '../../common/utils';
import { pdfText } from '../../common/pdf';
import { env } from '../../config/env';
import { issueOtp, maskContact, otpRequestCode, samePhone, sendOtpOnWhatsApp, verifyOtp } from './otp';

type Party = 'LANDLORD' | 'TENANT';
type Signer = { party: Party; name: string; email: string | null; phone: string | null };
type AgreementForSigning = RentAgreement & { signatures: AgreementSignature[] };
const web = () => env().PUBLIC_WEB_URL.replace(/\/$/, '');
const api = () => env().PUBLIC_API_URL.replace(/\/$/, '');
const INVITE_MS = 7 * 86400_000;
const otpText = (otp: string) => `Rent agreement confirm करने का OTP: ${otp} (10 मिनट तक)। किसी को न बताएँ।`;
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** SHA-256 over the agreement's terms (what both parties confirm); any change to a term changes it. */
export function agreementHash(a: RentAgreement) {
  const terms = {
    landlordName: a.landlordName,
    landlordAddress: a.landlordAddress,
    tenantName: a.tenantName,
    tenantAddress: a.tenantAddress,
    propertyAddress: a.propertyAddress,
    rent: a.rent,
    deposit: a.deposit,
    maintenance: a.maintenance,
    startDate: a.startDate.toISOString(),
    months: a.months,
    lockInMonths: a.lockInMonths,
    noticeMonths: a.noticeMonths,
    escalationPct: a.escalationPct,
    furnishing: a.furnishing,
    extraClauses: a.extraClauses,
  };
  return sha256(JSON.stringify(terms));
}

/**
 * Electronic confirmation of a rent agreement: each party gets a link, reads the draft and confirms with an OTP
 * sent to their email (or, without one, on WhatsApp from the firm's own number; the firm's inbox never shows the OTP). The PDF then carries a certificate page (who, when, IP, SHA-256 of the terms).
 * It records consent; it is not a substitute for stamp duty or registration.
 */
@Injectable()
export class EsignService implements OnModuleInit {
  private readonly logger = new Logger(EsignService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly wa: WhatsAppService,
    private readonly community: CommunityService,
    private readonly events: EventsService,
  ) {}

  onModuleInit() {
    this.events.on('whatsapp.otp_request', (p) => this.relayOtp(p));
  }

  /** Email when the party has one, else WhatsApp text from the firm's own number. */
  private async deliver(
    orgId: string | null,
    to: { name: string; email: string | null; phone: string | null },
    msg: { subject: string; html: string; text: string; storedText?: string },
  ) {
    if (to.email) return this.mail.send({ to: to.email, subject: msg.subject, html: msg.html });
    if (!orgId || !to.phone) throw new BadRequestException(`${to.name} का email या phone नहीं है`);
    await this.wa.send(orgId, to.phone, { type: 'text', text: msg.text }, { contactName: to.name, ownNumberOnly: true, storedBody: msg.storedText });
  }

  async start(userId: string, agreementId: string, emails: { landlordEmail?: string; tenantEmail?: string }) {
    const { agreement: a, invitations } = await this.prisma.$transaction(async (tx) => {
      const base = await tx.rentAgreement.findFirst({ where: { id: agreementId, createdById: userId } });
      if (!base) throw new NotFoundException('Agreement नहीं मिला');
      await this.community.lockAgreement(tx, base);
      const agreement = await tx.rentAgreement.findUniqueOrThrow({ where: { id: base.id }, include: { signatures: true } });
      if (agreement.signStatus === 'SIGNED') throw new BadRequestException('यह agreement पहले ही sign हो चुका है');
      const digital = await tx.agreementDigitalSigning.findUnique({ where: { agreementId }, select: { status: true } });
      if (digital && ['STARTING', 'SENT'].includes(digital.status)) throw new ConflictException('This version already has a digital-signature request.');
      if ((await this.community.latestAgreement(tx, agreement)).id !== agreementId) {
        throw new ConflictException('Send the latest version for confirmation');
      }
      const parties: Signer[] = [
        { party: 'LANDLORD', name: agreement.landlordName, email: emails.landlordEmail?.toLowerCase() ?? null, phone: agreement.landlordPhone },
        { party: 'TENANT', name: agreement.tenantName, email: emails.tenantEmail?.toLowerCase() ?? null, phone: agreement.tenantPhone },
      ];
      for (const party of parties) {
        if (party.email) continue;
        if (!party.phone) throw new BadRequestException(`${party.name} का email डालें (agreement में phone भी नहीं है)`);
        if (!agreement.organizationId) throw new BadRequestException(`${party.name} का email डालें — WhatsApp से भेजने के लिए firm account चाहिए`);
      }
      if (
        (parties[0].email && parties[0].email === parties[1].email) ||
        (!parties[0].email && !parties[1].email && samePhone(parties[0].phone, parties[1].phone))
      ) {
        throw new BadRequestException('Landlord और tenant के लिए अलग OTP contact चुनें');
      }
      const artifact = await tx.rentAgreementPdf.findUnique({ where: { agreementId } });
      const documentHash = agreement.documentHash ?? (artifact ? sha256(artifact.draft) : agreementHash(agreement));
      await tx.rentAgreement.update({
        where: { id: agreement.id },
        data: { signStatus: 'SIGNING', documentHash, landlordEmail: parties[0].email, tenantEmail: parties[1].email },
      });
      const invitations: { signer: Signer; token: string }[] = [];
      for (const party of parties) {
        const previous = agreement.signatures.find((signature) => signature.party === party.party);
        if (previous?.signedAt && previous.email === party.email && previous.phone === party.phone) continue;
        const values = {
          name: party.name,
          email: party.email,
          phone: party.phone,
          token: randomToken(18),
          invitedAt: null,
          inviteExpiresAt: new Date(Date.now() + INVITE_MS),
          invitationStatus: 'PENDING',
        };
        const signature = await tx.agreementSignature.upsert({
          where: { agreementId_party: { agreementId, party: party.party } },
          create: { agreementId, party: party.party, ...values },
          update: { ...values, signedAt: null, otpHash: null, otpExpiresAt: null, attempts: 0, ip: null, userAgent: null },
        });
        invitations.push({ signer: party, token: signature.token });
      }
      return { agreement, invitations };
    });
    const manual: { party: Party; name: string; phone: string; url: string; waLink: string }[] = [];
    const failed: Party[] = [];
    for (const { signer: p, token } of invitations) {
      if (!(await this.prisma.agreementSignature.count({ where: { token, agreement: { signStatus: 'SIGNING' } } }))) continue;
      const link = `${web()}/sign/${token}`;
      const text =
        `नमस्ते ${p.name}, ${a.propertyAddress} का rent agreement (किराया ${formatINR(a.rent)}/month) आपकी confirmation के लिए तैयार है।\n` +
        `पढ़ें और OTP से confirm करें: ${link}\n(यह electronic confirmation है — stamp duty / registration की जगह नहीं लेता।)`;
      try {
        await this.deliver(a.organizationId, p, {
          subject: `Rent agreement confirm करें — ${a.propertyAddress.slice(0, 60)}`,
          html:
            `<p>नमस्ते ${escape(p.name)},</p><p>${escape(a.propertyAddress)} का rent agreement (किराया ${formatINR(a.rent)}/month) आपकी confirmation के लिए तैयार है।</p>` +
            `<p><a href="${link}">Agreement पढ़ें और OTP से confirm करें</a></p>` +
            `<p style="color:#64748b;font-size:12px">यह electronic confirmation है — stamp duty / registration की जगह नहीं लेता।</p>`,
          text,
        });
        await this.prisma.agreementSignature.updateMany({ where: { token }, data: { invitationStatus: 'SENT', invitedAt: new Date() } });
      } catch (e) {
        if (e instanceof WhatsAppWindowClosedException && p.phone) {
          await this.prisma.agreementSignature.updateMany({ where: { token }, data: { invitationStatus: 'MANUAL' } });
          manual.push({ party: p.party, name: p.name, phone: p.phone, url: link, waLink: whatsappLink(p.phone, text) });
        } else {
          await this.prisma.agreementSignature.updateMany({ where: { token }, data: { invitationStatus: 'FAILED' } });
          failed.push(p.party);
          this.logger.warn(`Agreement invitation failed for ${a.id} ${p.party}`);
        }
      }
    }
    return { ...(await this.status(a.id)), manual, failed };
  }

  async status(agreementId: string) {
    const a = await this.prisma.rentAgreement.findUniqueOrThrow({ where: { id: agreementId }, include: { signatures: true } });
    return {
      signStatus: a.signStatus,
      documentHash: a.documentHash,
      signedAt: a.signedAt,
      signatures: a.signatures.map((s) => ({
        party: s.party,
        name: s.name,
        email: s.email ? maskContact(s.email) : null,
        sentTo: s.email || s.phone ? maskContact((s.email ?? s.phone)!) : null,
        via: s.email ? 'EMAIL' : 'WHATSAPP',
        signedAt: s.signedAt,
        invitationStatus: s.invitationStatus,
        inviteExpiresAt: s.inviteExpiresAt,
      })),
      pdfUrl: a.signatures[0] ? `${api()}/api/public/sign/${a.signatures[0].token}/pdf` : null,
    };
  }

  private async byToken(token: string, db: Prisma.TransactionClient = this.prisma) {
    const s = await db.agreementSignature.findUnique({ where: { token }, include: { agreement: { include: { signatures: true } } } });
    if (!s || s.agreement.signStatus === 'SUPERSEDED' || (!s.signedAt && s.inviteExpiresAt && s.inviteExpiresAt <= new Date()))
      throw new NotFoundException('Link गलत या पुराना है');
    return s;
  }

  async view(token: string) {
    const s = await this.byToken(token);
    const a = s.agreement;
    return {
      party: s.party,
      name: s.name,
      signedAt: s.signedAt,
      signStatus: a.signStatus,
      version: a.version,
      inviteExpiresAt: s.inviteExpiresAt,
      documentHash: a.documentHash,
      termsChanged: !(await this.agreementHashMatches(this.prisma, a)),
      agreement: {
        landlordName: a.landlordName,
        tenantName: a.tenantName,
        propertyAddress: a.propertyAddress,
        rent: a.rent,
        deposit: a.deposit,
        maintenance: a.maintenance,
        startDate: a.startDate,
        months: a.months,
        lockInMonths: a.lockInMonths,
        noticeMonths: a.noticeMonths,
      },
      parties: a.signatures.map((x) => ({ party: x.party, name: x.name, signedAt: x.signedAt })),
      pdfUrl: `${api()}/api/public/sign/${token}/pdf`,
      sentTo: s.email || s.phone ? maskContact((s.email ?? s.phone)!) : null,
    };
  }

  async requestOtp(token: string) {
    const { s, otp } = await this.prisma.$transaction(async (tx) => {
      const s = await this.lockSigningToken(tx, token);
      if (s.signedAt || s.agreement.signStatus !== 'SIGNING') throw new BadRequestException('आप पहले ही confirm कर चुके हैं');
      if (!s.email && !s.phone) throw new BadRequestException('Email/phone नहीं है — जिसने agreement भेजा उससे संपर्क करें');
      const { otp, state } = issueOtp(`sign:${s.id}`);
      await tx.agreementSignature.update({ where: { id: s.id }, data: { otpHash: state.hash, otpExpiresAt: new Date(state.exp), attempts: 0 } });
      return { s, otp };
    });
    if (s.email)
      await this.mail.send({
        to: s.email,
        subject: `OTP ${otp} — rent agreement confirmation`,
        html: `<p>Rent agreement confirm करने का OTP: <b>${otp}</b> (10 मिनट तक)। किसी को न बताएँ।</p>`,
      });
    else {
      if (!s.agreement.organizationId) throw new BadRequestException('Email/phone नहीं है — जिसने agreement भेजा उससे संपर्क करें');
      await sendOtpOnWhatsApp(
        this.wa,
        s.agreement.organizationId,
        { name: s.name, phone: s.phone! },
        { text: otpText(otp), otp, code: otpRequestCode('sign', s.id, s.party) },
      );
    }
    return { sentTo: maskContact((s.email ?? s.phone)!) };
  }

  /** "BrokerIQ OTP <code>" from the party's own phone: reply with a fresh OTP inside the now-open 24h window. */
  async relayOtp(p: { orgId: string; phone: string; code: string }) {
    const pending = await this.prisma.agreementSignature.findMany({
      where: { signedAt: null, email: null, agreement: { organizationId: p.orgId, signStatus: 'SIGNING' } },
    });
    const s = pending.find((x) => samePhone(x.phone, p.phone) && otpRequestCode('sign', x.id, x.party) === p.code);
    if (!s) return;
    const issued = await this.prisma.$transaction(async (tx) => {
      const base = await tx.rentAgreement.findUnique({ where: { id: s.agreementId } });
      if (!base) return null;
      await this.community.lockAgreement(tx, base);
      const current = await tx.agreementSignature.findFirst({
        where: {
          id: s.id,
          token: s.token,
          signedAt: null,
          agreement: { signStatus: 'SIGNING' },
          OR: [{ inviteExpiresAt: null }, { inviteExpiresAt: { gt: new Date() } }],
        },
      });
      if (!current) return null;
      const { otp, state } = issueOtp(`sign:${s.id}`);
      await tx.agreementSignature.update({ where: { id: s.id }, data: { otpHash: state.hash, otpExpiresAt: new Date(state.exp), attempts: 0 } });
      return otp;
    });
    if (!issued) return;
    const otp = issued;
    await sendOtpOnWhatsApp(this.wa, p.orgId, { name: s.name, phone: s.phone! }, { text: otpText(otp), otp, code: p.code }).catch((e) =>
      this.logger.warn(`OTP relay ${s.id}: ${(e as Error).message}`),
    );
  }

  async confirm(token: string, otp: string, meta: { ip?: string; ua?: string }) {
    const result = await this.prisma.$transaction(async (tx) => {
      const s = await this.lockSigningToken(tx, token);
      const a = s.agreement;
      if (s.signedAt) return { kind: 'recorded' } as const;
      if (a.signStatus !== 'SIGNING' || !(await this.agreementHashMatches(tx, a)))
        throw new BadRequestException('Agreement बदल गया है — भेजने वाले से नया link मँगवाएँ');
      const ok = verifyOtp(s.otpHash ? { hash: s.otpHash, exp: s.otpExpiresAt?.getTime() ?? 0, tries: s.attempts } : null, `sign:${s.id}`, otp);
      if (!ok) {
        await tx.agreementSignature.update({ where: { id: s.id }, data: { attempts: { increment: 1 } } });
        return { kind: 'invalid' } as const;
      }
      const signedAt = new Date();
      const signed = await tx.agreementSignature.update({
        where: { id: s.id },
        data: { signedAt, otpHash: null, otpExpiresAt: null, ip: meta.ip ?? null, userAgent: meta.ua?.slice(0, 300) ?? null },
      });
      const all = a.signatures.map((signature) => (signature.id === signed.id ? signed : signature));
      if (all.length !== 2 || !all.every((signature) => signature.signedAt)) return { kind: 'recorded' } as const;
      await tx.rentAgreement.update({ where: { id: a.id }, data: { signStatus: 'SIGNED', signedAt } });
      const stored = await tx.rentAgreementPdf.findUnique({ where: { agreementId: a.id }, select: { draft: true } });
      const final = Uint8Array.from(
        await this.renderCertificate({ ...a, signedAt, signStatus: 'SIGNED', signatures: all }, stored?.draft && Buffer.from(stored.draft)),
      );
      if (stored) {
        await tx.rentAgreementPdf.update({ where: { agreementId: a.id }, data: { final } });
      } else {
        const draft = await this.community.renderAgreement(a);
        await tx.rentAgreementPdf.create({ data: { agreementId: a.id, draft: Uint8Array.from(draft), final } });
      }
      return { kind: 'complete', a, all } as const;
    });
    if (result.kind === 'invalid') throw new BadRequestException('OTP गलत है');
    if (result.kind === 'complete') {
      const { a, all } = result;
      for (const x of all) {
        const pdfUrl = `${api()}/api/public/sign/${x.token}/pdf`;
        await this.deliver(a.organizationId, x, {
          subject: 'Rent agreement — दोनों ने confirm किया',
          html: `<p>Landlord और tenant दोनों ने agreement confirm कर दिया है।</p><p><a href="${pdfUrl}">Final PDF (certificate के साथ)</a></p>`,
          text: `Landlord और tenant दोनों ने rent agreement confirm कर दिया है। Final PDF (certificate के साथ): ${pdfUrl}`,
        }).catch(() => undefined);
      }
    }
    return this.view(token);
  }

  private async lockSigningToken(tx: Prisma.TransactionClient, token: string) {
    const previous = await this.byToken(token, tx);
    await this.community.lockAgreement(tx, previous.agreement);
    return this.byToken(token, tx);
  }

  private async agreementHashMatches(db: Prisma.TransactionClient, agreement: RentAgreement) {
    if (!agreement.documentHash || agreement.documentHash === agreementHash(agreement)) return true;
    const artifact = await db.rentAgreementPdf.findUnique({ where: { agreementId: agreement.id }, select: { draft: true } });
    return !!artifact && agreement.documentHash === sha256(artifact.draft);
  }

  async pdf(token: string) {
    const s = await this.byToken(token);
    const a = s.agreement;
    const cached = await this.prisma.rentAgreementPdf.findUnique({ where: { agreementId: a.id } });
    if (cached?.final) return Buffer.from(cached.final);
    if (a.signStatus === 'SIGNED') return this.renderCertificate(a);
    return cached ? Buffer.from(cached.draft) : this.community.renderAgreement(a);
  }

  private renderCertificate(a: AgreementForSigning, original?: Buffer) {
    const signed = a.signatures.filter((x) => x.signedAt);
    return this.community.renderAgreement(a, (doc) => {
      if (!signed.length) return;
      doc.addPage();
      doc.font('B').fontSize(15).fillColor('#0f172a').text('Electronic confirmation certificate', { align: 'center' });
      doc.moveDown(0.8).font('R').fontSize(10);
      if (original) {
        doc.file(original, { type: 'application/pdf', name: 'reviewed-agreement.pdf', description: 'The agreement PDF shown to the parties' });
        doc.text(`Reviewed PDF SHA-256: ${a.documentHash}`);
        doc.moveDown(0.4).text('The original reviewed document is included as an attachment.');
      } else {
        doc.text(`Agreement terms SHA-256: ${a.documentHash ?? agreementHash(a)}`);
      }
      doc.moveDown(0.6);
      for (const x of a.signatures) {
        doc.font('B').text(`${x.party === 'LANDLORD' ? 'Licensor' : 'Licensee'}: ${pdfText(x.name)}`);
        doc
          .font('R')
          .text(
            x.signedAt
              ? `Confirmed on ${x.signedAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST with a one-time password sent to ${x.email ? maskContact(x.email) : x.phone ? `WhatsApp ${maskContact(x.phone)}` : '-'}; IP ${x.ip ?? '-'}; device ${pdfText(x.userAgent?.slice(0, 90)) || '-'}`
              : 'Pending',
          );
        doc.moveDown(0.5);
      }
      doc
        .moveDown(1)
        .fontSize(8.5)
        .fillColor('#64748b')
        .text(
          'This page records that each party reviewed the terms above and confirmed them electronically with an OTP. It is evidence of consent; it does not replace stamp duty, notarisation or registration where the law requires them.',
          { align: 'justify' },
        );
    });
  }
}
