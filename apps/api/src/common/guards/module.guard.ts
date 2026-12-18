import { hasAssignedInventoryEditGrant } from '@brokeriq/shared';
import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC, type RequestUser } from '../decorators';
import { delegatedGrant, delegableModules, moduleForPath, roleModulePermissions } from '@brokeriq/shared';
import { ModulesService } from '../../core/features/modules.service';
import { delegatedEndpoint } from './delegated-access';
import { env } from '../../config/env';

@Injectable()
export class ModuleGuard implements CanActivate {
  constructor(
    private readonly modules: ModulesService,
    private readonly reflector: Reflector,
  ) {}
  async canActivate(context: ExecutionContext) {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest();
    const user = req.user;
    const requestPath = (req.path || req.url).replace(/^\/api(?=\/|$)/i, '');
    const billingPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    // Previously sent signed opt-out links remain usable when campaign navigation is disabled.
    // The public handler still verifies the purpose-bound HMAC and enforces throttling.
    if (billingPublic && req.method === 'GET' && /^\/public\/unsubscribe\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(requestPath)) return true;
    // Provider signatures remain authoritative even when Billing navigation is paused.
    // Do not expand this exception to other public/private financial endpoints.
    if (
      billingPublic &&
      ((req.method === 'GET' && requestPath === '/billing/plans') ||
        (req.method === 'POST' && ['/billing/razorpay/webhook', '/billing/stripe/test/webhook'].includes(requestPath)))
    )
      return true;
    // The OS image loader has no Bearer header. This opaque, five-minute URL
    // rechecks the live recipient, device session, firm and media grants on fetch.
    // Keep the exception limited to this read-only projection endpoint.
    if (billingPublic && ['GET', 'HEAD'].includes(req.method) && /^\/me\/notification-images\/[A-Za-z0-9_-]+\.jpg$/.test(requestPath)) return true;
    // Already-created purchases keep their signed verification and owned receipt paths.
    // The Billing service rechecks payer/firm/role permission and provider proof.
    if (
      user &&
      ((req.method === 'POST' && requestPath === '/billing/verify') ||
        (['GET', 'HEAD'].includes(req.method) && /^\/billing\/payments\/[^/]+\/invoice$/.test(requestPath)))
    )
      return true;
    // Work/Tools needs only the current firm's plan locks, never its financial history.
    if (
      ((req.method === 'GET' && requestPath === '/broker/billing/access') || (req.method === 'POST' && requestPath === '/broker/billing/access-requests')) &&
      user?.orgId &&
      ['BROKER_ADMIN', 'BROKER_AGENT', 'SUB_BROKER_ADMIN'].includes(user.role)
    ) {
      await this.modules.assertPath('/broker/billing', 'BROKER_ADMIN');
      return true;
    }
    if (user?.role === 'BROKER_AGENT') {
      const route = String(req.route?.path ?? requestPath)
        .replace(/^\/api(?=\/|$)/i, '')
        .replace(/\/+$/, '')
        .toLowerCase();
      const permission = delegatedEndpoint(route, req.method, req.body);
      if (permission?.actions.includes('export') && !user.rolePermissions?.includes(delegatedGrant(permission.module, 'export')))
        throw new ForbiddenException('Export requires an explicit grant from your Broker Admin');
      if (permission?.module === 'visit_tokens' && permission.actions.some((action) => !user.rolePermissions?.includes(delegatedGrant('visit_tokens', action))))
        throw new ForbiddenException('Token access requires an explicit grant from your Broker Admin');
    }
    if (requestPath.startsWith('/broker/billing') && requestPath !== '/broker/billing/access' && user?.rolePermissions) {
      const action = req.method === 'POST' ? (requestPath.endsWith('/cancel') ? 'edit' : 'create') : 'view';
      if (!user.rolePermissions.includes('billing:view') || (action !== 'view' && !user.rolePermissions.includes(`billing:${action}`)))
        throw new ForbiddenException('Billing permission is required');
    }
    // Authorized firm catalogue exposes only sector aggregates, independently of detail grants.
    if (
      user?.orgId &&
      ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'].includes(user.role) &&
      req.method === 'GET' &&
      /^\/broker\/inventory-overview\/?$/.test(requestPath)
    )
      return true;
    // APK delivery belongs to the signed-in profile, independently of Connect capture grants.
    if (user && req.method === 'GET' && /^\/connect\/profile\/?$/.test(requestPath)) return true;
    if (user?.role === 'BROKER_AGENT' && user.agentChatEnabled === false && /^\/(chat|whatsapp|messaging)(?:\/|$)/i.test(requestPath))
      throw new ForbiddenException('Inbox access has been removed by your Broker Admin');
    if (user?.role === 'SUB_BROKER_ADMIN') {
      const registeredPath = req.route?.path;
      if (typeof registeredPath !== 'string') throw new ForbiddenException('This action is not assigned to your account');
      const path = registeredPath
        .replace(/^\/api(?=\/|$)/i, '')
        .replace(/\/+$/, '')
        .toLowerCase();
      if (!user.orgId) throw new ForbiddenException('Firm membership required');
      const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
      if (isPublic || /^\/auth(?:\/|$)/.test(path) || /^\/me(?:$|\/(?:privacy|consent|push-tokens|notifications)(?:\/|$))/.test(path)) return true;
      // Personal KYC is bound to the signed-in identity. Team review still requires the firm's grants.
      if (
        (path === '/broker/team/agent-kyc/mine' && req.method === 'GET') ||
        (path === '/broker/team/agent-kyc' && req.method === 'POST') ||
        (path === '/broker/team/agent-kyc/history' && req.method === 'GET' && (!req.query?.member || req.query.member === user.id)) ||
        (path === '/broker/team/agent-kyc/workflow/mine' && req.method === 'GET') ||
        (path === '/broker/team/agent-kyc/workflow/history/:id' && req.method === 'GET' && req.params?.id === user.id)
      )
        return true;
      let permission = delegatedEndpoint(path, req.method, req.body);
      if (
        path === '/time-logging/status' &&
        req.method === 'GET' &&
        (!req.query?.agentId || req.query.agentId === user.id) &&
        !(req.delegatedPermissions ?? []).includes('time_logging:view')
      ) {
        permission = { module: 'time_logging', actions: ['create'] };
      }
      if (path.startsWith('/media/property-video')) {
        const action = (req.delegatedPermissions ?? []).includes('inventory:edit') ? 'edit' : 'create';
        permission = { module: 'inventory', actions: [action] };
      }
      if (path === '/me/uploads/sign') {
        const kind = req.body?.kind;
        if (kind === 'avatar' || kind === 'kyc') return true;
        // Creating a property includes its media; signing an asset does not edit an existing record.
        const listingAction = (req.delegatedPermissions ?? []).includes('inventory:edit') ? 'edit' : 'create';
        permission =
          kind === 'listing'
            ? { module: 'inventory', actions: [listingAction] }
            : kind === 'whatsappattachment'
              ? { module: 'inbox', actions: ['view', 'send'] }
              : null;
      }
      if (
        permission &&
        ['inventory', 'leads'].includes(permission.module) &&
        req.body &&
        Object.prototype.hasOwnProperty.call(path === '/inventory/:id/units' ? (req.body.property ?? {}) : req.body, 'assignedToId') &&
        !permission.actions.includes('assign')
      ) {
        permission.actions.push('assign');
      }
      if (permission?.actions.some((action) => action === 'edit' || action === 'delete') && !permission.actions.includes('view')) {
        permission.actions.push('view');
      }
      const grants: string[] = req.delegatedPermissions ?? [];
      const catalog = delegableModules(await this.modules.all());
      const available = permission && catalog.find(({ key }) => key === permission.module);
      const has = (key: string, action: string) =>
        catalog.some((module) => module.key === key && module.actions.some((item) => item === action)) && grants.includes(key + ':' + action);
      // Without the team viewing grant, the service accepts only the document owner.
      if (path === '/media/kyc/:id' && ['GET', 'HEAD'].includes(req.method) && !has('kyc', 'view')) return true;
      if (
        !permission ||
        !available ||
        !permission.actions.every((action) => available.actions.includes(action) && grants.includes(delegatedGrant(permission.module, action)))
      ) {
        throw new ForbiddenException('This action is not assigned to your account');
      }
      if (path === '/broker/dashboard/records') {
        const chart = req.query?.chart;
        const module = ['availability', 'localities'].includes(chart) ? 'inventory' : ['leads', 'sources', 'pipeline'].includes(chart) ? 'leads' : null;
        if (!module || !has(module, 'view')) throw new ForbiddenException('This chart is not assigned to your account');
      }
      if (/^\/(leads|broker-requirements)\/:id\/matches$/.test(path) && !has('inventory', 'view'))
        throw new ForbiddenException('Inventory view permission is required for property matches');
      if (path.endsWith('/resolve-lead') && !has('leads', 'view'))
        throw new ForbiddenException('Leads view permission is required to open a lead conversation');
      // Existing services enforce Broker Admin's firm scoping. Delegated actions
      // must pass the check above before they can use that authorization context.
      if (path === '/broker-requirements/:id/convert' && !has('inventory', 'create'))
        throw new ForbiddenException('Inventory create permission is also required');
      req.user = {
        ...user,
        role: 'BROKER_ADMIN',
        delegatedActor: true,
        delegatedPermissions: grants.filter((grant) => {
          const [key, action] = grant.split(':');
          return has(key, action);
        }),
      };
      return true;
    }
    // The assistant uses the signed-in role when it calls product routes. Owner
    // access here leaves the linked-property scope of every downstream route intact.
    if (user && /^\/assistant\/(chat|confirm|cancel|transcribe)\/?$/.test(requestPath)) {
      if (user.rolePermissions) await this.requireFirmPermissions({ ...user, rolePermissions: user.rolePermissions }, req, requestPath, context);
      await this.modules.assertPath(requestPath, user.role === 'PROPERTY_OWNER' ? 'USER' : user.role);
      return true;
    }
    if (user?.role === 'PROPERTY_OWNER') {
      const path = requestPath.replace(/\/+$/, '');
      if (!user.orgId) throw new ForbiddenException('Firm membership required');
      if (req.method === 'POST' && /^\/assistant\/(?:chat|confirm|cancel|transcribe)$/.test(path)) {
        await this.modules.assertPath(path, 'USER');
        return true;
      }
      if (
        this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]) ||
        /^\/auth(?:\/|$)/.test(path) ||
        /^\/owner\/properties(?:\/|$)/.test(path) ||
        (/^\/owner\/leases(?:\/|$)/.test(path) && (await this.modules.enabled('owners'))) ||
        /^\/media\/property-video(?:\/|$)/.test(path) ||
        (path === '/me/uploads/sign' && req.method === 'POST' && req.body?.kind === 'listing')
      )
        return true;
      throw new ForbiddenException('Property Owner accounts can access their linked properties');
    }
    if (user?.rolePermissions) {
      await this.requireFirmPermissions({ ...user, rolePermissions: user.rolePermissions }, req, requestPath, context);
    }
    if (!env().BROKER_FIRST) return true;
    if (user && !['SUPER_ADMIN', 'BROKER_ADMIN', 'BROKER_AGENT', 'USER'].includes(user.role))
      throw new ForbiddenException('यह role अभी launch में उपलब्ध नहीं है।');
    if (user && ['BROKER_ADMIN', 'BROKER_AGENT'].includes(user.role) && !user.orgId) throw new ForbiddenException('Firm membership required');
    const path = requestPath;
    // The Connect handset routes enforce device, consent and CRM scope. Agents
    // can use those routes while firm automation settings remain admin-only.
    const agentConnect =
      user?.role === 'BROKER_AGENT' &&
      /^\/connect\/(?:devices(?:\/[^/]+)?|settings|directory|calls|events(?:\/[^/]+(?:\/(?:recording|review))?)?|recordings)\/?$/.test(path);
    const key = moduleForPath(path, 'api');
    if (!user && path.startsWith('/webhooks/') && this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()])) return true;
    if (!user && key === 'consumer' && !this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]))
      throw new ForbiddenException('Login required');
    const publicSlots =
      !user &&
      key === 'slot_booking' &&
      /^\/listings\/[^/]+\/slots$/.test(path) &&
      this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    // Opaque invoice links are intentionally readable by the client without an account.
    // The broker module must still be active; this never opens financial mutation/proof routes.
    const publicInvoice =
      !user &&
      key === 'deals' &&
      ['GET', 'HEAD'].includes(req.method) &&
      /^\/public\/invoices\/[^/]+(?:\/(?:pdf|qr))?$/.test(path) &&
      this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    // A ten-minute signed report URL opens in the native system browser. Its
    // controller verifies the live issuer, firm, grants and signed payload again.
    const publicReportDownload =
      !user &&
      key === 'broker_reports' &&
      ['GET', 'HEAD'].includes(req.method) &&
      /^\/public\/reports\/download\/[^/]+$/.test(path) &&
      this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    // Only the opaque client-options projection/choices are public. The handler
    // rechecks issuer membership, current grants, approved submissions and expiry.
    const publicCoOptions =
      !user &&
      key === 'cobroking' &&
      billingPublic &&
      ((['GET', 'HEAD'].includes(req.method) && /^\/public\/cobroking-options\/[A-Za-z0-9_-]{1,100}$/.test(path)) ||
        (req.method === 'POST' && /^\/public\/cobroking-options\/[A-Za-z0-9_-]{1,100}\/choices$/.test(path)));
    const publicComparison =
      !user && key === 'comparison_pdf' && billingPublic && ['GET', 'HEAD'].includes(req.method) && /^\/public\/comparisons\/[A-Za-z0-9_-]+\/pdf$/.test(path);
    const publicOwnerReport =
      !user && key === 'owner_reports' && billingPublic && ['GET', 'HEAD'].includes(req.method) && /^\/public\/owner-report\/[A-Za-z0-9_-]+$/.test(path);
    // The inspection link is shared with both parties. The service verifies the
    // token for reads and the party's version-bound OTP for responses.
    const publicInspection =
      !user &&
      key === 'inspections' &&
      billingPublic &&
      ((['GET', 'HEAD'].includes(req.method) && /^\/public\/inspections\/[A-Za-z0-9_-]+(?:\/pdf)?$/.test(path)) ||
        (req.method === 'POST' && /^\/public\/inspections\/[A-Za-z0-9_-]+\/(?:otp|confirm|dispute)$/.test(path)));
    const publicFirmSearch = !user && key === 'whatsapp_bot' && billingPublic && req.method === 'GET' && /^\/public\/wabot\/properties\/[\w~.-]+$/.test(path);
    const publicCustomerTool =
      !user &&
      billingPublic &&
      ((key === 'move_in_services' && req.method === 'GET' && path === '/public/services') ||
        (key === 'fair_rent' && req.method === 'GET' && path === '/public/fair-rent') ||
        (key === 'compare_shortlist' && req.method === 'GET' && (path === '/public/compare' || /^\/public\/shortlist\/[\w-]+$/.test(path))) ||
        (key === 'web_push' && req.method === 'GET' && path === '/public/webpush-key') ||
        (key === 'rent_tracker' && ['GET', 'HEAD'].includes(req.method) && /^\/public\/rent-receipts\/[A-Za-z0-9_-]{1,128}\/pdf$/.test(path)) ||
        (key === 'sale_listings' && ['GET', 'HEAD'].includes(req.method) && /^\/public\/projects(?:\/[^/]+(?:\/units)?)?$/.test(path)) ||
        (key === 'video_visits' && req.method === 'GET' && /^\/public\/video-visits\/[\w~.-]+$/.test(path)) ||
        (key === 'visiting_card' && ['GET', 'HEAD'].includes(req.method) && /^\/public\/card\/[^/]+(?:\/(?:vcf|qr))?$/.test(path)) ||
        (key === 'rent_agreement' && ['GET', 'HEAD'].includes(req.method) && /^\/public\/agreements\/[^/]+\/pdf$/.test(path)) ||
        (key === 'agreement_esign' && /^\/public\/sign\/[^/]+(?:\/(?:pdf|otp|confirm))?$/.test(path)));
    if (publicReportDownload) await this.modules.assertPath('/broker/reports', 'BROKER_ADMIN');
    await this.modules.assertPath(
      path,
      agentConnect || publicInvoice || publicReportDownload || publicCoOptions || publicComparison || publicOwnerReport || publicInspection || publicFirmSearch
        ? 'BROKER_ADMIN'
        : publicSlots || publicCustomerTool
          ? 'USER'
          : (user?.role ?? 'PUBLIC'),
    );
    return true;
  }
  private async requireFirmPermissions(
    user: Pick<RequestUser, 'role' | 'id'> & { rolePermissions: string[] },
    request: any,
    path: string,
    context: ExecutionContext,
  ) {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()])) return;
    const route = String(request.route?.path ?? path)
      .replace(/^\/api(?=\/|$)/i, '')
      .replace(/\/+$/, '')
      .toLowerCase();
    // Full firm admins alone can control who may log in or change the authorization ceiling.
    if (
      !['GET', 'HEAD'].includes(request.method) &&
      (/^\/broker\/team\/(?:invite(?:s)?(?:\/|$)|members\/|:[^/]+$)/.test(route) || route === '/connect/firm-policy')
    )
      throw new ForbiddenException('Full Broker Admin access is required to manage authorization');
    if (/^\/auth(?:\/|$)/.test(route) || /^\/me(?:$|\/(?:privacy|consent|push-tokens|notifications)(?:\/|$))/.test(route)) return;

    const has = (key: string, action: string) => user.rolePermissions.includes(key + ':' + action);
    if (route === '/broker/dashboard/records') {
      const module = ['availability', 'localities'].includes(request.query?.chart) ? 'inventory' : 'leads';
      if (!has(module, 'view')) throw new ForbiddenException('This chart is not assigned to your account');
    }
    if (/^\/(leads|broker-requirements)\/:id\/matches$/.test(route) && !has('inventory', 'view'))
      throw new ForbiddenException('Inventory view permission is required for property matches');
    if (route.endsWith('/resolve-lead') && !has('leads', 'view')) throw new ForbiddenException('Leads view permission is required to open a lead conversation');
    if (route === '/broker-requirements/:id/convert' && (!has('inventory', 'create') || !has('inventory', 'view')))
      throw new ForbiddenException('Inventory create permission is also required');
    if (
      route === '/me/uploads/sign' &&
      request.body?.kind === 'listing' &&
      (!has('inventory', 'view') || (!has('inventory', 'create') && !has('inventory', 'edit') && !hasAssignedInventoryEditGrant(user)))
    ) {
      throw new ForbiddenException('Inventory media requires create or edit permission');
    }
    const explicitlyMapped = delegatedEndpoint(route, request.method, request.body);
    const key =
      explicitlyMapped?.module ??
      (/^\/chat(?:\/|$)/.test(route) ? 'inbox' : /^\/media\/property-video(?:\/|$)/.test(route) ? 'inventory' : moduleForPath(path, 'api'));
    const catalog = key && roleModulePermissions(await this.modules.all(), user.role).find((module) => module.key === key);
    if (!catalog) return;
    const actions =
      hasAssignedInventoryEditGrant(user) &&
      !has('inventory', 'edit') &&
      ((['/inventory/:id', '/inventory/:id/photos'].includes(route) && request.method === 'PATCH') || /^\/media\/property-video(?:\/|$)/.test(route))
        ? ['view', 'confirm_availability']
        : (explicitlyMapped?.actions ??
          (request.method === 'DELETE'
            ? ['delete']
            : request.method === 'POST'
              ? ['create']
              : ['PATCH', 'PUT'].includes(request.method)
                ? ['edit']
                : ['view']));
    const assignment =
      request.body &&
      Object.prototype.hasOwnProperty.call(route === '/inventory/:id/units' ? (request.body.property ?? {}) : request.body, 'assignedToId') &&
      (key === 'inventory' || key === 'leads') &&
      user.role === 'BROKER_ADMIN'
        ? ['assign']
        : [];
    const available: readonly string[] = catalog.actions;
    const required = [...new Set(['view', ...actions, ...assignment])].filter((action) => available.includes(action));
    if (!required.every((action) => user.rolePermissions.includes(key + ':' + action))) {
      throw new ForbiddenException('This action is not assigned to your account');
    }
  }
}
