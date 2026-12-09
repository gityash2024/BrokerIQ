import { Body, Controller, Get, HttpCode, NotFoundException, Param, Post, Query, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { BillingService } from './billing.service';
import { PrismaService } from '../../prisma/prisma.service';
import { CurrentUser, Public, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { requireOrg } from '../../common/utils';
import { HttpStatus } from '@nestjs/common';
import { billingCheckoutSchema, stripeTestCheckoutSchema, ErrorCode } from '@brokeriq/shared';
import { SettingsService } from '../../core/settings/settings.service';
import { AppException } from '../../common/exceptions';
import { StripeTestService } from './stripe-test.service';

@ApiTags('billing')
@Controller()
export class BillingController {
  constructor(
    private readonly billing: BillingService,
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly stripe: StripeTestService,
  ) {}

  /** Free mode (launch phase): no paid plans, boosts or checkouts. */
  private async assertPaidMode() {
    if ((await this.settings.getAppConfig()).monetization.freeMode)
      throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.FEATURE_DISABLED, 'अभी BrokerIQ पूरी तरह free है — paid plans और boost बंद हैं।', {
        feature: 'billing',
      });
  }

  @Public()
  @Get('billing/plans')
  async plans() {
    if ((await this.settings.getAppConfig()).monetization.freeMode) return [];
    return this.billing.publicPlans();
  }

  @Roles('BROKER_ADMIN')
  @Get('broker/billing/plans')
  brokerPlans() {
    return this.billing.publicPlans();
  }

  @Roles('BROKER_ADMIN', 'BROKER_AGENT', 'SUB_BROKER_ADMIN')
  @Get('broker/billing/access')
  access(@CurrentUser() user: RequestUser) {
    return this.billing.accessOverview(requireOrg(user));
  }

  @Roles('BROKER_ADMIN', 'BROKER_AGENT', 'SUB_BROKER_ADMIN')
  @Post('broker/billing/access-requests')
  requestAccess(@CurrentUser() user: RequestUser, @Body(new ZodPipe(z.object({ moduleKey: z.string().min(1).max(80) }))) body: { moduleKey: string }) {
    return this.billing.requestAccess(user, body.moduleKey);
  }

  @Roles('BROKER_ADMIN')
  @Get('broker/billing')
  overview(@CurrentUser() user: RequestUser) {
    return this.billing.overview(requireOrg(user));
  }

  @Roles('BROKER_ADMIN')
  @Post('broker/billing/checkout')
  async checkout(@CurrentUser() user: RequestUser, @Body(new ZodPipe(billingCheckoutSchema)) body: any) {
    await this.assertPaidMode();
    return this.billing.checkout(user, requireOrg(user), body);
  }

  @Roles('BROKER_ADMIN')
  @Post('broker/billing/stripe/checkout')
  async stripeCheckout(@CurrentUser() user: RequestUser, @Body(new ZodPipe(stripeTestCheckoutSchema)) body: z.infer<typeof stripeTestCheckoutSchema>) {
    await this.assertPaidMode();
    return this.stripe.checkout(user, requireOrg(user), body);
  }

  @Public()
  @HttpCode(200)
  @Post('billing/stripe/test/webhook')
  stripeWebhook(@Req() req: any) {
    return this.stripe.webhook(req.rawBody, req.headers['stripe-signature']);
  }

  @Post('billing/boost')
  async boost(
    @CurrentUser() user: RequestUser,
    @Body(new ZodPipe(z.object({ listingId: z.string(), weeks: z.number().int().min(1).max(12).default(1) }))) body: any,
  ) {
    await this.assertPaidMode();
    return this.billing.boostCheckout(user, body.listingId, body.weeks);
  }

  @HttpCode(200)
  @Post('billing/verify')
  verify(
    @CurrentUser() user: RequestUser,
    @Body(new ZodPipe(z.object({ razorpay_order_id: z.string(), razorpay_payment_id: z.string(), razorpay_signature: z.string() }))) body: any,
  ) {
    return this.billing.verify(body, user);
  }

  @Roles('BROKER_ADMIN')
  @Post('broker/billing/cancel')
  cancel(@CurrentUser() user: RequestUser, @Body(new ZodPipe(z.object({ cancel: z.boolean().optional() }))) body: { cancel?: boolean }) {
    return this.billing.cancel(requireOrg(user), body?.cancel !== false, user);
  }

  @Get('billing/payments/:id/invoice')
  async invoice(@CurrentUser() user: RequestUser, @Param('id') id: string, @Res() res: Response, @Query('lang') lang?: string) {
    const p = await this.prisma.payment.findFirst({
      where: {
        id,
        ...(user.role === 'SUPER_ADMIN'
          ? {}
          : { OR: [{ userId: user.id }, ...(user.orgId && user.role === 'BROKER_ADMIN' ? [{ organizationId: user.orgId }] : [])] }),
      },
    });
    if (
      !p ||
      (p.purpose === 'SUBSCRIPTION' &&
        user.role !== 'SUPER_ADMIN' &&
        (user.role !== 'BROKER_ADMIN' || user.orgId !== p.organizationId || (user.rolePermissions && !user.rolePermissions.includes('billing:view'))))
    )
      throw new NotFoundException();
    const locale = lang ?? (await this.prisma.user.findUnique({ where: { id: user.id }, select: { locale: true } }))?.locale ?? 'en';
    const pdf = await this.billing.invoicePdf(p, locale);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${p.invoiceNumber}.pdf"`);
    res.send(pdf);
  }

  @Public()
  @HttpCode(200)
  @Post('billing/razorpay/webhook')
  webhook(@Req() req: any, @Body() body: any) {
    return this.billing.webhook(req.rawBody, req.headers['x-razorpay-signature'], body);
  }
}
