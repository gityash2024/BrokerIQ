import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiTags } from '@nestjs/swagger';
import {
  changePasswordSchema,
  googleLoginSchema,
  loginSchema,
  otpRequestSchema,
  otpVerifySchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
  type AuthUser,
} from '@brokeriq/shared';
import { AuthService } from './auth.service';
import { CurrentUser, Public, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { z } from 'zod';

const meta = (req: any) => ({ ip: (req.headers['x-forwarded-for']?.split(',')[0] ?? req.ip)?.trim(), userAgent: req.headers['user-agent'] });

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('register')
  register(@Body(new ZodPipe(registerSchema)) body: z.infer<typeof registerSchema>, @Req() req: any) {
    return this.auth.register(body, meta(req));
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('login')
  login(@Body(new ZodPipe(loginSchema)) body: z.infer<typeof loginSchema>, @Req() req: any) {
    return this.auth.login(body.email, body.password, meta(req), body.client === 'mobile' ? 'MOBILE' : undefined);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('login/select-role')
  selectRole(
    @Body(
      new ZodPipe(
        z
          .object({
            challenge: z.string().min(32).max(4096),
            role: z.enum(['SUPER_ADMIN', 'BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT', 'PROPERTY_OWNER', 'USER', 'MODERATOR', 'SUPPORT']),
          })
          .strict(),
      ),
    )
    body: { challenge: string; role: AuthUser['role'] },
    @Req() req: any,
  ) {
    return this.auth.selectLoginRole(body.challenge, body.role, meta(req));
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('login/otp/verify')
  verifyLoginOtp(
    @Body(
      new ZodPipe(
        z.object({ challenge: z.string().min(32).max(128), code: z.string().regex(/^\d{6}$/), factor: z.literal('EMAIL').default('EMAIL') }).strict(),
      ),
    )
    body: { challenge: string; code: string },
    @Req() req: any,
  ) {
    return this.auth.verifyLoginOtp(body.challenge, body.code, meta(req));
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Post('login/otp/resend')
  resendLoginOtp(@Body(new ZodPipe(z.object({ challenge: z.string().min(32).max(128) }).strict())) body: { challenge: string }, @Req() req: any) {
    return this.auth.resendLoginOtp(body.challenge, meta(req));
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Post('otp/request')
  requestOtp(@Body(new ZodPipe(otpRequestSchema)) body: z.infer<typeof otpRequestSchema>) {
    return this.auth.requestOtp(body.email, body.purpose);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('otp/verify')
  verifyOtp(@Body(new ZodPipe(otpVerifySchema)) body: z.infer<typeof otpVerifySchema>, @Req() req: any) {
    return this.auth.verifyOtp(body, meta(req));
  }

  @Public()
  @HttpCode(200)
  @Post('google')
  google(@Body(new ZodPipe(googleLoginSchema)) body: z.infer<typeof googleLoginSchema>, @Req() req: any) {
    return this.auth.google(body.idToken, body.accountType, meta(req), body.inviteCode, body.ref, body.client === 'mobile');
  }

  @Public()
  @HttpCode(200)
  @Post('refresh')
  refresh(@Body(new ZodPipe(refreshSchema)) body: z.infer<typeof refreshSchema>, @Req() req: any) {
    return this.auth.refresh(body.refreshToken, meta(req));
  }

  @Public()
  @HttpCode(200)
  @Post('logout')
  logout(@Body() body: { refreshToken?: string }) {
    return this.auth.logout(body?.refreshToken);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Post('password/reset')
  reset(@Body(new ZodPipe(resetPasswordSchema)) body: z.infer<typeof resetPasswordSchema>) {
    return this.auth.resetPassword(body.email, body.code, body.password);
  }

  @HttpCode(200)
  @Post('password/change')
  change(@CurrentUser() user: RequestUser, @Body(new ZodPipe(changePasswordSchema)) body: z.infer<typeof changePasswordSchema>) {
    return this.auth.changePassword(user.id, body.currentPassword, body.newPassword);
  }

  @Get('me')
  me(@CurrentUser() user: RequestUser) {
    return this.auth.me(user.id);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('sessions/replace')
  replaceSession(
    @Body(new ZodPipe(z.object({ challenge: z.string().min(20).max(4096), sessionId: z.string().min(1).max(100) }).strict()))
    body: { challenge: string; sessionId: string },
    @Req() req: any,
  ) {
    return this.auth.replaceSession(body.challenge, body.sessionId, meta(req));
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('connect-link/start')
  startConnectLink(@Body(new ZodPipe(z.object({ verifierHash: z.string().regex(/^[a-f0-9]{64}$/) }).strict())) body: { verifierHash: string }) {
    return this.auth.startConnectLink(body.verifierHash);
  }

  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @HttpCode(200)
  @Post('connect-link/approve')
  approveConnectLink(
    @CurrentUser() user: RequestUser,
    @Body(new ZodPipe(z.object({ id: z.uuid(), code: z.string().regex(/^\d{6}$/) }).strict())) body: { id: string; code: string },
    @Req() req: { sessionId: string },
  ) {
    return this.auth.approveConnectLink(user, req.sessionId, body.id, body.code);
  }

  @Public()
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @HttpCode(200)
  @Post('connect-link/exchange')
  exchangeConnectLink(
    @Body(new ZodPipe(z.object({ id: z.uuid(), verifier: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict()))
    body: { id: string; verifier: string },
    @Req() req: any,
  ) {
    return this.auth.exchangeConnectLink(body.id, body.verifier, meta(req));
  }

  @Get('sessions')
  sessions(@CurrentUser() user: RequestUser) {
    return this.auth.listSessions(user.id);
  }

  @HttpCode(200)
  @Post('sessions/revoke')
  revokeSession(
    @CurrentUser() user: RequestUser,
    @Body(new ZodPipe(z.object({ sessionId: z.string().min(1).max(100) }).strict())) body: { sessionId: string },
  ) {
    return this.auth.revokeSession(user.id, body.sessionId);
  }
}
