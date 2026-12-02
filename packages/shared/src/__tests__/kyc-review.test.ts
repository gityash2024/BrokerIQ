import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { canReviewPersonalKyc } from '../kyc-review';

test('pending team submissions expose review actions to the existing authorised roles', () => {
  const agent = { id: 'agent', role: 'BROKER_AGENT', kycStatus: 'PENDING', kycDocuments: [{ id: 'submitted' }] };
  const admin = { id: 'admin', role: 'BROKER_ADMIN' };
  assert.equal(canReviewPersonalKyc(admin, agent), true);
  assert.equal(canReviewPersonalKyc(admin, { ...agent, role: 'SUB_BROKER_ADMIN' }), true);
  assert.equal(canReviewPersonalKyc({ id: 'delegated', role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['kyc:approve'] }, agent), true);
  assert.equal(canReviewPersonalKyc({ id: 'super', role: 'SUPER_ADMIN' }, { ...agent, role: 'BROKER_ADMIN' }), true);
});

test('review actions never permit self-review, missing submissions, reviewed records or unauthorised roles', () => {
  const agent = { id: 'agent', role: 'BROKER_AGENT', kycStatus: 'PENDING', kycDocuments: [{}] };
  const admin = { id: 'admin', role: 'BROKER_ADMIN' };
  assert.equal(canReviewPersonalKyc({ id: 'agent', role: 'SUPER_ADMIN' }, agent), false);
  assert.equal(canReviewPersonalKyc(admin, { ...agent, kycDocuments: [] }), false);
  for (const status of ['VERIFIED', 'REJECTED', 'UNVERIFIED']) assert.equal(canReviewPersonalKyc(admin, { ...agent, kycStatus: status }), false);
  assert.equal(canReviewPersonalKyc(admin, { ...agent, role: 'BROKER_ADMIN' }), false);
  assert.equal(canReviewPersonalKyc({ ...admin, rolePermissions: ['kyc:view'] }, agent), false);
  assert.equal(canReviewPersonalKyc({ id: 'delegated', role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['kyc:view'] }, agent), false);
  assert.equal(
    canReviewPersonalKyc({ id: 'delegated', role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['kyc:approve'] }, { ...agent, role: 'SUB_BROKER_ADMIN' }),
    false,
  );
  assert.equal(canReviewPersonalKyc({ id: 'peer', role: 'BROKER_AGENT' }, agent), false);
});

test('verified rejection is explicit and retains existing role and self-review boundaries', async () => {
  const { canRejectVerifiedKyc } = await import('../kyc-review');
  const subject = { id: 'agent', role: 'BROKER_AGENT', kycStatus: 'VERIFIED', kycDocuments: [{}] };
  assert.equal(canRejectVerifiedKyc({ id: 'admin', role: 'BROKER_ADMIN' }, subject), true);
  assert.equal(canRejectVerifiedKyc({ id: 'agent', role: 'BROKER_ADMIN' }, subject), false);
  assert.equal(canRejectVerifiedKyc({ id: 'admin', role: 'BROKER_ADMIN', rolePermissions: ['kyc:view'] }, subject), false);
  assert.equal(canRejectVerifiedKyc({ id: 'admin', role: 'BROKER_ADMIN' }, { ...subject, kycDocuments: [] }), false);
});
