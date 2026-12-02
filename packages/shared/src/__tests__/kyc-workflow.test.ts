import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { kycReminderNextAt, kycReminderPreviewSchema, kycReminderScheduleSchema } from '../kyc-workflow';
test('KYC reminders require a target, an in-app record and a document request reason', () => {
  assert.equal(kycReminderPreviewSchema.safeParse({ memberIds: ['agent'], channels: ['IN_APP'], mode: 'REMIND' }).success, true);
  for (const body of [
    { memberIds: [], channels: ['IN_APP'], mode: 'REMIND' },
    { memberIds: ['agent'], channels: ['WHATSAPP'], mode: 'REMIND' },
    { memberIds: ['agent'], channels: ['IN_APP'], mode: 'REQUEST_DOCUMENTS' },
  ])
    assert.equal(kycReminderPreviewSchema.safeParse(body).success, false);
  assert.equal(kycReminderScheduleSchema.safeParse({ enabled: true, frequency: 'WEEKLY', channels: ['IN_APP', 'PUSH', 'EMAIL', 'WHATSAPP'] }).success, true);
});
test('reminder intervals preserve time and monthly schedules handle short months', () => {
  assert.equal(kycReminderNextAt('EVERY_3_DAYS', new Date('2026-12-02T05:00:00Z')).toISOString(), '2026-12-05T05:00:00.000Z');
  assert.equal(kycReminderNextAt('MONTHLY', new Date('2027-01-31T05:00:00Z')).toISOString(), '2027-02-28T05:00:00.000Z');
  assert.equal(kycReminderNextAt('MONTHLY', new Date('2028-01-31T05:00:00Z')).toISOString(), '2028-02-29T05:00:00.000Z');
});
