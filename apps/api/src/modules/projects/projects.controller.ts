import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import {
  projectReservationHoldSchema,
  projectReservationRequestSchema,
  saleProjectSchema,
  saleProjectTowerSchema,
  saleProjectUnitSchema,
} from '@brokeriq/shared';
import { CurrentUser, Feature, Public, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { ProjectsService } from './projects.service';
import { ProjectBookingsService } from './project-bookings.service';
import type { Request } from 'express';

@ApiTags('projects')
@Feature('sale_listings')
@Controller()
export class ProjectsController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly bookings: ProjectBookingsService,
  ) {}

  @Roles('BROKER_ADMIN')
  @Get('broker/projects')
  list(@CurrentUser() user: RequestUser) {
    return this.projects.list(user);
  }

  @Roles('BROKER_ADMIN')
  @Post('broker/projects')
  create(@CurrentUser() user: RequestUser, @Body(new ZodPipe(saleProjectSchema)) body: z.infer<typeof saleProjectSchema>) {
    return this.projects.save(user, body);
  }

  @Roles('BROKER_ADMIN')
  @Get('broker/projects/reservations')
  firmReservations(@CurrentUser() user: RequestUser) {
    return this.projects.reservations(user, 'firm');
  }

  @Roles('BROKER_ADMIN')
  @Post('broker/projects/reservations/:id/hold')
  hold(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(projectReservationHoldSchema)) body: z.infer<typeof projectReservationHoldSchema>,
  ) {
    return this.projects.hold(user, id, body.hours);
  }

  @Roles('BROKER_ADMIN')
  @Post('broker/projects/reservations/:id/decline')
  decline(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.projects.cancel(user, id, 'firm');
  }

  @Roles('BROKER_ADMIN')
  @Get('broker/projects/:id')
  detail(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.projects.detail(user, id);
  }

  @Roles('BROKER_ADMIN')
  @Patch('broker/projects/:id')
  update(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(saleProjectSchema)) body: z.infer<typeof saleProjectSchema>) {
    return this.projects.save(user, body, id);
  }

  @Roles('BROKER_ADMIN')
  @Post('broker/projects/:id/publication')
  publication(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ published: z.boolean() }).strict())) body: { published: boolean },
  ) {
    return this.projects.publish(user, id, body.published);
  }

  @Roles('BROKER_ADMIN')
  @Post('broker/projects/:id/towers')
  tower(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(saleProjectTowerSchema)) body: z.infer<typeof saleProjectTowerSchema>) {
    return this.projects.addTower(user, id, body.name);
  }

  @Roles('BROKER_ADMIN')
  @Post('broker/projects/:id/towers/:towerId/units')
  unit(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Param('towerId') towerId: string,
    @Body(new ZodPipe(saleProjectUnitSchema)) body: z.infer<typeof saleProjectUnitSchema>,
  ) {
    return this.projects.saveUnit(user, id, towerId, body);
  }

  @Roles('BROKER_ADMIN')
  @Patch('broker/projects/:id/towers/:towerId/units/:unitId')
  editUnit(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Param('towerId') towerId: string,
    @Param('unitId') unitId: string,
    @Body(new ZodPipe(saleProjectUnitSchema)) body: z.infer<typeof saleProjectUnitSchema>,
  ) {
    return this.projects.saveUnit(user, id, towerId, body, unitId);
  }

  @Public()
  @Get('public/projects/:slug/units')
  units(@Param('slug') slug: string) {
    return this.projects.publicUnits(slug);
  }

  @Roles('USER')
  @Get('me/project-reservations')
  myReservations(@CurrentUser() user: RequestUser) {
    return this.projects.reservations(user, 'customer');
  }

  @Roles('USER')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('me/project-reservations')
  request(@CurrentUser() user: RequestUser, @Body(new ZodPipe(projectReservationRequestSchema)) body: z.infer<typeof projectReservationRequestSchema>) {
    return this.projects.request(user, body);
  }

  @Roles('USER')
  @Post('me/project-reservations/:id/cancel')
  cancel(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.projects.cancel(user, id, 'customer');
  }

  @Roles('USER')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('me/project-reservations/:id/checkout')
  checkout(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.bookings.checkout(user, id);
  }

  @Roles('SUPER_ADMIN')
  @Post('admin/projects/:id/seller')
  verifySeller(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(
      new ZodPipe(
        z
          .object({
            accountId: z.string().trim().max(110),
            sellerName: z.string().trim().min(2).max(150),
            verifiedSellerAuthority: z.literal(true),
          })
          .strict(),
      ),
    )
    body: { accountId: string; sellerName: string; verifiedSellerAuthority: true },
  ) {
    return this.bookings.verifySeller(user, id, { accountId: body.accountId, sellerName: body.sellerName });
  }
}

@Controller()
export class ProjectBookingWebhookController {
  constructor(private readonly bookings: ProjectBookingsService) {}

  @Public()
  @HttpCode(200)
  @Post('webhooks/project-booking-stripe')
  stripe(@Req() request: Request & { rawBody?: Buffer }, @Headers('stripe-signature') signature?: string) {
    return this.bookings.webhook(request.rawBody, signature);
  }
}
