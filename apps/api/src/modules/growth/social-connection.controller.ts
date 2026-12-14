import { Throttle } from '@nestjs/throttler';
import { Body, Controller, Delete, Get, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentUser, Public, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { env } from '../../config/env';
import { BufferConnectionService } from './buffer-connection.service';
@Controller()
export class SocialConnectionController {
  constructor(private readonly connection: BufferConnectionService) {}
  @Roles('BROKER_ADMIN', 'BROKER_AGENT', 'SUB_BROKER_ADMIN') @Get('broker/social/connection') status(@CurrentUser() u: RequestUser) {
    return this.connection.status(u);
  }
  @Roles('BROKER_ADMIN') @Throttle({ default: { limit: 6, ttl: 60000 } }) @Post('broker/social/connection/begin') begin(
    @CurrentUser() u: RequestUser,
    @Req() r: { sessionId?: string },
    @Body(new ZodPipe(z.object({ native: z.boolean().default(false) }).strict())) b: { native: boolean },
  ) {
    return this.connection.begin(u, r.sessionId, b.native);
  }
  @Roles('BROKER_ADMIN') @Post('broker/social/connection/organization') select(
    @CurrentUser() u: RequestUser,
    @Body(new ZodPipe(z.object({ organizationId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/) }))) b: { organizationId: string },
  ) {
    return this.connection.select(u, b.organizationId);
  }
  @Roles('BROKER_ADMIN') @Delete('broker/social/connection') disconnect(@CurrentUser() u: RequestUser) {
    return this.connection.disconnect(u);
  }
  @Public() @Get('webhooks/social/buffer/callback') async complete(@Query('state') state: string, @Query('code') code: string, @Res() res: Response) {
    const native = await this.connection.callbackIsNative(state ?? '');
    let outcome = 'connected';
    try {
      await this.connection.complete(state ?? '', code ?? '');
    } catch {
      outcome = 'connection_failed';
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (native) return res.redirect(303, `brokeriq://social?connection=${outcome}`);
    return res.redirect(303, `${env().PUBLIC_WEB_URL.replace(/\/$/, '')}/broker/social?connection=${outcome}`);
  }
}
