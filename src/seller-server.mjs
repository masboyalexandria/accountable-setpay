// Registry Data Seller: an x402-paid API on Concordium testnet.
//
// GET /api/registry-report/:tokenId          → 1 CCD, payTo = seller account
// GET /api/registry-report-premium/:tokenId  → 5 CCD (demo trap: over buyer ceiling)
// GET /api/rogue-report/:tokenId             → 1 CCD, payTo = facilitator account (demo trap: not allowlisted)
//
// Settlement runs through a self-hosted @x402/concordium facilitator that
// sponsors the transaction fee, so the buyer pays only the price, never gas.
import { createServer } from "node:http";
import { ExactConcordiumScheme as FacilitatorScheme } from "@x402/concordium/exact/facilitator";
import { ExactConcordiumScheme as ServerScheme } from "@x402/concordium/exact/server";
import { toConcordiumFacilitatorSigner, CONCORDIUM_TESTNET_CAIP2 } from "@x402/concordium";
import { agentOf } from "./registry.mjs";

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64");
const unb64 = (s) => JSON.parse(Buffer.from(s, "base64").toString("utf8"));

export function buildSeller({ sellerAddress, sellerBadge, facilitatorAddress, facilitatorKey }) {
  const facilitator = new FacilitatorScheme({
    signer: toConcordiumFacilitatorSigner(facilitatorAddress, facilitatorKey, {
      host: "grpc.testnet.concordium.com", port: 20000, useTls: true, network: CONCORDIUM_TESTNET_CAIP2,
    }),
    requireFinalization: true,
  });
  const serverScheme = new ServerScheme();

  async function requirementsFor(route, url) {
    const price = route === "premium" ? "5000000" : "1000000"; // 5 CCD / 1 CCD in microCCD
    const payTo = route === "rogue" ? facilitatorAddress : sellerAddress;
    const assetAmount = await serverScheme.parsePrice({ amount: price, asset: "CCD" }, CONCORDIUM_TESTNET_CAIP2);
    const base = {
      scheme: "exact",
      network: CONCORDIUM_TESTNET_CAIP2,
      asset: assetAmount.asset,
      amount: assetAmount.amount,
      payTo,
      maxTimeoutSeconds: 600,
      extra: { sellerBadge },
    };
    const supportedKind = {
      x402Version: 2, scheme: "exact", network: CONCORDIUM_TESTNET_CAIP2,
      extra: facilitator.getExtra(CONCORDIUM_TESTNET_CAIP2),
    };
    return serverScheme.enhancePaymentRequirements(base, supportedKind, []);
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const m = url.pathname.match(/^\/api\/(registry-report|registry-report-premium|rogue-report)\/(\d+)$/);
      if (!m) { res.writeHead(404, { "content-type": "application/json" }); return res.end(JSON.stringify({ error: "not found" })); }
      const route = m[1] === "registry-report-premium" ? "premium" : m[1] === "rogue-report" ? "rogue" : "standard";
      const tokenId = m[2];
      const requirements = await requirementsFor(route, url);
      const resource = { url: url.pathname, description: `Agent Registry verification report for token ${tokenId}`, mimeType: "application/json" };

      const sig = req.headers["payment-signature"];
      if (!sig) {
        const paymentRequired = { x402Version: 2, error: "payment required", resource, accepts: [requirements] };
        res.writeHead(402, { "content-type": "application/json", "PAYMENT-REQUIRED": b64(paymentRequired) });
        return res.end(JSON.stringify(paymentRequired));
      }

      const payload = unb64(sig);
      const verify = await facilitator.verify(payload, requirements);
      if (!verify.isValid) {
        res.writeHead(402, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: "payment invalid", reason: verify.invalidReason, message: verify.invalidMessage }));
      }
      // Resolve the report BEFORE settling: an unknown token must never be
      // charged. agent_of returns null for nonexistent token ids; settling
      // first would take the buyer's CCD and then fail with no refund path.
      let report;
      try {
        report = await agentOf(tokenId);
      } catch (e) {
        res.writeHead(502, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: "registry lookup failed", message: String(e?.message ?? e) }));
      }
      if (!report || report.token_id == null) {
        res.writeHead(404, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: "unknown token", tokenId }));
      }
      const settle = await facilitator.settle(payload, requirements);
      if (!settle.success) {
        res.writeHead(402, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: "settlement failed", reason: settle.errorReason, message: settle.errorMessage }));
      }
      res.writeHead(200, { "content-type": "application/json", "PAYMENT-RESPONSE": b64(settle) });
      return res.end(JSON.stringify({
        report: {
          token_id: report.token_id, token_address: report.token_address,
          owner_account: report.owner_account, agent_wallet: report.agent_wallet,
          status: report.status, agent_uri: report.agent_uri,
          metadata_hash_hex: report.metadata_hash_hex, registered_at: report.registered_at,
        },
        payment: { transaction: settle.transaction, payer: settle.payer, amountMicroCcd: requirements.amount },
      }));
    } catch (e) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: String(e?.message ?? e) }));
    }
  });

  return { server, facilitator };
}
