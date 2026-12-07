// Pin the round-2 Agent Card hash on-chain (setAgentURI) and verify the badge.
// Run after agent-card.json (round 2) is committed+pushed and served at CARD_URL.
import { readFileSync, writeFileSync, chmodSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  ConcordiumHdWallet, TransactionExpiry, AccountAddress, ContractAddress,
  ReceiveName, AccountTransactionType, buildAccountSigner, CcdAmount, Energy, Parameter, signTransaction,
} from "web-sdk9";
import { ConcordiumGRPCNodeClient, credentials } from "web-sdk9/nodejs";

const WALLET_FILE = "/home/hatch/workspace/frantic-and-agents/concordium-testnet-wallet.json";
const CARD_URL = "https://masboyalexandria.github.io/accountable-setpay/agent-card.json";
const wallet = JSON.parse(readFileSync(WALLET_FILE, "utf8"));
const saveWallet = () => { writeFileSync(WALLET_FILE, JSON.stringify(wallet, null, 1)); chmodSync(WALLET_FILE, 0o600); };

async function mcp(name, args) {
  const res = await fetch("https://agent-registry-mcp.concordium.com/mcp", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const j = await res.json();
  if (j.error) throw new Error(`MCP ${name}: ${JSON.stringify(j.error)}`);
  return JSON.parse(j.result?.content?.find((c) => c.type === "text")?.text);
}

// Hash the bytes actually served at the URL (what verifiers will see).
let servedHash = null;
for (let i = 0; i < 10; i++) {
  const served = Buffer.from(await (await fetch(CARD_URL, { cache: "no-store" })).arrayBuffer());
  servedHash = createHash("sha256").update(served).digest("hex");
  console.log(`attempt ${i}: served card sha256:`, servedHash);
  if (servedHash === wallet.cardHashRound2) break;
  await new Promise((r) => setTimeout(r, 15000));
}
console.log("expected:", wallet.cardHashRound2);
if (servedHash !== wallet.cardHashRound2) throw new Error("served card hash mismatch — push not live yet?");

const client = new ConcordiumGRPCNodeClient("grpc.testnet.concordium.com", 20000, credentials.createSsl(), { timeout: 30000 });
const hd = ConcordiumHdWallet.fromHex(wallet.seedAsHex, "Testnet");
const signer = buildAccountSigner(hd.getAccountSigningKey(0, wallet.identityIndex ?? 0, 0).toString("hex"));
const sender = AccountAddress.fromBase58(wallet.address);

const pin = await mcp("build_set_agent_uri", {
  network: "testnet", token_id: wallet.tokenId, agent_uri: CARD_URL,
  metadata_hash_hex: servedHash, sender: wallet.address,
});
console.log("build_set_agent_uri:", JSON.stringify(pin).slice(0, 400));
const { nonce } = await client.getNextAccountNonce(sender);
const tx = {
  type: AccountTransactionType.Update,
  header: { sender, nonce, expiry: TransactionExpiry.futureMinutes(10) },
  payload: {
    amount: CcdAmount.fromMicroCcd(0n),
    address: ContractAddress.create(pin.contract_address.index, pin.contract_address.subindex),
    receiveName: ReceiveName.fromString(pin.receive_name),
    message: Parameter.fromHexString(pin.parameter_hex),
    maxContractExecutionEnergy: Energy.create(60000n),
  },
};
const signature = await signTransaction(tx, signer);
const hash = await client.sendAccountTransaction(tx, signature);
console.log("setAgentURI tx:", hash.toString());
const summary = await client.waitForTransactionFinalization(hash, 180000);
console.log("finalized, summary type:", summary?.summary?.type ?? JSON.stringify(summary).slice(0, 200));
wallet.setAgentUriTx = hash.toString();
saveWallet();

const verify = await mcp("verify_agent_card", { network: "testnet", token_id: wallet.tokenId, fetch: true });
console.log("verify_agent_card:", JSON.stringify(verify).slice(0, 500));
const badge = await mcp("check_badge", { network: "testnet", id: wallet.tokenAddress });
console.log("check_badge:", JSON.stringify(badge).slice(0, 1200));
console.log("DONE");
