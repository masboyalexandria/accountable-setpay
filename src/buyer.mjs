// Accountable SetPay buyer: pays for agent data over x402 — but only after
// verifying the seller's CIS-8004 badge and passing owner guardrails.
// Every decision (pay or refuse) is written to the hash-chained audit log;
// settled payments anchor the chain head on-chain.
import { createHash } from "node:crypto";
import { ExactConcordiumScheme as ClientScheme } from "@x402/concordium/exact/client";
import { AccountAddress, buildBasicAccountSigner } from "web-sdk9";
import { checkBadge } from "./registry.mjs";
import { checkPayment, POLICY } from "./guardrails.mjs";
import { appendEntry, readAudit, spentTodayMicroCcd, anchorHead } from "./audit.mjs";

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64");
const unb64 = (s) => JSON.parse(Buffer.from(s, "base64").toString("utf8"));
const sha256hex = (s) => createHash("sha256").update(s).digest("hex");

export function buildBuyer({ buyerAddress, buyerKey, buyerBadge, client, signer, policy = POLICY }) {
  const scheme = new ClientScheme({
    accountAddress: AccountAddress.fromBase58(buyerAddress),
    signer: buildBasicAccountSigner(buyerKey),
  });

  async function buy(url) {
    const first = await fetch(url);
    if (first.status !== 402) throw new Error(`expected 402, got ${first.status}`);
    const paymentRequired = unb64(first.headers.get("payment-required"));
    const requirements = paymentRequired.accepts[0];
    const intent = {
      payTo: requirements.payTo,
      amountMicroCcd: BigInt(requirements.amount),
      asset: requirements.asset,
    };
    const requestHash = sha256hex(JSON.stringify({ url, requirements }));

    // 1. Counterparty badge verification (must be valid AND owned by payTo).
    const sellerBadge = requirements.extra?.sellerBadge;
    let badgeCheck = { badgeValid: false, ownerMatchesPayTo: false };
    if (sellerBadge) {
      const badge = await checkBadge(sellerBadge);
      badgeCheck = {
        badgeValid: badge.badge_valid === true,
        ownerMatchesPayTo: badge.on_chain?.owner_account === requirements.payTo,
        sellerTokenId: badge.token_id,
      };
    }
    if (!badgeCheck.badgeValid || !badgeCheck.ownerMatchesPayTo) {
      const entry = appendEntry({
        type: "refusal", reason: "counterparty badge verification failed",
        url, requestHash, payTo: intent.payTo, amountMicroCcd: intent.amountMicroCcd.toString(),
        buyerBadge, badgeCheck,
      });
      return { refused: true, reasons: ["counterparty badge verification failed"], entry };
    }

    // 2. Owner guardrails.
    const spent = spentTodayMicroCcd(readAudit());
    const verdict = checkPayment(intent, spent, policy);
    if (!verdict.ok) {
      const entry = appendEntry({
        type: "refusal", reason: "guardrail refusal", reasons: verdict.reasons,
        url, requestHash, payTo: intent.payTo, amountMicroCcd: intent.amountMicroCcd.toString(),
        buyerBadge, badgeCheck,
      });
      return { refused: true, reasons: verdict.reasons, entry };
    }

    // 3. Sign the x402 payment (sponsored: buyer pays price, facilitator pays gas).
    const { payload } = await scheme.createPaymentPayload(2, requirements);
    const paymentPayload = { x402Version: 2, resource: paymentRequired.resource, accepted: requirements, payload };
    const second = await fetch(url, { headers: { "PAYMENT-SIGNATURE": b64(paymentPayload) } });
    if (second.status !== 200) {
      const body = await second.text();
      const entry = appendEntry({
        type: "refusal", reason: `seller rejected payment (HTTP ${second.status})`, detail: body.slice(0, 300),
        url, requestHash, payTo: intent.payTo, amountMicroCcd: intent.amountMicroCcd.toString(),
        buyerBadge, badgeCheck,
      });
      return { refused: true, reasons: [`seller rejected payment (HTTP ${second.status})`], entry };
    }
    const settle = unb64(second.headers.get("payment-response"));
    const data = await second.json();

    // 4. Audit + on-chain anchor.
    const entry = appendEntry({
      type: "payment", url, requestHash, payTo: intent.payTo,
      amountMicroCcd: intent.amountMicroCcd.toString(), asset: intent.asset,
      buyerBadge, badgeCheck, txHash: settle.transaction,
    });
    const anchor = await anchorHead({ client, senderAddress: buyerAddress, signer });
    return { refused: false, data, settle, entry, anchor };
  }

  return { buy };
}
