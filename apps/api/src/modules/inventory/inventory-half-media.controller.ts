import { Body, Controller, Get, Header, Param, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { inventoryHalfMediaReviewSchema, type InventoryHalfMediaReview } from '@brokeriq/shared';
import { CurrentUser, Public, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { InventoryHalfMediaService } from './inventory-half-media.service';

@Controller()
export class InventoryHalfMediaController {
  constructor(private readonly media: InventoryHalfMediaService) {}
  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Get('inventory/:id/half-media')
  @Header('Cache-Control', 'private, no-store')
  options(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.media.options(id, user);
  }
  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Get('inventory/:id/half-media/preview/:token')
  async preview(@Param('id') id: string, @Param('token') token: string, @CurrentUser() user: RequestUser, @Res() res: Response) {
    res.set('Cache-Control', 'private, no-store');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Content-Type-Options', 'nosniff');
    const data = await this.media.preview(id, token, user);
    return res.type(data.contentType).send(data.body);
  }
  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Post('inventory/:id/half-media')
  review(@Param('id') id: string, @Body(new ZodPipe(inventoryHalfMediaReviewSchema)) body: InventoryHalfMediaReview, @CurrentUser() user: RequestUser) {
    return this.media.review(id, body, user);
  }
  @Public()
  @Get('media/property-half/:token')
  async read(@Param('token') token: string, @Res() res: Response) {
    res.set('Cache-Control', 'private, no-store');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Content-Type-Options', 'nosniff');
    const data = await this.media.read(token);
    return res.type(data.contentType).send(data.body);
  }
}
