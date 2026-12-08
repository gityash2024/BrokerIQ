import { ROLE_PERMISSIONS_MARKER, roleModulePermissions, storedRolePermissions } from '@brokeriq/shared';
import {
  BadRequestException,
  ConflictException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import QRCode from 'qrcode';
import { Prisma } from '@prisma/client';
import {
  delegatedGrant,
  delegatedGrantSchema,
  delegableModules,
  brokerOnboardingSchema,
  inviteMemberSchema,
  kycSubmitSchema,
  normalizeIndianPhone,
  reviewSchema,
  type MicrositeShare,
} from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from '../auth/auth.service';
import { UsageService } from '../../core/usage/usage.service';
import { MailService } from '../../core/mail/mail.service';
import { AuditService } from '../../core/audit/audit.service';
import { KycService } from '../../core/media/kyc.service';
import { kycView } from '../../common/kyc-view';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { CurrentUser, Public, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { paged, randomToken, requireOrg, sha256 } from '../../common/utils';
import { LISTING_CARD_SELECT } from '../listings/listings.service';
import { env } from '../../config/env';
import { FeaturesService } from '../../core/features/features.service';
import { ModulesService } from '../../core/features/modules.service';
import { AccessService } from '../../core/access/access.service';
import { readBrokerTeam } from './team-query';
import { createExcelReport } from '../../common/excel';
import { renderPdf, pdfText, pdfTable } from '../../common/pdf';
import { generateCsv } from '../../common/csv';
import { activeFirmAgents, assignedDashboardAgentIds, assignmentDashboardSettingKey } from '../../common/assignment-dashboard';
import { hasAnotherActiveBrokerAdmin, releaseFirmAssignments } from '../../common/firm-membership';

const memberUpdateSchema = z
  .object({
    agentId: z.string().optional(),
    expectedUpdatedAt: z.string().datetime().optional(),
    name: z.string().trim().min(2).max(100).optional(),
    phone: z
      .string()
      .nullable()
      .optional()
      .refine((v) => !v || !!normalizeIndianPhone(v), 'Valid phone required'),
    role: z.enum(['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT']).optional(),
    delegatedPermissions: delegatedGrantSchema.optional(),
    assignmentDashboardAgentIds: z.array(z.string().min(1).max(100)).max(500).optional(),
    status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
    targets: z
      .object({
        monthlyDeals: z.number().nonnegative().optional(),
        monthlyRevenue: z.number().nonnegative().optional(),
        monthlyLeads: z.number().nonnegative().optional(),
        commissionPct: z.number().min(0).max(100).optional(),
      })
      .optional(),
  })
  .strict();

const PUBLIC_ORG_SELECT = {
  id: true,
  responseMinutes: true,
  name: true,
  slug: true,
  logoUrl: true,
  coverUrl: true,
  about: true,
  address: true,
  website: true,
  reraNumber: true,
  experienceYears: true,
  verification: true,
  rating: true,
  reviewCount: true,
  createdAt: true,
  localities: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.OrganizationSelect;

const meta = (req: any) => ({ ip: (req.headers['x-forwarded-for']?.split(',')[0] ?? req.ip)?.trim(), userAgent: req.headers['user-agent'] });

@ApiTags('brokers')
@Controller()
export class OrganizationsController {
  constructor(
    private readonly access: AccessService,
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly usage: UsageService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly features: FeaturesService,
    private readonly kyc: KycService,
    private readonly modules?: ModulesService,
  ) {}

  // ------------------------------------------------------------------ onboarding & profile
  /** Turns a USER into a broker firm owner (or updates the firm profile). Returns fresh tokens. */
  @Roles('USER', 'BROKER_ADMIN')
  @Post('broker/onboarding')
  async onboarding(@CurrentUser() user: RequestUser, @Body(new ZodPipe(brokerOnboardingSchema)) body: z.infer<typeof brokerOnboardingSchema>, @Req() req: any) {
    if (user.role === 'SUPER_ADMIN') throw new BadRequestException('Super Admin broker account नहीं बना सकता');
    if (user.role === 'BROKER_AGENT') throw new ForbiddenException('सिर्फ firm admin profile बदल सकता है');
    let orgId = user.orgId;
    if (!orgId) {
      const invite = await this.auth.brokerGate(body.inviteCode);
      orgId = (await this.auth.createBrokerOrg(user.id, body.firmName, undefined, invite)).id;
    }
    await this.prisma.organization.update({
      where: { id: orgId },
      data: {
        name: body.firmName,
        reraNumber: body.reraNumber,
        gstNumber: body.gstNumber,
        phone: normalizeIndianPhone(body.phone) ?? body.phone,
        whatsapp: body.whatsapp ? (normalizeIndianPhone(body.whatsapp) ?? body.whatsapp) : normalizeIndianPhone(body.phone),
        about: body.about,
        address: body.address,
        website: body.website || null,
        experienceYears: body.experienceYears,
        logoUrl: body.logoUrl,
        coverUrl: body.coverUrl,
        onboarded: true,
        localities: { set: body.localityIds.map((id: string) => ({ id })) },
      },
    });
    await this.audit.log({ ...user, orgId }, 'broker.onboarding', 'Organization', orgId);
    const fresh = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, include: { organization: true } });
    return this.auth.issue(fresh, meta(req), req.sessionId);
  }

  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Header('Cache-Control', 'private, no-store')
  @Get('broker/profile')
  async profile(@CurrentUser() user: RequestUser) {
    const orgId = requireOrg(user);
    if (user.role === 'BROKER_AGENT') {
      return this.prisma.organization.findUniqueOrThrow({
        where: { id: orgId },
        select: { ...PUBLIC_ORG_SELECT, status: true, onboarded: true, phone: true, whatsapp: true, businessHours: true },
      });
    }
    const org = await this.prisma.organization.findUniqueOrThrow({
      where: { id: orgId },
      include: { localities: { select: { id: true, name: true, slug: true } }, subscription: { include: { plan: true } } },
    });
    const usage = await this.usage.limits(org.id);
    const [agents, activeListings, leadsThisMonth, aiThisMonth] = await Promise.all([
      this.prisma.user.count({ where: { organizationId: org.id, status: 'ACTIVE' } }),
      this.prisma.listing.count({ where: { organizationId: org.id, status: { in: ['ACTIVE', 'PENDING_REVIEW'] }, deletedAt: null } }),
      this.usage.count(org.id, 'leads'),
      this.usage.count(org.id, 'ai'),
    ]);
    return {
      ...org,
      webhookKey: user.role === 'BROKER_ADMIN' ? org.webhookKey : undefined,
      plan: usage,
      usage: { agents, activeListings, leadsThisMonth, aiThisMonth },
    };
  }

  @Roles('BROKER_ADMIN')
  @Header('Cache-Control', 'private, no-store')
  @Get('broker/profile/microsite-qr')
  async micrositeQr(@CurrentUser() user: RequestUser): Promise<MicrositeShare> {
    if (user.role !== 'BROKER_ADMIN') throw new ForbiddenException('Broker Admin access required');
    const org = await this.prisma.organization.findFirst({ where: { id: requireOrg(user), status: 'ACTIVE' }, select: { slug: true } });
    if (!org) throw new NotFoundException('Broker firm unavailable');
    const target = new URL(`/brokers/${encodeURIComponent(org.slug)}`, env().PUBLIC_WEB_URL);
    target.searchParams.set('via', 'qr');
    const url = target.toString();
    const qrPngDataUrl = await QRCode.toDataURL(url, { width: 512, margin: 4 });
    return { url, qrPngDataUrl };
  }

  @Roles('BROKER_ADMIN')
  @Post('broker/webhook-key/rotate')
  async rotateWebhookKey(@CurrentUser() user: RequestUser) {
    const org = await this.prisma.organization.update({ where: { id: requireOrg(user) }, data: { webhookKey: randomToken(18) } });
    await this.audit.log(user, 'broker.webhook_key.rotate', 'Organization', org.id);
    return { webhookKey: org.webhookKey };
  }

  @Roles('BROKER_ADMIN')
  @Patch('broker/business-hours')
  async businessHours(@CurrentUser() user: RequestUser, @Body() body: { start?: string; end?: string; days?: number[]; enabled?: boolean }) {
    const value = { enabled: body.enabled ?? true, start: body.start ?? '09:00', end: body.end ?? '20:00', days: body.days ?? [1, 2, 3, 4, 5, 6] };
    await this.prisma.organization.update({ where: { id: requireOrg(user) }, data: { businessHours: value } });
    return value;
  }

  // ------------------------------------------------------------------ team
  @Roles('BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN')
  @Get('broker/team')
  async team(
    @CurrentUser() user: RequestUser,
    @Query('orgId') orgId?: string,
    @Query('role') role?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('agentId') agentId?: string,
    @Query('datePreset') datePreset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('includeOwners') includeOwners?: string,
  ) {
    const effectiveOrgId = user.role === 'SUPER_ADMIN' ? orgId : undefined;
    return readBrokerTeam(this.prisma, user, false, effectiveOrgId, {
      includeOwners: includeOwners === 'true',
      role,
      status,
      search,
      agentId,
      datePreset,
      from,
      to,
    });
  }

  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Get('broker/team/export')
  async exportTeam(
    @CurrentUser() user: RequestUser,
    @Query('format') format = 'csv',
    @Query('orgId') orgId?: string,
    @Query('role') role?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('agentId') agentId?: string,
    @Query('datePreset') datePreset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('ids') ids?: string,
    @Res() res?: any,
  ) {
    const effectiveOrgId = user.role === 'SUPER_ADMIN' ? orgId : undefined;
    const teamData = await readBrokerTeam(this.prisma, user, false, effectiveOrgId, {
      role,
      status,
      search,
      agentId,
      datePreset,
      from,
      to,
      ids,
    });

    const filename = `team-export-${new Date().toISOString().slice(0, 10)}`;
    const normalized = (format || 'csv').toLowerCase();

    if (normalized === 'xlsx') {
      const buffer = await createExcelReport({
        sheetName: 'Team Members',
        title: 'BrokerIQ — Team Roster & Performance Report',
        metadata: { Role: role || 'ALL', Status: status || 'ALL', Date: datePreset || 'ALL' },
        columns: [
          { header: 'Agent ID', key: 'id', width: 26 },
          { header: 'Name', key: 'name', width: 22 },
          { header: 'Email', key: 'email', width: 26 },
          { header: 'Phone', key: 'phone', width: 16 },
          { header: 'Role', key: 'role', width: 16 },
          { header: 'Status', key: 'status', width: 14 },
          { header: 'KYC Status', key: 'kycStatus', width: 14 },
          { header: 'Deals Target', key: 'targetDeals', width: 14, type: 'number' },
          { header: 'Deals Won', key: 'dealsWon', width: 14, type: 'number' },
          { header: 'Fulfillment %', key: 'fulfillmentPct', width: 14, type: 'percentage' },
          { header: 'Open Leads', key: 'openLeads', width: 14, type: 'number' },
          { header: 'Won (30d)', key: 'won30d', width: 14, type: 'number' },
          { header: 'Joined Date', key: 'createdAt', width: 20, type: 'date' },
        ],
        data: teamData.members.map((m) => ({
          id: m.id,
          name: m.name,
          email: m.email ?? '—',
          phone: m.phone ?? '—',
          role: m.role,
          status: m.status,
          kycStatus: m.kycStatus,
          targetDeals: m.targets?.monthlyDeals ?? 0,
          dealsWon: m.fulfillment?.dealsWonMonth ?? m.stats?.won30d ?? 0,
          fulfillmentPct: m.fulfillment?.dealsPercent ?? 0,
          openLeads: m.stats?.openLeads ?? 0,
          won30d: m.stats?.won30d ?? 0,
          createdAt: m.createdAt,
        })),
        totals: {
          name: 'Total / Averages',
          dealsWon: teamData.members.reduce((s, m) => s + (m.fulfillment?.dealsWonMonth ?? m.stats?.won30d ?? 0), 0),
          openLeads: teamData.members.reduce((s, m) => s + (m.stats?.openLeads ?? 0), 0),
        },
      });

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}.xlsx"`);
      return res.send(buffer);
    }

    if (normalized === 'pdf') {
      const buffer = await renderPdf(
        (doc) => {
          doc.font('B').fontSize(16).fillColor('#0f172a').text('BrokerIQ — Team Roster & Performance Report');
          doc.moveDown(0.3);
          doc.font('R').fontSize(9).fillColor('#64748b');
          const istTime = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
          doc.text(`Generated: ${istTime} (IST)   |   Role: ${role || 'ALL'}   |   Total Agents: ${teamData.members.length}`);
          doc.moveDown(0.8);

          const headers = ['#', 'Agent Name', 'Email / Phone', 'Role', 'Status', 'KYC', 'Target / Won', 'Open Leads', 'Joined'];
          const weights = [0.7, 3.2, 3.5, 2.2, 1.8, 1.8, 2.5, 1.8, 2.2];
          const rows = teamData.members.map((m, i) => [
            String(i + 1),
            pdfText(m.name),
            pdfText(`${m.email || '—'}\n${m.phone || '—'}`),
            pdfText(m.role),
            pdfText(m.status),
            pdfText(m.kycStatus),
            `${m.targets?.monthlyDeals ?? 0} / ${m.fulfillment?.dealsWonMonth ?? m.stats?.won30d ?? 0}`,
            String(m.stats?.openLeads ?? 0),
            m.createdAt ? new Date(m.createdAt).toISOString().slice(0, 10) : '—',
          ]);

          pdfTable(doc, headers, rows, weights);

          const active = teamData.members.filter((m) => m.status === 'ACTIVE').length;
          const verifiedKyc = teamData.members.filter((m) => m.kycStatus === 'VERIFIED').length;
          const totalDeals = teamData.members.reduce((sum, m) => sum + (m.fulfillment?.dealsWonMonth ?? m.stats?.won30d ?? 0), 0);
          const totalOpenLeads = teamData.members.reduce((sum, m) => sum + (m.stats?.openLeads ?? 0), 0);

          doc.moveDown(0.5);
          doc.font('B').fontSize(9).fillColor('#1e293b');
          doc.text(
            `Summary: Active Agents: ${active} / ${teamData.members.length}   |   KYC Verified: ${verifiedKyc}   |   Total Won Deals: ${totalDeals}   |   Total Open Leads: ${totalOpenLeads}`,
          );
        },
        { layout: 'landscape', size: 'A4', margin: 36 },
      );

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);
      return res.send(buffer);
    }

    // Default CSV
    const csvContent = generateCsv(
      ['ID', 'Name', 'Email', 'Phone', 'Role', 'Status', 'KYC Status', 'Deals Target', 'Deals Won', 'Fulfillment %', 'Open Leads', 'Won 30d', 'Joined Date'],
      teamData.members.map((m) => [
        m.id,
        m.name,
        m.email ?? '',
        m.phone ?? '',
        m.role,
        m.status,
        m.kycStatus,
        m.targets?.monthlyDeals ?? 0,
        m.fulfillment?.dealsWonMonth ?? m.stats?.won30d ?? 0,
        m.fulfillment?.dealsPercent ?? 0,
        m.stats?.openLeads ?? 0,
        m.stats?.won30d ?? 0,
        m.createdAt ? new Date(m.createdAt).toISOString() : '',
      ]),
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}.csv"`);
    return res.send(csvContent);
  }

  @Roles('BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN')
  @Post('broker/team/agent-location')
  async reportLocation(
    @CurrentUser() user: RequestUser,
    @Body(
      new ZodPipe(
        z.object({
          latitude: z.number().min(-90).max(90),
          longitude: z.number().min(-180).max(180),
          accuracy: z.number().optional().nullable(),
          source: z.string().max(50).optional(),
        }),
      ),
    )
    body: { latitude: number; longitude: number; accuracy?: number | null; source?: string },
  ) {
    const activeShift = await this.prisma.agentShift.findFirst({ where: { userId: user.id, organizationId: requireOrg(user), status: 'ACTIVE' } });
    if (!activeShift) throw new ForbiddenException('Location is accepted only during an active shift');
    const loc = await this.prisma.userLocation.create({
      data: {
        userId: user.id,
        latitude: body.latitude,
        longitude: body.longitude,
        accuracy: body.accuracy ?? null,
        source: body.source || 'APP',
        capturedAt: new Date(),
      },
    });
    return { ok: true, locationId: loc.id, capturedAt: loc.capturedAt };
  }

  @Roles('BROKER_ADMIN')
  @Post('broker/team/invite')
  async invite(@CurrentUser() user: RequestUser, @Body(new ZodPipe(inviteMemberSchema)) body: z.infer<typeof inviteMemberSchema>) {
    if (user.rolePermissions) throw new ForbiddenException('Full Broker Admin access is required to invite members');
    const delegated = await this.validateDelegation(user, body.role, body.delegatedPermissions);
    const restricted = body.rolePermissions === undefined ? [] : await this.validateRolePermissions(body.role, body.rolePermissions);
    const grants = [...delegated, ...restricted];
    const orgId = requireOrg(user);
    const token = randomToken(24);
    const invite = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${orgId + ':membership'}))`;
      const actor = await tx.user.findFirst({
        where: { id: user.id, organizationId: orgId, role: 'BROKER_ADMIN', status: 'ACTIVE', deletedAt: null },
        select: { delegatedPermissions: true },
      });
      if (!actor || actor.delegatedPermissions.includes(ROLE_PERMISSIONS_MARKER))
        throw new ForbiddenException('Full Broker Admin access is required to invite members');
      const existing = await tx.user.findFirst({ where: { email: body.email, deletedAt: null, role: { not: 'SUPER_ADMIN' } } });
      if (existing?.organizationId) throw new BadRequestException('यह user पहले से किसी broker team में है');
      const now = new Date();
      const active = { organizationId: orgId, acceptedAt: null, expiresAt: { gt: now } };
      if (body.role !== 'PROPERTY_OWNER') {
        const [members, pending] = await Promise.all([
          tx.user.count({ where: { organizationId: orgId, status: 'ACTIVE', role: { not: 'PROPERTY_OWNER' } } }),
          tx.invite.count({ where: { ...active, email: { not: body.email }, role: { not: 'PROPERTY_OWNER' } } }),
        ]);
        await this.usage.assert(orgId, 'agents', members + pending);
      }
      // Resending rotates the grant, so a previous link cannot apply an older role.
      await tx.invite.updateMany({ where: { ...active, email: body.email }, data: { expiresAt: now } });
      return tx.invite.create({
        data: {
          organizationId: orgId,
          email: body.email,
          name: body.name,
          role: body.role,
          delegatedPermissions: grants,
          tokenHash: sha256(token),
          expiresAt: new Date(now.getTime() + 7 * 86400_000),
          invitedById: user.id,
        },
      });
    });
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    const inviter = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    const link = `${env().PUBLIC_WEB_URL}/invite/${token}`;
    const emailed = await this.mail.trySendTemplate('team.invite', body.email, { name: body.name, inviter: inviter.name, orgName: org.name, link });
    await this.audit.log(user, 'team.invite', 'Invite', invite.id, { email: body.email });
    return { id: invite.id, link, emailed };
  }

  @Roles('BROKER_ADMIN')
  @Delete('broker/team/invites/:id')
  async cancelInvite(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    await this.prisma.invite.deleteMany({ where: { id, organizationId: requireOrg(user), acceptedAt: null } });
    return { ok: true };
  }

  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Patch('broker/team/targets')
  async updateTargets(
    @CurrentUser() user: RequestUser,
    @Body(
      new ZodPipe(
        z.object({
          agentId: z.string().min(1),
          targets: z.object({
            monthlyDeals: z.number().nonnegative().optional(),
            monthlyRevenue: z.number().nonnegative().optional(),
            monthlyLeads: z.number().nonnegative().optional(),
            commissionPct: z.number().min(0).max(100).optional(),
          }),
        }),
      ),
    )
    body: {
      agentId: string;
      targets: {
        monthlyDeals?: number;
        monthlyRevenue?: number;
        monthlyLeads?: number;
        commissionPct?: number;
      };
    },
  ) {
    return this.updateMember(user, body.agentId, { targets: body.targets });
  }

  @Roles('BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN')
  @Get('broker/team/:userId')
  async getMember(@CurrentUser() user: RequestUser, @Param('userId') userId: string) {
    const member = await this.prisma.user.findFirst({
      where: {
        id: userId,
        deletedAt: null,
        role: { in: ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT', 'PROPERTY_OWNER'] },
        organizationId: { not: null },
      },
      select: { id: true, organizationId: true, organization: { select: { id: true, name: true, status: true } } },
    });
    if (!member) throw new NotFoundException('Member not found');
    if ((user.role === 'BROKER_AGENT' && member.id !== user.id) || (user.role !== 'SUPER_ADMIN' && member.organizationId !== user.orgId))
      throw new ForbiddenException();
    const result = await readBrokerTeam(this.prisma, user, false, member.organizationId!, { agentId: member.id, includeOwners: true });
    const detail = result.members.find((row) => row.id === member.id);
    if (!detail) throw new NotFoundException('Member not found');
    return { member: { ...detail, organization: member.organization }, kyc: detail.kycDocuments };
  }

  @Roles('BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN')
  @Get('broker/team/members/:userId')
  async getMemberAlias(@CurrentUser() user: RequestUser, @Param('userId') userId: string) {
    return this.getMember(user, userId);
  }

  @Roles('BROKER_ADMIN')
  @Get('broker/team/:userId/assignment-dashboard')
  async assignmentDashboardSelection(@CurrentUser() user: RequestUser, @Param('userId') memberId: string) {
    if (user.role !== 'BROKER_ADMIN' || user.delegatedActor) throw new ForbiddenException('Only the firm Broker Admin can select agents');
    const organizationId = requireOrg(user);
    const member = await this.prisma.user.findFirst({
      where: { id: memberId, organizationId, role: { in: ['BROKER_AGENT', 'SUB_BROKER_ADMIN'] }, deletedAt: null },
      select: { id: true },
    });
    if (!member) throw new NotFoundException('Member not found');
    const [selected, agents] = await Promise.all([
      assignedDashboardAgentIds(this.prisma, organizationId, member.id),
      this.prisma.user.findMany({
        where: { ...activeFirmAgents(organizationId), id: { not: member.id } },
        select: { id: true, name: true, email: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const eligible = new Set(agents.map(({ id }) => id));
    return { selectedAgentIds: selected.filter((id) => eligible.has(id)), agents };
  }

  private async validateRolePermissions(role: string, permissions: string[]) {
    if (!['BROKER_ADMIN', 'BROKER_AGENT'].includes(role)) throw new BadRequestException('Use the permissions editor for the selected role');
    const allowed = new Set(
      roleModulePermissions(await this.modules?.all(), role).flatMap(({ key, actions }) => actions.map((action) => delegatedGrant(key, action))),
    );
    const grants = [...new Set(permissions)];
    if (grants.some((grant) => !allowed.has(grant))) throw new ForbiddenException('Module action is unavailable for this role');
    return grants.length === allowed.size ? [] : [ROLE_PERMISSIONS_MARKER, ...grants];
  }

  @Roles('BROKER_ADMIN')
  @Patch('broker/team/members/:userId/module-access')
  async updateRolePermissions(
    @CurrentUser() user: RequestUser,
    @Param('userId') userId: string,
    @Body(new ZodPipe(z.object({ rolePermissions: delegatedGrantSchema, expectedUpdatedAt: z.iso.datetime({ offset: true }) }).strict()))
    input: { rolePermissions: string[]; expectedUpdatedAt: string },
  ) {
    if (user.role !== 'BROKER_ADMIN' || user.delegatedActor || user.rolePermissions || user.id === userId)
      throw new ForbiddenException('Only another full firm Broker Admin can change these permissions');
    const organizationId = requireOrg(user);
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId + ':membership'}))`;
      const actor = await tx.user.findFirst({
        where: { id: user.id, organizationId, role: 'BROKER_ADMIN', status: 'ACTIVE', deletedAt: null },
        select: { delegatedPermissions: true },
      });
      if (!actor || actor.delegatedPermissions.includes(ROLE_PERMISSIONS_MARKER)) throw new ForbiddenException('Firm membership changed');
      const member = await tx.user.findFirst({ where: { id: userId, organizationId, role: { in: ['BROKER_ADMIN', 'BROKER_AGENT'] }, deletedAt: null } });
      if (!member) throw new NotFoundException('Firm member not found');
      if (member.updatedAt.toISOString() !== input.expectedUpdatedAt) throw new ConflictException('Member changed. Reload permissions.');
      const grants = await this.validateRolePermissions(member.role, input.rolePermissions);
      const effective = storedRolePermissions(member.role, grants);
      const updated = await tx.user.update({
        where: { id: member.id },
        data: {
          delegatedPermissions: grants,
          ...(member.role === 'BROKER_AGENT' ? { agentChatEnabled: input.rolePermissions.includes('inbox:view') } : {}),
        },
        select: { updatedAt: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          organizationId,
          entity: 'User',
          entityId: member.id,
          action: 'team.module_access',
          meta: { role: member.role, rolePermissions: effective ?? null },
        },
      });
      return { ...updated, rolePermissions: effective, fullAdmin: member.role === 'BROKER_ADMIN' && !effective };
    });
    const { fullAdmin, ...access } = result;
    this.auth.notifyRolePermissions(userId, organizationId, fullAdmin);
    return access;
  }

  private async validateDelegation(user: RequestUser, role: string, permissions?: string[], existingAgentPromotion = false) {
    if (role !== 'SUB_BROKER_ADMIN') {
      if (permissions?.length) throw new BadRequestException('Permissions require a Sub-Broker Admin role');
      return [];
    }
    if (user.role !== 'BROKER_ADMIN' && !(user.role === 'SUPER_ADMIN' && existingAgentPromotion))
      throw new ForbiddenException('Only the firm Broker Admin can manage delegated permissions');
    if (!permissions) throw new BadRequestException('Choose permissions explicitly');
    const allowed = new Set(
      delegableModules(await this.modules?.all()).flatMap((module) => module.actions.map((action) => delegatedGrant(module.key, action))),
    );
    if (permissions.some((grant) => !allowed.has(grant))) throw new ForbiddenException('Module is unavailable for delegation');
    return [...new Set(permissions)];
  }

  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Patch('broker/team/:userId')
  async updateMember(
    @CurrentUser() user: RequestUser,
    @Param('userId') paramUserId: string,
    @Body(new ZodPipe(memberUpdateSchema))
    body: {
      agentId?: string;
      expectedUpdatedAt?: string;
      name?: string;
      phone?: string | null;
      role?: 'BROKER_ADMIN' | 'SUB_BROKER_ADMIN' | 'BROKER_AGENT';
      delegatedPermissions?: string[];
      assignmentDashboardAgentIds?: string[];
      status?: 'ACTIVE' | 'SUSPENDED';
      targets?: {
        monthlyDeals?: number;
        monthlyRevenue?: number;
        monthlyLeads?: number;
        commissionPct?: number;
      };
    },
  ) {
    if (user.rolePermissions && (body.role || body.status || body.delegatedPermissions || body.assignmentDashboardAgentIds))
      throw new ForbiddenException('Full Broker Admin access is required to manage authorization');
    const userId = paramUserId === 'targets' && body.agentId ? body.agentId : paramUserId;
    const isSuper = user.role === 'SUPER_ADMIN';
    const member = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!member) throw new NotFoundException('Member not found');
    if (!isSuper && member.organizationId !== user.orgId) throw new NotFoundException('Member not found');

    if (member.role === 'PROPERTY_OWNER' && (body.role || body.targets || body.delegatedPermissions))
      throw new ForbiddenException('Property owners cannot be converted to team roles');
    if ((body.role || body.status) && userId === user.id) {
      throw new BadRequestException('अपना role/status खुद नहीं बदल सकते');
    }

    if (
      (body.role === 'SUB_BROKER_ADMIN' || body.delegatedPermissions !== undefined) &&
      (!['BROKER_AGENT', 'SUB_BROKER_ADMIN'].includes(member.role) || userId === user.id)
    )
      throw new ForbiddenException('Only another agent or sub-broker admin can receive these permissions');
    const grants =
      body.role || body.delegatedPermissions !== undefined
        ? await this.validateDelegation(
            user,
            body.role ?? member.role,
            body.delegatedPermissions,
            body.role === 'SUB_BROKER_ADMIN' && member.role === 'BROKER_AGENT' && !!member.organizationId,
          )
        : undefined;
    const orgId = member.organizationId || user.orgId;

    const dashboardAgentIds = body.assignmentDashboardAgentIds && [...new Set(body.assignmentDashboardAgentIds)];
    if (dashboardAgentIds && (user.role !== 'BROKER_ADMIN' || user.delegatedActor || (body.role ?? member.role) !== 'SUB_BROKER_ADMIN'))
      throw new ForbiddenException('Only the firm Broker Admin can select agents for a Sub-Broker Admin');

    const userUpdateData: Prisma.UserUpdateInput = {};
    if (body.name !== undefined) userUpdateData.name = body.name.trim();
    if (body.phone !== undefined) userUpdateData.phone = body.phone ? normalizeIndianPhone(body.phone) : null;

    const { updated, revokeSessions } = await this.prisma.$transaction(async (tx) => {
      if (!orgId || !['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT', 'PROPERTY_OWNER'].includes(member.role))
        throw new NotFoundException('Firm member not found');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${orgId + ':membership'}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId + ':sessions'}))`;
      const latest = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (latest.organizationId !== member.organizationId || latest.role !== member.role)
        throw new ForbiddenException('Membership changed. Reload this member.');
      if (body.expectedUpdatedAt && latest.updatedAt.toISOString() !== body.expectedUpdatedAt)
        throw new ConflictException('Member changed. Reload and review before saving.');
      if (
        latest.role === 'BROKER_ADMIN' &&
        latest.status === 'ACTIVE' &&
        ((body.role && body.role !== 'BROKER_ADMIN') || (body.status && body.status !== 'ACTIVE'))
      ) {
        if (!(await hasAnotherActiveBrokerAdmin(tx, orgId, userId))) throw new BadRequestException('Firm must retain at least one active Broker Admin');
      }
      const dashboardSetting = { organizationId: orgId, key: assignmentDashboardSettingKey(userId) };
      if (dashboardAgentIds) {
        const eligible = await tx.user.count({
          where: {
            ...activeFirmAgents(orgId),
            id: { in: dashboardAgentIds, not: userId },
          },
        });
        if (eligible !== dashboardAgentIds.length) throw new BadRequestException('Select active agents from this firm');
        await tx.orgSetting.upsert({
          where: { organizationId_key: dashboardSetting },
          create: { ...dashboardSetting, value: dashboardAgentIds },
          update: { value: dashboardAgentIds },
        });
        userUpdateData.updatedAt = new Date();
      } else if (body.role && body.role !== 'SUB_BROKER_ADMIN' && latest.role === 'SUB_BROKER_ADMIN') {
        await tx.orgSetting.deleteMany({ where: dashboardSetting });
      }
      if (body.targets) {
        userUpdateData.updatedAt = new Date();
        const setting = await tx.orgSetting.findUnique({ where: { organizationId_key: { organizationId: orgId, key: 'agent_targets' } } });
        const current = (setting?.value as Record<string, any>) || {};
        current[userId] = { ...(current[userId] || {}), ...body.targets };
        await tx.orgSetting.upsert({
          where: { organizationId_key: { organizationId: orgId, key: 'agent_targets' } },
          create: { organizationId: orgId, key: 'agent_targets', value: current },
          update: { value: current },
        });
      }
      const roleChanged = body.role !== undefined && body.role !== latest.role;
      const grantsChanged =
        grants !== undefined && (grants.length !== latest.delegatedPermissions.length || grants.some((grant) => !latest.delegatedPermissions.includes(grant)));
      const statusChanged = body.status !== undefined && body.status !== latest.status;
      if (roleChanged) userUpdateData.role = body.role;
      if (grantsChanged) userUpdateData.delegatedPermissions = grants;
      if (statusChanged) userUpdateData.status = body.status;
      const revokeSessions = roleChanged || grantsChanged || (statusChanged && body.status === 'SUSPENDED');
      if (revokeSessions) {
        userUpdateData.sessionVersion = { increment: 1 };
        await tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      const updated = Object.keys(userUpdateData).length ? await tx.user.update({ where: { id: userId }, data: userUpdateData }) : latest;
      return { updated, revokeSessions };
    });
    if (revokeSessions) this.auth.disconnectUserSessions(userId);

    await this.audit.log(user, 'team.update', 'User', userId, body);
    return {
      id: updated.id,
      name: updated.name,
      phone: updated.phone,
      role: updated.role,
      status: updated.status,
      targets: body.targets,
      updatedAt: updated.updatedAt,
    };
  }

  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Patch('broker/team/members/:userId')
  async updateMemberAlias(
    @CurrentUser() user: RequestUser,
    @Param('userId') paramUserId: string,
    @Body(new ZodPipe(memberUpdateSchema)) body: z.infer<typeof memberUpdateSchema>,
  ) {
    return this.updateMember(user, paramUserId, body);
  }

  @Roles('BROKER_ADMIN')
  @Patch('broker/team/members/:userId/chat-access')
  async updateAgentChatAccess(
    @CurrentUser() user: RequestUser,
    @Param('userId') userId: string,
    @Body(new ZodPipe(z.object({ enabled: z.boolean() }).strict())) { enabled }: { enabled: boolean },
  ) {
    if (user.role !== 'BROKER_ADMIN' || user.delegatedActor || user.rolePermissions)
      throw new ForbiddenException('Only the firm Broker Admin can change agent Chat access');
    const organizationId = requireOrg(user);
    const access = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId + ':membership'}))`;
      const admin = await tx.user.count({ where: { id: user.id, organizationId, role: 'BROKER_ADMIN', status: 'ACTIVE', deletedAt: null } });
      if (!admin) throw new ForbiddenException('Only the firm Broker Admin can change agent Chat access');
      const agent = await tx.user.findFirst({
        where: { id: userId, organizationId, role: 'BROKER_AGENT', deletedAt: null },
        select: { delegatedPermissions: true, agentChatEnabled: true, updatedAt: true },
      });
      if (!agent) throw new NotFoundException('Agent not found in this firm');
      const grants = storedRolePermissions('BROKER_AGENT', agent.delegatedPermissions);
      const allowed = grants?.includes('inbox:view');
      if (agent.agentChatEnabled === enabled && (!grants || allowed === enabled))
        return { changed: false, previousUpdatedAt: agent.updatedAt, updatedAt: agent.updatedAt };
      const updated = await tx.user.update({
        where: { id: userId },
        data: {
          agentChatEnabled: enabled,
          ...(grants
            ? { delegatedPermissions: [ROLE_PERMISSIONS_MARKER, ...grants.filter((grant) => grant !== 'inbox:view'), ...(enabled ? ['inbox:view'] : [])] }
            : {}),
        },
        select: { updatedAt: true },
      });
      await tx.auditLog.create({
        data: { actorId: user.id, actorRole: user.role, organizationId, action: 'team.agent_chat_access', entity: 'User', entityId: userId, meta: { enabled } },
      });
      return { changed: true, previousUpdatedAt: agent.updatedAt, updatedAt: updated.updatedAt };
    });
    if (access.changed) {
      this.auth.notifyAgentChatAccess(userId);
      this.auth.notifyRolePermissions(userId);
    }
    return { enabled, previousUpdatedAt: access.previousUpdatedAt, updatedAt: access.updatedAt };
  }

  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Delete('broker/team/:userId')
  async removeMember(@CurrentUser() user: RequestUser, @Param('userId') userId: string) {
    const isSuper = user.role === 'SUPER_ADMIN';
    const member = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!member) throw new NotFoundException();
    if (!isSuper && member.organizationId !== user.orgId) throw new NotFoundException('Member not found');
    if (userId === user.id) throw new BadRequestException('खुद को remove नहीं कर सकते');

    await this.prisma.$transaction(async (tx) => {
      if (!member.organizationId || !['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT', 'PROPERTY_OWNER'].includes(member.role))
        throw new NotFoundException('Firm member not found');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${member.organizationId + ':membership'}))`;
      const latest = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (latest.organizationId !== member.organizationId) throw new ForbiddenException('Membership changed. Reload this member.');
      if (latest.role === 'BROKER_ADMIN' && latest.status === 'ACTIVE' && !(await hasAnotherActiveBrokerAdmin(tx, member.organizationId, userId)))
        throw new BadRequestException('Firm must retain at least one active Broker Admin');
      await releaseFirmAssignments(tx, member.organizationId, userId);
      await tx.orgSetting.deleteMany({ where: { organizationId: member.organizationId, key: assignmentDashboardSettingKey(userId) } });
      await tx.user.update({
        where: { id: userId },
        data: { organizationId: null, role: 'USER', agentChatEnabled: true, delegatedPermissions: [], sessionVersion: { increment: 1 } },
      });
    });
    await this.auth.revokeAll(userId);
    await this.audit.log(user, 'team.remove', 'User', userId);
    return { ok: true };
  }

  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Delete('broker/team/members/:userId')
  async removeMemberAlias(@CurrentUser() user: RequestUser, @Param('userId') userId: string) {
    return this.removeMember(user, userId);
  }

  @Public()
  @Get('invites/:token')
  async invitePreview(@Param('token') token: string) {
    const inv = await this.prisma.invite.findUnique({
      where: { tokenHash: sha256(token) },
      include: { organization: { select: { name: true, logoUrl: true } } },
    });
    if (!inv || inv.acceptedAt || inv.expiresAt <= new Date()) throw new NotFoundException('Invite expire हो गया है');
    return { email: inv.email, name: inv.name, role: inv.role, organization: inv.organization };
  }

  @Post('invites/:token/accept')
  async acceptInvite(@CurrentUser() user: RequestUser, @Param('token') token: string, @Req() req: any) {
    const inv = await this.prisma.$transaction(async (tx) => {
      const tokenHash = sha256(token);
      await tx.$queryRaw`SELECT id FROM "Invite" WHERE "tokenHash" = ${tokenHash} FOR UPDATE`;
      const invitation = await tx.invite.findUnique({ where: { tokenHash } });
      if (!invitation || invitation.acceptedAt || invitation.expiresAt <= new Date()) throw new NotFoundException('Invite expire हो गया है');
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`;
      const member = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
      if (member.status !== 'ACTIVE' || member.deletedAt) throw new ForbiddenException('Account no longer active');
      if (invitation.email.toLowerCase() !== member.email.toLowerCase()) throw new ForbiddenException('Log in with the invited email address');
      if (!['USER', 'BROKER_ADMIN', 'BROKER_AGENT'].includes(member.role)) throw new ForbiddenException('Platform staff cannot join a broker firm');
      if (member.organizationId) throw new BadRequestException('आप पहले से एक broker team में हैं');
      if (invitation.role === 'SUB_BROKER_ADMIN' || invitation.role === 'PROPERTY_OWNER') {
        const inviter =
          invitation.invitedById &&
          (await tx.user.findFirst({
            where: { id: invitation.invitedById, role: 'BROKER_ADMIN', status: 'ACTIVE', deletedAt: null, organizationId: invitation.organizationId },
          }));
        if (!inviter) throw new ForbiddenException('The invitation must be renewed by the firm Broker Admin');
      }
      const firm = await tx.organization.findUniqueOrThrow({ where: { id: invitation.organizationId } });
      if (firm.status !== 'ACTIVE') throw new ForbiddenException('Firm is not active');
      await tx.user.update({
        where: { id: user.id },
        data: {
          organizationId: invitation.organizationId,
          role: invitation.role,
          agentChatEnabled: !storedRolePermissions(invitation.role, invitation.delegatedPermissions) || invitation.delegatedPermissions.includes('inbox:view'),
          delegatedPermissions: invitation.delegatedPermissions,
          emailVerified: true,
        },
      });
      await tx.invite.update({ where: { id: invitation.id }, data: { acceptedAt: new Date() } });
      return invitation;
    });
    await this.auth.revokeAll(user.id);
    await this.notifications.notifyOrg(
      inv.organizationId,
      { kind: 'SYSTEM', title: `${inv.name} team में शामिल हुए`, link: '/broker/team' },
      { adminsOnly: true },
    );
    const fresh = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, include: { organization: true } });
    return this.auth.issue(fresh, meta(req));
  }

  // ------------------------------------------------------------------ public directory & microsite
  @Public()
  @Get('brokers')
  async directory(@Query() q: { q?: string; locality?: string; verified?: string; page?: string; sort?: string }) {
    const page = Math.max(1, Number(q.page) || 1);
    const where: Prisma.OrganizationWhereInput = {
      status: 'ACTIVE',
      onboarded: true,
      ...(q.verified === 'true' ? { verification: 'VERIFIED' } : {}),
      ...(q.locality ? { localities: { some: { slug: q.locality } } } : {}),
      ...(q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.organization.findMany({
        where,
        orderBy:
          q.sort === 'top'
            ? [{ rankScore: 'desc' }, { verification: 'desc' }, { rating: 'desc' }]
            : [{ verification: 'desc' }, { rankScore: 'desc' }, { rating: 'desc' }, { reviewCount: 'desc' }, { createdAt: 'asc' }],
        skip: (page - 1) * 24,
        take: 24,
        select: { ...PUBLIC_ORG_SELECT, _count: { select: { listings: { where: { status: 'ACTIVE', deletedAt: null } } } } },
      }),
      this.prisma.organization.count({ where }),
    ]);
    return paged(items, total, page, 24);
  }

  @Public()
  @Get('brokers/:slug')
  async microsite(@Param('slug') slug: string) {
    const rentalOnly = await this.features.rentalOnly();
    const org = await this.prisma.organization.findFirst({ where: { slug, status: 'ACTIVE' }, select: { ...PUBLIC_ORG_SELECT, phone: true, whatsapp: true } });
    if (!org) throw new NotFoundException('Broker नहीं मिला');
    const [listings, reviews, team, stats] = await Promise.all([
      this.prisma.listing.findMany({
        where: { organizationId: org.id, status: 'ACTIVE', deletedAt: null, ...(rentalOnly ? { purpose: 'RENT' as const } : {}) },
        orderBy: [{ isFeatured: 'desc' }, { publishedAt: 'desc' }],
        take: 24,
        select: LISTING_CARD_SELECT,
      }),
      this.prisma.review.findMany({
        where: { organizationId: org.id, status: 'PUBLISHED' },
        orderBy: { createdAt: 'desc' },
        take: 20,
        include: { user: { select: { name: true, avatarUrl: true } } },
      }),
      this.prisma.user.findMany({ where: { organizationId: org.id, status: 'ACTIVE' }, select: { id: true, name: true, avatarUrl: true, role: true } }),
      this.prisma.listing.groupBy({ by: ['purpose'], where: { organizationId: org.id, status: 'ACTIVE', deletedAt: null }, _count: { _all: true } }),
    ]);
    return { ...org, listings, reviews, team, stats: Object.fromEntries(stats.map((s) => [s.purpose, s._count._all])) };
  }

  @Post('brokers/:id/reviews')
  async review(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(reviewSchema.omit({ organizationId: true }))) body: any) {
    await this.access.assertAllowed(user, 'review');
    if (user.orgId === id) throw new ForbiddenException('अपनी firm को review नहीं कर सकते');
    const org = await this.prisma.organization.findUnique({ where: { id } });
    if (!org) throw new NotFoundException();
    await this.prisma.review.upsert({
      where: { organizationId_userId: { organizationId: id, userId: user.id } },
      create: { organizationId: id, userId: user.id, rating: body.rating, comment: body.comment },
      update: { rating: body.rating, comment: body.comment },
    });
    await this.recomputeRating(id);
    return { ok: true };
  }

  @Roles('BROKER_ADMIN')
  @Get('broker/reviews')
  brokerReviews(@CurrentUser() user: RequestUser) {
    return this.prisma.review.findMany({
      where: { organizationId: requireOrg(user) },
      orderBy: { createdAt: 'desc' },
      include: { user: { select: { name: true, avatarUrl: true } } },
    });
  }

  @Roles('BROKER_ADMIN')
  @Patch('broker/reviews/:id')
  async replyReview(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ reply: z.string().max(1500) }))) body: any) {
    const r = await this.prisma.review.findFirst({ where: { id, organizationId: requireOrg(user) } });
    if (!r) throw new NotFoundException();
    return this.prisma.review.update({ where: { id }, data: { reply: body.reply } });
  }

  async recomputeRating(orgId: string) {
    const agg = await this.prisma.review.aggregate({ where: { organizationId: orgId, status: 'PUBLISHED' }, _avg: { rating: true }, _count: true });
    await this.prisma.organization.update({ where: { id: orgId }, data: { rating: Math.round((agg._avg.rating ?? 0) * 10) / 10, reviewCount: agg._count } });
  }

  // ------------------------------------------------------------------ KYC
  @Post('kyc')
  async submitKyc(@CurrentUser() user: RequestUser, @Body(new ZodPipe(kycSubmitSchema)) body: z.infer<typeof kycSubmitSchema>) {
    const forOrg = !!user.orgId && user.role === 'BROKER_ADMIN';
    const doc = await this.kyc.submitOne(user, body);
    const admins = await this.prisma.user.findMany({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE' }, select: { id: true } });
    await this.notifications.notify(
      admins.map((a) => a.id),
      { kind: 'KYC_UPDATE', title: 'नया KYC document review के लिए', link: '/admin/kyc', push: false },
    );
    return doc;
  }

  // ------------------------------------------------------------------ Agent KYC Pipeline
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Post('broker/team/agent-kyc')
  async submitAgentKyc(
    @CurrentUser() user: RequestUser,
    @Body(
      new ZodPipe(
        z.object({
          aadhaarNumber: z
            .string()
            .transform((v) => v.replace(/\D/g, ''))
            .refine((v) => /^\d{12}$/.test(v), { message: 'Aadhaar number exactly 12 digits होना चाहिए' }),
          aadhaarPhotoUrl: z.string().url('Aadhaar card document/photo URL ज़रूरी है'),
          panNumber: z
            .string()
            .transform((v) => v.trim().toUpperCase())
            .refine((v) => /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(v), { message: 'PAN number invalid है (format: ABCDE1234F)' }),
          panPhotoUrl: z.string().url('PAN card document/photo URL ज़रूरी है'),
          livelinessStraightUrl: z.string().url('Face liveliness (Straight) photo ज़रूरी है'),
          livelinessLeftUrl: z.string().url('Face liveliness (Turn Left) photo ज़रूरी है'),
          livelinessRightUrl: z.string().url('Face liveliness (Turn Right) photo ज़रूरी है'),
          replaceVerified: z.boolean().optional(),
        }),
      ),
    )
    body: {
      aadhaarNumber: string;
      aadhaarPhotoUrl: string;
      panNumber: string;
      panPhotoUrl: string;
      livelinessStraightUrl: string;
      livelinessLeftUrl: string;
      livelinessRightUrl: string;
      replaceVerified?: boolean;
    },
  ) {
    const orgId = requireOrg(user);
    const result = await this.kyc.personal(user, body);

    if (!result.replayed) {
      if (user.role === 'BROKER_ADMIN') {
        const admins = await this.prisma.user.findMany({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE', deletedAt: null }, select: { id: true } });
        await this.notifications.notify(
          admins.map((admin) => admin.id),
          { kind: 'KYC_UPDATE', title: `Broker Admin identity review (${user.email})`, link: '/admin/kyc', push: false },
        );
      } else {
        await this.notifications.notifyOrg(
          orgId,
          { kind: 'KYC_UPDATE', title: `Agent KYC submission (${user.email})`, link: '/broker/kyc?member=' + user.id },
          { adminsOnly: true, excludeUserId: user.id },
        );
      }
    }

    return result;
  }

  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Get('broker/team/agent-kyc/mine')
  async myAgentKyc(@CurrentUser() user: RequestUser) {
    return this.kyc.personalView(user);
  }

  @Roles('BROKER_ADMIN')
  @Get('broker/team/agent-kyc/members')
  async kycMembers(@CurrentUser() user: RequestUser) {
    const source = await readBrokerTeam(this.prisma, user, false, undefined, {});
    return {
      members: source.members.map(({ id, name, avatarUrl, role, createdAt, kycStatus, kycDocuments }) => ({
        id,
        name,
        avatarUrl,
        role,
        createdAt,
        kycStatus,
        kycDocuments,
      })),
    };
  }

  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Get('broker/team/agents/:id/kyc')
  async getAgentKycDetails(@CurrentUser() user: RequestUser, @Param('id') agentId: string) {
    return this.kyc.personalView(user, agentId);
  }

  @Roles('BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN')
  @Get('broker/team/agent-kyc/history')
  async kycHistory(@CurrentUser() user: RequestUser, @Query('member') member?: string, @Query('cursor') cursor?: string) {
    return this.kyc.history(user, member || user.id, cursor);
  }

  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Patch('broker/team/agents/:id/kyc')
  async reviewAgentKyc(
    @CurrentUser() user: RequestUser,
    @Param('id') agentId: string,
    @Body(
      new ZodPipe(
        z.object({
          status: z.enum(['VERIFIED', 'REJECTED']),
          revokeVerified: z.boolean().optional(),
          reviewNote: z.string().max(500).optional(),
          expectedDocumentIds: z.array(z.string()).max(10).optional(),
        }),
      ),
    )
    body: { status: 'VERIFIED' | 'REJECTED'; reviewNote?: string; expectedDocumentIds?: string[]; revokeVerified?: boolean },
  ) {
    const result = await this.kyc.reviewPersonal(user, agentId, body);

    if (!result.replayed)
      await this.notifications.notify(agentId, {
        kind: 'KYC_UPDATE',
        title: body.status === 'VERIFIED' ? '✅ आपका Agent KYC Approved हो गया है' : '❌ आपका Agent KYC Reject हुआ',
        body: body.reviewNote,
        link: '/broker/kyc?view=mine',
      });

    return result;
  }

  @Get('kyc/mine')
  async myKyc(@CurrentUser() user: RequestUser) {
    const docs = await this.prisma.kycDocument.findMany({
      where: {
        ...(user.orgId && user.role === 'BROKER_ADMIN'
          ? { organizationId: user.orgId, userId: null }
          : { userId: user.id, organizationId: user.orgId ?? null }),
        supersededAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });
    return docs.map(kycView);
  }

  // ------------------------------------------------------------------ Firm KYC
  @Roles('BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN')
  @Get('broker/firm-kyc')
  async getFirmKyc(@CurrentUser() user: RequestUser) {
    return this.kyc.firmView(user);
  }

  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Post('broker/firm-kyc')
  async submitFirmKyc(
    @CurrentUser() user: RequestUser,
    @Body(
      new ZodPipe(
        z.object({
          reraNumber: z.string().trim().max(60).optional().nullable(),
          reraCertificateUrl: z.string().url().optional().nullable(),
          gstNumber: z.string().trim().max(30).optional().nullable(),
          gstCertificateUrl: z.string().url().optional().nullable(),
          panNumber: z.string().trim().max(30).optional().nullable(),
          panPhotoUrl: z.string().url().optional().nullable(),
        }),
      ),
    )
    body: {
      reraNumber?: string | null;
      reraCertificateUrl?: string | null;
      gstNumber?: string | null;
      gstCertificateUrl?: string | null;
      panNumber?: string | null;
      panPhotoUrl?: string | null;
    },
  ) {
    const orgId = requireOrg(user);
    const result = await this.kyc.firm(user, body);
    if (result.replayed) return result;
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { name: true } });

    const admins = await this.prisma.user.findMany({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE' }, select: { id: true } });
    await this.notifications.notify(
      admins.map((a) => a.id),
      { kind: 'KYC_UPDATE', title: `ब्रोकर फर्म "${org.name}" ने KYC सत्यापन के लिए सबमिट किया`, link: '/admin/kyc', push: false },
    );

    return result;
  }
}
