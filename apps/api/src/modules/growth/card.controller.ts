import { Body, Controller, ForbiddenException, Get, Header, NotFoundException, Param, Put, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import QRCode from 'qrcode';
import { normalizeIndianPhone, visitingCardSettingsSchema, type VisitingCardSettings } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { CurrentUser, Feature, Public, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { requireOrg } from '../../common/utils';
import { AuditService } from '../../core/audit/audit.service';
import { FeaturesService } from '../../core/features/features.service';
import { PropertyPhotoService } from '../../core/media/property-photo.service';
import { ListingsService, LISTING_CARD_SELECT } from '../listings/listings.service';
import { env } from '../../config/env';

const vcfEscape = (value: string) =>
  value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/([,;])/g, '\\$1');

const getSettings = (value: unknown) => {
  const result = visitingCardSettingsSchema.safeParse(value ?? {});
  return result.success ? result.data : visitingCardSettingsSchema.parse({});
};
const cardPath = (slug: string, agentId?: string | null) => '/card/' + encodeURIComponent(slug) + (agentId ? '?a=' + encodeURIComponent(agentId) : '');
const titleFor = (role: string) => (role === 'BROKER_ADMIN' ? 'Firm administrator' : 'Property consultant');
const web = () => env().PUBLIC_WEB_URL.replace(/\/$/, '');

const businessContacts = (org: { phone: string | null; whatsapp: string | null; email: string | null }, settings: VisitingCardSettings) => ({
  phone: normalizeIndianPhone(settings.contactPhone || org.phone),
  whatsapp: normalizeIndianPhone(settings.contactWhatsApp || org.whatsapp),
  email: settings.contactEmail || org.email,
});

@ApiTags('card')
@Feature('visiting_card')
@Controller('public/card')
export class CardController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly listings: ListingsService,
    private readonly features: FeaturesService,
    private readonly propertyPhotos: PropertyPhotoService,
  ) {}

  private async load(slug: string, agentId?: string) {
    const org = await this.prisma.organization.findUnique({
      where: { slug },
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
        logoUrl: true,
        coverUrl: true,
        about: true,
        phone: true,
        whatsapp: true,
        email: true,
        address: true,
        website: true,
        reraNumber: true,
        experienceYears: true,
        verification: true,
        rating: true,
        reviewCount: true,
        visitingCard: true,
        localities: { select: { id: true, name: true, slug: true }, orderBy: { name: 'asc' }, take: 8 },
      },
    });
    if (!org || org.status !== 'ACTIVE') throw new NotFoundException('Card नहीं मिला');
    const firm = getSettings(org.visitingCard);
    const member = agentId
      ? await this.prisma.user.findFirst({
          where: { id: agentId, organizationId: org.id, deletedAt: null, status: 'ACTIVE', role: { in: ['BROKER_ADMIN', 'BROKER_AGENT', 'SUB_BROKER_ADMIN'] } },
          select: { id: true, name: true, avatarUrl: true, role: true, visitingCard: true },
        })
      : null;
    if (agentId && !member) throw new NotFoundException('Card नहीं मिला');
    const profile = member ? getSettings(member.visitingCard) : firm;
    if (!profile.enabled) throw new NotFoundException('Card is inactive');
    const contacts = businessContacts(org, firm);
    let locality = org.localities;
    if (profile.localityIds.length) {
      locality = await this.prisma.locality.findMany({
        where: { id: { in: profile.localityIds } },
        select: { id: true, slug: true, name: true },
        orderBy: { name: 'asc' },
      });
    }
    let website: string | null = null;
    if (org.website) {
      try {
        const value = new URL(org.website);
        if (['https:', 'http:'].includes(value.protocol) && !value.username && !value.password) website = value.href;
      } catch {
        website = null;
      }
    }
    const publicOrg = {
      name: firm.displayName || org.name,
      slug: org.slug,
      logoUrl: org.logoUrl,
      coverUrl: org.coverUrl,
      about: firm.about || org.about,
      ...contacts,
      address: org.address,
      website,
      reraNumber: org.reraNumber,
      experienceYears: org.experienceYears,
      verification: org.verification,
      rating: org.rating,
      reviewCount: org.reviewCount,
      localities: locality.map(({ id: _id, ...item }) => item),
    };
    const agent = member
      ? {
          id: member.id,
          name: profile.displayName || member.name,
          avatarUrl: member.avatarUrl,
          title: profile.title || titleFor(member.role),
          phone: normalizeIndianPhone(profile.contactPhone),
          whatsapp: normalizeIndianPhone(profile.contactWhatsApp),
          email: profile.contactEmail || null,
        }
      : null;
    return { orgId: org.id, org: publicOrg, agent, profile, url: web() + cardPath(org.slug, agent?.id) };
  }

  @Public()
  @Header('Cache-Control', 'no-store')
  @Get(':slug')
  async card(@Param('slug') slug: string, @Query('a') a?: string) {
    const { orgId, org, agent, profile, url } = await this.load(slug, a);
    const scope = this.listings.buildWhere({ orgId }, { publicOnly: true, rentalOnly: await this.features.rentalOnly() });
    const where = { AND: [scope, ...(agent ? [{ postedById: agent.id }] : [])] };
    const [items, liveCount] = await Promise.all([
      this.prisma.listing.findMany({ where, orderBy: { publishedAt: 'desc' }, take: 6, select: LISTING_CARD_SELECT }),
      this.prisma.listing.count({ where }),
    ]);
    return {
      org,
      agent,
      title: profile.title ?? null,
      about: profile.about ?? (agent ? null : org.about),
      specialties: profile.specialties,
      listings: items.map((item) => this.propertyPhotos.listing(item)),
      liveCount,
      url,
    };
  }

  @Public()
  @Header('Cache-Control', 'no-store')
  @Get(':slug/vcf')
  async vcf(@Param('slug') slug: string, @Query('a') a: string | undefined, @Res() res: Response) {
    const { org, agent, profile, url } = await this.load(slug, a);
    const phone = agent?.phone ?? org.phone ?? org.whatsapp;
    const whatsapp = agent?.whatsapp ?? org.whatsapp;
    const email = agent?.email ?? org.email;
    const title = agent?.title ?? profile.title;
    const lines = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `FN:${vcfEscape(agent?.name ?? org.name)}`,
      `ORG:${vcfEscape(org.name)}`,
      title ? `TITLE:${vcfEscape(title)}` : null,
      phone ? `TEL;TYPE=CELL:${phone}` : null,
      whatsapp && whatsapp !== phone ? `TEL;TYPE=WORK:${whatsapp}` : null,
      email ? `EMAIL:${vcfEscape(email)}` : null,
      org.address ? `ADR;TYPE=WORK:;;${vcfEscape(org.address)};Gurugram;Haryana;;India` : null,
      `URL:${vcfEscape(url)}`,
      org.reraNumber ? `NOTE:RERA ${vcfEscape(org.reraNumber)}` : null,
      'END:VCARD',
    ].filter(Boolean);
    const name = (agent?.name ?? org.name).replace(/[^\w-]+/g, '-').slice(0, 40) || 'contact';
    res.setHeader('Content-Type', 'text/vcard; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${name}.vcf"`);
    res.send(lines.join('\r\n') + '\r\n');
  }

  @Public()
  @Header('Cache-Control', 'no-store')
  @Get(':slug/qr')
  async qr(@Param('slug') slug: string, @Query('a') a: string | undefined, @Res() res: Response) {
    const { url } = await this.load(slug, a);
    const png = await QRCode.toBuffer(url, { width: 600, margin: 2, color: { dark: '#1e1b4b' } });
    res.type('image/png').send(png);
  }
}

