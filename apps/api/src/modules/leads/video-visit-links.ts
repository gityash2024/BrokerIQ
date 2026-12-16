import { NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { SiteVisit } from '@prisma/client';
import { signId, verifySignedId } from '../../common/utils';
import { env } from '../../config/env';

type VideoVisit = Pick<SiteVisit, 'id' | 'mode' | 'status' | 'meetingUrl' | 'scheduledAt'>;
const PURPOSE = 'video-visit-invitation';
const minute = 60_000;
const windowFor = (visit: VideoVisit) => ({
  opensAt: new Date(visit.scheduledAt.getTime() - 15 * minute),
  closesAt: new Date(visit.scheduledAt.getTime() + 120 * minute),
});
const generation = (url: string) => createHash('sha256').update(url).digest('base64url').slice(0, 22);

export function videoVisitIdentity(token: string) {
  const value = verifySignedId(PURPOSE, token);
  const match = /^([a-zA-Z0-9_-]{1,80})~([a-zA-Z0-9_-]{22})$/.exec(value ?? '');
  if (!match) throw new NotFoundException('Video invitation is unavailable');
  return { id: match[1], version: match[2] };
}

export function videoVisitAccess(visit: VideoVisit | null, invite = false, version?: string, now = new Date()) {
  if (
    !visit ||
    visit.mode !== 'VIDEO' ||
    !['SCHEDULED', 'CONFIRMED'].includes(visit.status) ||
    !visit.meetingUrl ||
    !/^https:\/\/meet\.jit\.si\/BrokerIQ-[A-Za-z0-9]{8,24}$/.test(visit.meetingUrl)
  ) {
    throw new NotFoundException('Video visit is unavailable');
  }
  const revision = generation(visit.meetingUrl);
  const { opensAt, closesAt } = windowFor(visit);
  if ((version && version !== revision) || now >= closesAt) throw new NotFoundException('Video invitation is unavailable');
  const url = invite ? env().PUBLIC_WEB_URL.replace(/\/$/, '') + '/v/' + signId(PURPOSE, `${visit.id}~${revision}`) : null;
  return { scheduledAt: visit.scheduledAt, opensAt, closesAt, inviteUrl: url, joinUrl: now >= opensAt ? visit.meetingUrl : null };
}
