import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { randomInt } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CurrentUser, Feature, type RequestUser } from '../../common/decorators';
import { env } from '../../config/env';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 7 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
/** Thank-you levels shown on the profile (recognition only — no money). */
export const referralBadge = (signups: number) => (signups >= 20 ? 'Champion' : signups >= 5 ? 'Connector' : signups >= 1 ? 'Helper' : null);

/** "दोस्तों को बुलाएँ": personal invite link + how many friends joined / moved in through it. */
@ApiTags('referrals')
@Feature('referrals')
@Controller('me/referral')
export class ReferralsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async mine(@CurrentUser() user: RequestUser) {
    const code = await this.personalCode(user.id);
    const friends = await this.prisma.user.findMany({
      where: { referredById: user.id, id: { not: user.id }, deletedAt: null, status: 'ACTIVE' },
      select: { id: true, emailVerified: true },
    });
    const ids = friends.filter((friend) => friend.emailVerified).map((friend) => friend.id);
    const [visited, movedIn] = ids.length
      ? await Promise.all([
          this.prisma.siteVisit.groupBy({ by: ['tenantUserId'], where: { tenantUserId: { in: ids }, status: 'COMPLETED' } }),
          this.prisma.tenancy.groupBy({ by: ['tenantUserId'], where: { tenantUserId: { in: ids }, startDate: { lte: new Date() } } }),
        ])
      : [[], []];
    return {
      code,
      url: `${env().PUBLIC_WEB_URL.replace(/\/$/, '')}/signup?ref=${code}`,
      signups: friends.length,
      verifiedSignups: ids.length,
      visited: visited.length,
      movedIn: movedIn.length,
      badge: referralBadge(ids.length),
    };
  }

  private async personalCode(userId: string) {
    const where = { id: userId };
    const select = { referralCode: true };
    const existing = await this.prisma.user.findUniqueOrThrow({ where, select });
    if (existing.referralCode) return existing.referralCode;
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newCode();
      try {
        const assigned = await this.prisma.user.updateMany({ where: { ...where, referralCode: null }, data: { referralCode: code } });
        if (assigned.count) return code;
        const current = await this.prisma.user.findUniqueOrThrow({ where, select });
        if (current.referralCode) return current.referralCode;
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
      }
    }
    throw new ServiceUnavailableException('Could not create your invite link. Please try again.');
  }
}
