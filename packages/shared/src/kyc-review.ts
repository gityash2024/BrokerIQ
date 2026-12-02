/** UI eligibility only. The API independently checks firm scope and the exact submission. */
export function canReviewPersonalKyc(
  actor: { id: string; role: string; delegatedPermissions?: readonly string[] | null; rolePermissions?: readonly string[] | null },
  subject: { id: string; role: string; kycStatus?: string; kycDocuments?: readonly unknown[] },
) {
  if (actor.id === subject.id || subject.kycStatus !== 'PENDING' || !subject.kycDocuments?.length) return false;
  if (actor.role === 'SUPER_ADMIN') return true;
  if (actor.rolePermissions && !actor.rolePermissions.includes('kyc:approve')) return false;
  if (actor.role === 'BROKER_ADMIN') return subject.role === 'BROKER_AGENT' || subject.role === 'SUB_BROKER_ADMIN';
  return actor.role === 'SUB_BROKER_ADMIN' && subject.role === 'BROKER_AGENT' && !!actor.delegatedPermissions?.includes('kyc:approve');
}
