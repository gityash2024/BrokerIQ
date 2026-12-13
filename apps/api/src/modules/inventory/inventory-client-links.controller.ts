import { Body, Controller, Get, Header, Param, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { inventoryClientLinkSchema, type InventoryClientLinkInput } from '@brokeriq/shared';
import { CurrentUser, Public, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { sendApprovedMedia } from './inventory-half-media.controller';
import { InventoryClientLinksService } from './inventory-client-links.service';

@Controller('inventory/client-links')
@Roles('BROKER_ADMIN', 'BROKER_AGENT')
export class InventoryClientLinksController {
  constructor(private readonly links: InventoryClientLinksService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() user: RequestUser) {
    return this.links.list(user);
  }
  @Post('preview')
  @Header('Cache-Control', 'private, no-store')
  preview(@Body(new ZodPipe(inventoryClientLinkSchema)) input: InventoryClientLinkInput, @CurrentUser() user: RequestUser) {
    return this.links.preview(input, user);
  }
  @Post()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  create(@Body(new ZodPipe(inventoryClientLinkSchema)) input: InventoryClientLinkInput, @CurrentUser() user: RequestUser) {
    return this.links.create(input, user);
  }
  @Post(':id/revoke')
  revoke(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.links.revoke(id, user);
  }
}
@Controller('public/inventory-client-links')
export class PublicInventoryClientLinksController {
  constructor(private readonly links: InventoryClientLinksService) {}
  @Public()
  @Get(':token')
  @Header('Cache-Control', 'private, no-store')
  @Header('Referrer-Policy', 'no-referrer')
  view(@Param('token') token: string) {
    return this.links.view(token);
  }
  @Public()
  @Get(':token/media/:file')
  async media(@Param('token') token: string, @Param('file') file: string, @Req() req: Request, @Res() res: Response) {
    res.set('Cache-Control', 'private, no-store');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Content-Type-Options', 'nosniff');
    return sendApprovedMedia(req, res, await this.links.readMedia(token, file));
  }
}