@ApiTags('card')
@Feature('visiting_card')
@Roles('BROKER_ADMIN', 'BROKER_AGENT')
@Controller('broker/visiting-card')
export class BrokerCardController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get(':scope')
  async settings(@CurrentUser() user: RequestUser, @Param('scope') scope: 'me' | 'firm') {
    if (scope !== 'me' && scope !== 'firm') throw new NotFoundException();
    const orgId = requireOrg(user);
    const [org, member] = await Promise.all([
      this.prisma.organization.findFirstOrThrow({
        where: { id: orgId, status: 'ACTIVE' },
        select: { name: true, slug: true, phone: true, whatsapp: true, email: true, visitingCard: true },
      }),
      this.prisma.user.findFirstOrThrow({
        where: { id: user.id, organizationId: orgId, deletedAt: null, status: 'ACTIVE' },
        select: { name: true, role: true, visitingCard: true },
      }),
    ]);
    const suffix = scope === 'me' ? '?a=' + encodeURIComponent(user.id) : '';
    const api = env().PUBLIC_API_URL.replace(/\/$/, '') + '/api/public/card/' + encodeURIComponent(org.slug);
    return {
      scope,
      editable: scope === 'me' || (user.role === 'BROKER_ADMIN' && !user.delegatedActor && !user.rolePermissions),
      url: web() + cardPath(org.slug, scope === 'me' ? user.id : undefined),
      qrUrl: api + '/qr' + suffix,
      contactUrl: api + '/vcf' + suffix,
      profileName: scope === 'me' ? member.name : org.name,
      profileTitle: scope === 'me' ? titleFor(member.role) : '',
      publicFirmContacts: businessContacts(org, getSettings(org.visitingCard)),
      localities: await this.prisma.locality.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
      settings: getSettings(scope === 'me' ? member.visitingCard : org.visitingCard),
    };
  }

  @Put(':scope')
  async save(
    @CurrentUser() user: RequestUser,
    @Param('scope') scope: 'me' | 'firm',
    @Body(new ZodPipe(visitingCardSettingsSchema)) input: VisitingCardSettings,
  ) {
    const current = await this.settings(user, scope);
    if (!current.editable) throw new ForbiddenException('Full Broker Admin access is required to publish firm contact details');
    const localityIds = [...new Set(input.localityIds)];
    if (localityIds.some((id) => !current.localities.some((locality) => locality.id === id))) throw new NotFoundException('Locality not found');
    const settings = {
      ...input,
      localityIds,
      contactPhone: normalizeIndianPhone(input.contactPhone),
      contactWhatsApp: normalizeIndianPhone(input.contactWhatsApp),
      contactEmail: input.contactEmail?.trim().toLowerCase() || null,
    };
    const id = scope === 'me' ? user.id : requireOrg(user);
    if (scope === 'me') await this.prisma.user.update({ where: { id }, data: { visitingCard: settings } });
    else await this.prisma.organization.update({ where: { id }, data: { visitingCard: settings } });
    await this.audit.log(user, 'visiting_card.update', scope === 'me' ? 'User' : 'Organization', id, { enabled: settings.enabled });
    return { ...current, settings };
  }
}
