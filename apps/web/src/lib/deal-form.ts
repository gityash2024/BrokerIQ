/** A title/notes edit must preserve fixed commissions as well as percentage agreements. */
export function dealCommissionPayload(
  input: { mode: 'FIXED' | 'PERCENT'; dealValue: string | number; percentage: string | number | null; amount: string | number | null },
  original?: { dealValue: number; commissionPct?: number | null; commissionAmount?: number | null },
) {
  if (input.mode === 'FIXED') return { commissionPct: null, commissionAmount: input.amount === '' || input.amount == null ? null : Number(input.amount) };
  const commissionPct = input.percentage === '' || input.percentage == null ? null : Number(input.percentage);
  const preserveAgreement =
    original &&
    Number(input.dealValue) === original.dealValue &&
    commissionPct === original.commissionPct &&
    Number(input.amount) === original.commissionAmount;
  return {
    commissionPct,
    commissionAmount: preserveAgreement
      ? (original.commissionAmount ?? null)
      : commissionPct == null
        ? null
        : Math.round(Number(input.dealValue) * commissionPct) / 100,
  };
}
