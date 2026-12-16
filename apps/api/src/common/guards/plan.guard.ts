import { CanActivate, ExecutionContext, HttpStatus, Injectable, Optional } from '@nestjs/common';
import { moduleForPath, minimumPlanForModule, planIncludesModule, ErrorCode } from '@brokeriq/shared';
import { SettingsService } from '../../core/settings/settings.service';
import { ModulesService } from '../../core/features/modules.service';
import { SubscriptionAccessService } from '../../core/usage/subscription-access.service';
import { AppException } from '../exceptions';
import { PrismaService } from '../../prisma/prisma.service';

/** New premium activity and generated analytics/exports are gated. Record lifecycle and authoritative financial actions remain accessible. */
export function planActivityModule(method: string, path: string, body?: { kind?: string; on?: boolean }): string | null {
  const clean = path
    .split('?')[0]
    .replace(/^\/api(?=\/|$)/i, '')
    .replace(/\/+$/, '');
  if (/^\/(?:admin|public|auth|billing|broker\/billing)(?:\/|$)/.test(clean)) return null;
  if (['GET', 'HEAD'].includes(method)) {
    if (/^\/broker\/analytics(?:\/records)?$/.test(clean) || clean === '/broker/reports') return 'reports';
    if (/^\/broker\/reports\/export\.(csv|pdf)$/.test(clean)) return 'broker_reports';
    return null;
  }
  if (method === 'PUT') {
    if (/^\/broker\/tenancies\/[^/]+\/inspections$/.test(clean) && body?.kind === 'MOVE_IN') return 'inspections';
    if (/^\/broker\/owners\/[^/]+\/weekly-report$/.test(clean) && body?.on === true) return 'owner_reports';
    return null;
  }
  if (method !== 'POST') return null;
  // Some existing endpoints deliberately have different URL and module names.
  // Keep this plan-only mapping separate from role/module authorization routing.
  if (/^\/broker\/listings\/[^/]+\/social-post$/.test(clean)) return 'social_autopost';
  if (/^\/(?:broker\/)?comparisons$/.test(clean)) return 'comparison_pdf';
  if (/^\/broker\/reports\/download-link$/.test(clean)) return 'broker_reports';
  if (/^\/broker\/owners\/[^/]+\/report-link$/.test(clean)) return 'owner_reports';
  if (/^\/agreements\/[^/]+\/(?:sign|digital-sign)$/.test(clean)) return 'agreement_esign';
  if (/^\/(?:agreements|rent-agreements)$/.test(clean)) return 'rent_agreement';
  if (/^\/(?:broker\/)?(?:owners|tenancies|leases)$/.test(clean) || /^\/broker\/owners\/[^/]+\/listings\/[^/]+$/.test(clean)) return 'owners';
  if (/^\/(?:broker\/)?(?:projects|project-units)$/.test(clean)) return 'sale_listings';
  if (/^\/(?:broker\/)?video-visits$/.test(clean)) return 'video_visits';
  if (/^\/(?:broker\/)?inspections$/.test(clean)) return 'inspections';
  if (/^\/(?:broker\/)?(?:social|social-posts)(?:\/(?:posts|publish|schedule)|\/[^/]+\/(?:publish|schedule))?$/.test(clean)) return 'social_autopost';
  if (
    /^\/cobroking\/(?:requests|networks|circles|dispatches|shortlists|visits)$/.test(clean) ||
    /^\/cobroking\/.+\/(?:dispatch|broadcast|offer|auto-dispatch|start)$/.test(clean)
  )
    return 'cobroking';
  if (/^\/broker\/campaigns\/[^/]+\/resume$/.test(clean)) return 'campaigns';
  if (/^\/(?:broker\/)?(?:deals|invoices|campaigns)$/.test(clean)) return moduleForPath(clean, 'api');
  if (/\/(?:publish|dispatch|broadcast|generate|schedule|start)$/.test(clean)) return moduleForPath(clean, 'api');
  return null;
}

export function createsPlanActivity(method: string, path: string, body?: { kind?: string; on?: boolean }) {
  return planActivityModule(method, path, body) !== null;
}
@Injectable()
export class PlanGuard implements CanActivate {
  constructor(
    private readonly settings: SettingsService,
    private readonly modules: ModulesService,
    private readonly access: SubscriptionAccessService,
    @Optional() private readonly prisma?: PrismaService,
  ) {}
  async canActivate(context: ExecutionContext) {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest();
    const user = req.user,
      path = String(req.path || req.url)
        .replace(/^\/api(?=\/|$)/, '')
        .split('?')[0];
    if (!user?.orgId || !['BROKER_ADMIN', 'BROKER_AGENT', 'SUB_BROKER_ADMIN'].includes(user.role)) return true;
    const key = planActivityModule(req.method, path, req.body);
    if (!key || minimumPlanForModule(key) === 'FREE') return true;
    if (!(await this.modules.enabled('billing')) || (await this.settings.getAppConfig()).monetization.freeMode) return true;
    // PUT is an upsert: edits to the existing move-in record must remain possible.
    // Move-out evidence/settlement is an existing lease lifecycle and is never gated here.
    if (req.method === 'PUT' && key === 'inspections' && this.prisma) {
      const id = /^\/broker\/tenancies\/([^/]+)\/inspections\/?$/.exec(path)?.[1];
      if (
        id &&
        (await this.prisma.tenancyInspection.findFirst({ where: { tenancyId: id, organizationId: user.orgId, kind: 'MOVE_IN' }, select: { id: true } }))
      )
        return true;
    }
    const effective = await this.access.resolve(user.orgId);
    if (!planIncludesModule(effective.plan.code, key))
      throw new AppException(
        HttpStatus.PAYMENT_REQUIRED,
        ErrorCode.PLAN_LIMIT_REACHED,
        'इस नए काम के लिए plan upgrade करें। पुराने records और उनकी history सुरक्षित हैं।',
        { module: key, minimumPlan: minimumPlanForModule(key), plan: effective.plan.code, settingsPath: '/broker/billing' },
      );
    return true;
  }
}
