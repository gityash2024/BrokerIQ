import { ForbiddenException, Injectable } from '@nestjs/common';
import { hasDelegatedAccess, moduleAllowed, storedRolePermissions, type DelegatedAction } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { ModulesService } from '../../core/features/modules.service';
import { FeaturesService } from '../../core/features/features.service';
import { AccessService } from '../../core/access/access.service';
import type { RequestUser } from '../../common/decorators';

/** Re-read the creator at public-link/worker boundaries; a stored JWT role is not authority. */
@Injectable()
export class CoBrokingActorService {
  constructor(
    private readonly db: PrismaService,
    private readonly modules: ModulesService,
    private readonly features: FeaturesService,
    private readonly access: AccessService,
  ) {}
  async current(id: string, orgId?: string, action: DelegatedAction = 'view') {
    const user = await this.db.user.findFirst({ where: { id, status: 'ACTIVE', deletedAt: null }, include: { organization: true } });
    if (
      !user ||
      !['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'].includes(user.role) ||
      !user.organization ||
      user.organization.status !== 'ACTIVE' ||
      (orgId && user.organizationId !== orgId)
    )
      throw new ForbiddenException('Current firm access is required');
    const original = {
      role: user.role,
      delegatedPermissions: user.delegatedPermissions,
      rolePermissions: storedRolePermissions(user.role, user.delegatedPermissions),
    };
    if (
      !hasDelegatedAccess(original, 'cobroking', 'view', action) ||
      !moduleAllowed(await this.modules.all(), 'cobroking', user.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : user.role)
    )
      throw new ForbiddenException('Current co-broking permission is required');
    await this.features.assertEnabled('cobroking');
    const actor = {
      id: user.id,
      email: user.email,
      orgId: user.organizationId,
      role: user.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : user.role,
      rolePermissions: original.rolePermissions,
      ...(user.role === 'SUB_BROKER_ADMIN' ? { delegatedActor: true, delegatedPermissions: user.delegatedPermissions } : {}),
    } satisfies RequestUser;
    await this.access.assertAllowed(actor, 'cobroking');
    return actor;
  }
}
