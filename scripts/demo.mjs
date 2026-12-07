// End-to-end demo: Accountable SetPay buys a registry report over x402,
// refuses an over-ceiling price and a non-allowlisted payee, and anchors its
// hash-chained audit log on Concordium testnet.
//
// Run: node scripts/demo.mjs
// Secrets stay in the wallet file (chmod 600). Never printed.
import { readFileSync, writeFileSync } from "node:fs";
import { ConcordiumHdWallet, buildAccountSigner, TransactionHash } from "web-sdk9";
import { ConcordiumGRPCNodeClient, credentials } from "web-sdk9/nodejs";
import { buildSeller } from "../src/seller-server.mjs";
import { buildBuyer } from "../src/buyer.mjs";
import { verifyChain, readAudit } from "../src/audit.mjs";

const WALLET_FILE = "/home/hatch/workspace/frantic-and-agents/concordium-testnet-wallet.json";
const wallet = JSON.parse(readFileSync(WALLET_FILE, "utf8"));
const hd = ConcordiumHdWallet.fromHex(wallet.seedAsHex, "Testnet");
const keyFor = (credNumber) => hd.getAccountSigningKey(0, wallet.identityIndex ?? 0, credNumber).toString("hex");
const client = new ConcordiumGRPCNodeClient("grpc.testnet.concordium.com", 20000, credentials.createSsl(), { timeout: 30000 });

const { server } = buildSeller({
  sellerAddress: wallet.sellerAddress,
  sellerBadge: wallet.sellerBadge,
  facilitatorAddress: wallet.facilitatorAddress,
  facilitatorKey: keyFor(wallet.facilitatorAddressCredNumber),
});
await new Promise((r) => server.listen(4021, r));
console.log("seller listening on http://localhost:4021");

const buyer = buildBuyer({
  buyerAddress: wallet.address,
  buyerKey: keyFor(0),
  buyerBadge: wallet.tokenAddress,
  client,
  signer: buildAccountSigner(keyFor(0)),
});

const proof = { ranAt: new Date().toISOString(), cases: [] };
async function runCase(name, path) {
  console.log(`\n=== CASE: ${name} ===`);
  const t0 = Date.now();
  const result = await buyer.buy(`http://localhost:4021${path}`);
  const ms = Date.now() - t0;
  if (result.refused) {
    console.log(`REFUSED (${ms} ms):`, result.reasons.join("; "));
    proof.cases.push({ name, outcome: "refused", reasons: result.reasons, ms, auditSeq: result.entry.seq });
  } else {
    console.log(`PAID (${ms} ms) tx:`, result.settle.transaction);
    console.log("report:", JSON.stringify(result.data.report));
    console.log("audit anchor tx:", result.anchor.txHash, "memo:", result.anchor.memo);
    proof.cases.push({
      name, outcome: "paid", ms, txHash: result.settle.transaction,
      anchorTxHash: result.anchor.txHash, anchorMemo: result.anchor.memo,
      auditSeq: result.entry.seq, report: result.data.report,
    });
  }
  return result;
}

await runCase("buy registry report for token 1968 (1 CCD)", "/api/registry-report/1968");
await runCase("premium report priced 5 CCD (over 2 CCD ceiling)", "/api/registry-report-premium/1968");
await runCase("rogue report, payTo not allowlisted", "/api/rogue-report/1968");

// Verify the audit chain locally and the anchor memo on-chain.
const chain = verifyChain(readAudit());
console.log("\naudit chain:", JSON.stringify(chain));
proof.auditChain = chain;
const paidCase = proof.cases.find((c) => c.outcome === "paid");
if (paidCase) {
  const status = await client.getBlockItemStatus(TransactionHash.fromHexString(paidCase.anchorTxHash));
  const memoHex = status.outcome.summary.memo.memo;
  const memoOnChain = Buffer.from(memoHex, "hex").toString("utf8");
  proof.anchorMemoOnChain = memoOnChain === paidCase.anchorMemo;
  console.log("anchor memo on-chain:", memoOnChain, "| matches:", proof.anchorMemoOnChain);
}
writeFileSync(new URL("../demo-proof.json", import.meta.url).pathname, JSON.stringify(proof, null, 2));
console.log("\nproof written to demo-proof.json");
server.close();
process.exit(0);
