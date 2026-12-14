import { ForbiddenException, Injectable } from '@nestjs/common';
import { hasDelegatedAccess, moduleAllowed, storedRolePermissions, type DelegatedAction } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { ModulesService } from '../../core/features/modules.service';
import { FeaturesService } from '../../core/features/features.service';
import { AccessService } from '../../core/access/access.service';
import { SettingsService } from '../../core/settings/settings.service';
import { SubscriptionAccessService } from '../../core/usage/subscription-access.service';
import { planIncludesModule } from '@brokeriq/shared';
import type { RequestUser } from '../../common/decorators';
@Injectable()
export class SocialActorService {
  constructor(
    private readonly db: PrismaService,
    private readonly modules: ModulesService,
    private readonly features: FeaturesService,
    private readonly access: AccessService,
    private readonly settings: SettingsService,
    private readonly subscriptions: SubscriptionAccessService,
  ) {}
  async current(user: Pick<RequestUser, 'id' | 'orgId'>, action: DelegatedAction = 'view') {
    const u = await this.db.user.findFirst({ where: { id: user.id, status: 'ACTIVE', deletedAt: null }, include: { organization: true } });
    if (
      !u?.organization ||
      u.organization.status !== 'ACTIVE' ||
      u.organizationId !== user.orgId ||
      !['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'].includes(u.role)
    )
      throw new ForbiddenException('Current firm access is required');
    const actor = {
      id: u.id,
      orgId: u.organizationId!,
      role: u.role,
      delegatedPermissions: u.delegatedPermissions,
      rolePermissions: storedRolePermissions(u.role, u.delegatedPermissions),
    };
    if (
      !hasDelegatedAccess(actor, 'social_autopost', 'view', action) ||
      !moduleAllowed(await this.modules.all(), 'social_autopost', u.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : u.role)
    )
      throw new ForbiddenException('Current social publishing permission is required');
    await this.features.assertEnabled('social_autopost');
    await this.access.assertAllowed({ ...actor, email: u.email, role: u.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : u.role }, 'post');
    if (
      !(await this.settings.getAppConfig()).monetization.freeMode &&
      (await this.modules.enabled('billing')) &&
      !planIncludesModule((await this.subscriptions.resolve(actor.orgId)).plan.code, 'social_autopost')
    )
      throw new ForbiddenException('Your current plan does not include social publishing');
    return actor;
  }
  fullAdmin(a: Awaited<ReturnType<SocialActorService['current']>>, action: DelegatedAction = 'approve') {
    return a.role === 'BROKER_ADMIN' && hasDelegatedAccess(a, 'social_autopost', action);
  }
}
