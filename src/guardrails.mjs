// SetPay guardrails: the policy every payment intent must pass before signing.
// "Approve a ceiling, pay per use" — the owner approves limits once; the agent
// pays per call inside them, and anything outside is refused and audit-logged.

export const POLICY = {
  // Owner-approved ceiling per single payment: 2 CCD.
  perCallCeilingMicroCcd: 2_000_000n,
  // Owner-approved daily cap: 50 CCD per UTC day.
  dailyCapMicroCcd: 50_000_000n,
  // Only these payees may ever receive payment (seller agent account).
  payeeAllowlist: new Set([
    "371Mi8ZBqgefYXAv9gYNgRfB97LyfkNy1jzFkgT6VT6LYM2WVy", // Registry Data Seller (token 1975)
  ]),
  // Owner kill switch: when true, every payment is refused.
  killSwitch: false,
};

/**
 * @param intent {{ payTo: string, amountMicroCcd: bigint, asset: string }}
 * @param spentTodayMicroCcd {bigint} amount already settled today (from audit log)
 * @returns {{ ok: boolean, reasons: string[] }}
 */
export function checkPayment(intent, spentTodayMicroCcd, policy = POLICY) {
  const reasons = [];
  if (policy.killSwitch) reasons.push("kill switch is on");
  if (intent.asset !== "CCD") reasons.push(`asset ${intent.asset} is not CCD`);
  if (!policy.payeeAllowlist.has(intent.payTo)) reasons.push(`payee ${intent.payTo} is not on the allowlist`);
  if (intent.amountMicroCcd > policy.perCallCeilingMicroCcd) {
    reasons.push(`amount ${intent.amountMicroCcd} microCCD exceeds per-call ceiling ${policy.perCallCeilingMicroCcd}`);
  }
  if (spentTodayMicroCcd + intent.amountMicroCcd > policy.dailyCapMicroCcd) {
    reasons.push(`daily cap ${policy.dailyCapMicroCcd} microCCD would be exceeded (spent ${spentTodayMicroCcd})`);
  }
  return { ok: reasons.length === 0, reasons };
}
