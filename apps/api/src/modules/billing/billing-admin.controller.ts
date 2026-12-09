import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { planGrantSchema, revokePlanGrantSchema, billingCreditReviewSchema, type BillingCreditReviewInput, type PlanGrantInput } from '@brokeriq/shared';
import { z } from 'zod';
import { CurrentUser, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { SubscriptionAccessService } from '../../core/usage/subscription-access.service';
import { PrismaService } from '../../prisma/prisma.service';
import { BillingService } from './billing.service';
import { BillingTrialsService } from './billing-trials.service';

@ApiTags('billing')
@Roles('SUPER_ADMIN')
@Controller('admin/billing')
export class BillingAdminController {
  constructor(
    private readonly subscriptions: SubscriptionAccessService,
    private readonly prisma: PrismaService,
    private readonly trials: BillingTrialsService,
    private readonly billing: BillingService,
  ) {}
  @Get('organizations/:id')
  async overview(@Param('id') id: string) {
    const [subscription, effectiveSubscription, manualGrants, credits] = await Promise.all([
      this.prisma.subscription.findUnique({ where: { organizationId: id }, include: { plan: true } }),
      this.subscriptions.resolve(id),
      this.subscriptions.list(id),
      this.billing.credits(id),
    ]);
    return { subscription, effectiveSubscription, manualGrants, credits };
  }
  @Post('organizations/:id/credits/:paymentId/review')
  reviewCredit(
    @CurrentUser() actor: RequestUser,
    @Param('id') org: string,
    @Param('paymentId') payment: string,
    @Body(new ZodPipe(billingCreditReviewSchema)) input: BillingCreditReviewInput,
  ) {
    return this.billing.reviewCredit(actor, org, payment, input);
  }
  @Post('organizations/:id/grants')
  grant(@CurrentUser() actor: RequestUser, @Param('id') org: string, @Body(new ZodPipe(planGrantSchema)) input: PlanGrantInput) {
    return this.subscriptions.grant(actor, org, input);
  }
  @Post('organizations/:id/grants/:grantId/revoke')
  revoke(
    @CurrentUser() actor: RequestUser,
    @Param('id') org: string,
    @Param('grantId') id: string,
    @Body(new ZodPipe(revokePlanGrantSchema)) input: z.infer<typeof revokePlanGrantSchema>,
  ) {
    return this.subscriptions.revoke(actor, org, id, input.reason, input.revision);
  }
  @Get('trial-activation/preview')
  preview() {
    return this.trials.preview();
  }
  @Post('trial-activation')
  activate(
    @CurrentUser() actor: RequestUser,
    @Body(
      new ZodPipe(
        z.object({
          cutoffAt: z.string().datetime({ offset: true }),
          reviewedEligibleCount: z.number().int().nonnegative(),
          selectionHash: z.string().regex(/^[a-f0-9]{64}$/),
        }),
      ),
    )
    input: { cutoffAt: string; reviewedEligibleCount: number; selectionHash: string },
  ) {
    return this.trials.activate(actor, input);
  }
}
