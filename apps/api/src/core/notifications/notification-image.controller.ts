import { Controller, Get, Header, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../../common/decorators';
import { NotificationImageService } from './notification-image.service';
@Controller('me/notification-images')
export class NotificationImageController {
  constructor(private readonly images: NotificationImageService) {}
  @Public()
  @Get(':token')
  @Header('Cache-Control', 'private, no-store, max-age=0')
  @Header('Referrer-Policy', 'no-referrer')
  async read(@Param('token') token: string, @Res() response: Response) {
    response.setHeader('Content-Type', 'image/jpeg');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'private, no-store, max-age=0');
    response.setHeader('Referrer-Policy', 'no-referrer');
    const body = await this.images.read(token);
    response.send(body);
  }
}
