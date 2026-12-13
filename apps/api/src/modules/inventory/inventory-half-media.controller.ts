import { Body, Controller, Get, Header, Param, Post, Req, Res } from '@nestjs/common';
import { chatMediaRange } from '../../common/media-byte-range';
import type { Request, Response } from 'express';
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
  async preview(@Param('id') id: string, @Param('token') token: string, @CurrentUser() user: RequestUser, @Req() req: Request, @Res() res: Response) {
    res.set('Cache-Control', 'private, no-store');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Content-Type-Options', 'nosniff');
    const data = await this.media.preview(id, token, user);
    return sendApprovedMedia(req, res, data);
  }
  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Post('inventory/:id/half-media')
  review(@Param('id') id: string, @Body(new ZodPipe(inventoryHalfMediaReviewSchema)) body: InventoryHalfMediaReview, @CurrentUser() user: RequestUser) {
    return this.media.review(id, body, user);
  }
  @Public()
  @Get('media/property-half/:token')
  async read(@Param('token') token: string, @Req() req: Request, @Res() res: Response) {
    res.set('Cache-Control', 'private, no-store');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Content-Type-Options', 'nosniff');
    const data = await this.media.read(token);
    return sendApprovedMedia(req, res, data);
  }
}

/** Called only after the same current grant/privacy authorization as a complete response. */
export function sendApprovedMedia(req: Request, res: Response, data: { body: Buffer; contentType: string }) {
  res.type(data.contentType);
  if (data.contentType.startsWith('video/')) {
    res.set('Accept-Ranges', 'bytes');
    // No ETag is exposed for these expiring renditions; If-Range falls back to full bytes.
    if (req.headers.range && !req.headers['if-range']) {
      const range = chatMediaRange(req.headers.range, data.body.length);
      if (!range) return res.status(416).set('Content-Range', `bytes */${data.body.length}`).set('Content-Length', '0').end();
      return res
        .status(206)
        .set('Content-Range', `bytes ${range.start}-${range.end}/${data.body.length}`)
        .set('Content-Length', String(range.end - range.start + 1))
        .end(data.body.subarray(range.start, range.end + 1));
    }
  }
  return res.send(data.body);
}
