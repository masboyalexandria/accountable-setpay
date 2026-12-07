// Verify the demo's audit chain and read the anchor memo back from chain.
// Writes demo-proof.json from the audit log + on-chain read-back.
import { writeFileSync } from "node:fs";
import { ConcordiumGRPCNodeClient, credentials } from "web-sdk9/nodejs";
import { TransactionHash } from "web-sdk9";
import { verifyChain, readAudit } from "../src/audit.mjs";

const ANCHOR_TX = "01d9415b7c1d45b0eb76f2faae9c663ef2930fe3321a22206e46ca9c52d27e04";
const PAY_TX = "7d47e788ef9435323b2dd70c41d4e5ba6bfac0b27700a15dd1776965951804a7";

const client = new ConcordiumGRPCNodeClient("grpc.testnet.concordium.com", 20000, credentials.createSsl(), { timeout: 30000 });
const entries = readAudit();
const chain = verifyChain(entries);
console.log("audit chain:", JSON.stringify(chain));

const status = await client.getBlockItemStatus(TransactionHash.fromHexString(ANCHOR_TX));
const memoHex = status.outcome.summary.memo.memo;
const memoOnChain = Buffer.from(memoHex, "hex").toString("utf8");
console.log("anchor memo on-chain:", memoOnChain);
const expectedMemo = `setpay-audit/v1:1:${entries[0].hash}`;
console.log("memo matches audit entry 1:", memoOnChain === expectedMemo);

const payStatus = await client.getBlockItemStatus(TransactionHash.fromHexString(PAY_TX));
const ps = JSON.stringify(payStatus, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
console.log("payment tx status:", ps.slice(0, 300));

const proof = {
  verifiedAt: new Date().toISOString(),
  auditChain: chain,
  entries: entries.map((e) => ({ seq: e.seq, type: e.type, reason: e.reason ?? null, txHash: e.txHash ?? null, hash: e.hash })),
  anchorTx: ANCHOR_TX,
  anchorMemoOnChain: memoOnChain,
  anchorMemoMatchesAudit: memoOnChain === expectedMemo,
  paymentTx: PAY_TX,
};
writeFileSync(new URL("../demo-proof.json", import.meta.url).pathname, JSON.stringify(proof, null, 2));
console.log("demo-proof.json written");
