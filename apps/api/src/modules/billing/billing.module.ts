import { BillingPaymentDeliveryService } from './billing-payment-delivery.service';
import { BillingAdminController } from './billing-admin.controller';
import { BillingTrialsService } from './billing-trials.service';
import { BillingRemindersService } from './billing-reminders.service';
import { StripeTestService } from './stripe-test.service';
import { Module } from '@nestjs/common';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';

@Module({
  controllers: [BillingController, BillingAdminController],
  providers: [BillingService, BillingTrialsService, StripeTestService, BillingRemindersService, BillingPaymentDeliveryService],
})
export class BillingModule {}
