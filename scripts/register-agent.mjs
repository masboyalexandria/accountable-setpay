// Register Accountable SetPay in the Concordium Agent Registry (CIS-8004 testnet),
// then complete badge round 2 (embed badge in card, pin new hash, verify).
// Secrets: seed only in ~/workspace/frantic-and-agents/concordium-testnet-wallet.json. Never printed.
import { readFileSync, writeFileSync, chmodSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  ConcordiumHdWallet,
  TransactionExpiry,
  AccountAddress,
  ContractAddress,
  ReceiveName,
  AccountTransactionType,
  buildAccountSigner, CcdAmount, Energy, Parameter,
  signTransaction,
} from "web-sdk9";
import { ConcordiumGRPCNodeClient, credentials } from "web-sdk9/nodejs";

const WALLET_FILE = "/home/hatch/workspace/frantic-and-agents/concordium-testnet-wallet.json";
const CARD_URL = "https://raw.githubusercontent.com/masboyalexandria/accountable-setpay/main/agent-card.json";
const CARD_PATH = new URL("../agent-card.json", import.meta.url).pathname;

const wallet = JSON.parse(readFileSync(WALLET_FILE, "utf8"));
const saveWallet = () => { writeFileSync(WALLET_FILE, JSON.stringify(wallet, null, 1)); chmodSync(WALLET_FILE, 0o600); };
const address = wallet.address;
console.log("agent account:", address);

async function mcp(name, args) {
  const res = await fetch("https://agent-registry-mcp.concordium.com/mcp", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const j = await res.json();
  if (j.error) throw new Error(`MCP ${name}: ${JSON.stringify(j.error)}`);
  const text = j.result?.content?.find((c) => c.type === "text")?.text;
  return JSON.parse(text);
}

const client = new ConcordiumGRPCNodeClient("grpc.testnet.concordium.com", 20000, credentials.createSsl(), { timeout: 30000 });
const hd = ConcordiumHdWallet.fromHex(wallet.seedAsHex, "Testnet");
const signingKey = hd.getAccountSigningKey(0, wallet.identityIndex ?? 0, 0).toString("hex");
const signer = buildAccountSigner(signingKey);
const sender = AccountAddress.fromBase58(address);

async function sendUpdate(contractIndex, receiveName, parameterHex, energy) {
  const { nonce } = await client.getNextAccountNonce(sender);
  const tx = {
    type: AccountTransactionType.Update,
    header: { sender, nonce, expiry: TransactionExpiry.futureMinutes(10) },
    payload: {
      amount: CcdAmount.fromMicroCcd(0n),
      address: ContractAddress.create(contractIndex, 0),
      receiveName: ReceiveName.fromString(receiveName),
      message: Parameter.fromHexString(parameterHex),
      maxContractExecutionEnergy: Energy.create(energy),
    },
  };
  const signature = await signTransaction(tx, signer);
  const hash = await client.sendAccountTransaction(tx, signature);
  console.log(`submitted ${receiveName} tx:`, hash.toString());
  const summary = await client.waitForTransactionFinalization(hash, 180000);
  return { hash: hash.toString(), summary };
}

function findTokenId(summary) {
  const s = JSON.stringify(summary, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  const m = s.match(/"tokenId"\s*:\s*"?(\d+)"?/) ?? s.match(/token_id[^0-9]*(\d+)/);
  return m ? m[1] : null;
}

// --- Round 1: register (skip if already registered) ---
if (!wallet.tokenId && wallet.registerTx) {
  console.log("register tx already finalized:", wallet.registerTx, "— recovering token id");
  const byOwner = await mcp("agents_by_owner", { network: "testnet", owner_account: address });
  console.log("agents_by_owner:", JSON.stringify(byOwner).slice(0, 600));
  const agents = byOwner.agents ?? byOwner;
  wallet.tokenId = String(agents[agents.length - 1].token_id);
  wallet.tokenAddress = agents[agents.length - 1].token_address;
  saveWallet();
}
if (!wallet.tokenId) {
  const cardBytes = readFileSync(CARD_PATH);
  const cardHash = createHash("sha256").update(cardBytes).digest("hex");
  console.log("card sha256:", cardHash);
  const reg = await mcp("build_register", {
    network: "testnet", sender: address, agent_uri: CARD_URL, metadata_hash_hex: cardHash,
  });
  console.log("build_register:", reg.receive_name, "contract", JSON.stringify(reg.contract_address));
  const { hash, summary } = await sendUpdate(reg.contract_address.index, reg.receive_name, reg.parameter_hex, 60000n);
  console.log("register finalized, summary type:", summary?.summary?.type ?? JSON.stringify(summary).slice(0, 200));
  wallet.registerTx = hash;
  saveWallet();
  let tokenId = findTokenId(summary);
  if (!tokenId) {
    const byOwner = await mcp("agents_by_owner", { network: "testnet", owner_account: address });
    console.log("agents_by_owner:", JSON.stringify(byOwner).slice(0, 500));
    const agents = byOwner.agents ?? byOwner;
    tokenId = String(agents[agents.length - 1].token_id);
    wallet.tokenAddress = agents[agents.length - 1].token_address;
  }
  wallet.tokenId = tokenId;
  saveWallet();
  console.log("TOKEN ID:", tokenId);
} else {
  console.log("already registered, token id:", wallet.tokenId);
}

// --- Resolve token address (badge) ---
if (!wallet.tokenAddress) {
  const agent = await mcp("agent_of", { network: "testnet", token_id: wallet.tokenId });
  console.log("agent_of:", JSON.stringify(agent).slice(0, 600));
  wallet.tokenAddress = agent.token_address ?? agent.agent?.token_address;
  saveWallet();
}
console.log("TOKEN ADDRESS (badge):", wallet.tokenAddress);

// --- Round 2: regenerate card with token_id, host, pin hash ---
const card2 = await mcp("build_agent_card", {
  network: "testnet",
  name: "Accountable SetPay",
  description: "Accountable SetPay is a guardrailed payment agent on Concordium testnet. It pays other agents and APIs over x402 with sponsored transactions, verifies counterparty badges through the Agent Registry before paying, and writes a hash-chained audit record for every payment so each transfer can be traced back to an accountable owner (EU AI Act Article 12 style record-keeping). Guardrails: daily spend cap, payee allowlist, approved-ceiling payments, and a kill switch.",
  agent_uri: CARD_URL,
  owner_account: address,
  token_id: wallet.tokenId,
  version: "1.0.0",
  skills: [
    { id: "x402-pay", name: "x402 agent payments", description: "Pays for data and API calls over x402 on Concordium with sponsored transactions, under a daily cap and payee allowlist.", tags: ["payments", "x402", "concordium"] },
    { id: "badge-verify", name: "Counterparty badge verification", description: "Verifies a counterparty agent badge (CIS-8004 token, card hash, active status) via the Agent Registry MCP before releasing payment.", tags: ["identity", "verification", "agent-registry"] },
    { id: "audit-trail", name: "Payment audit trail", description: "Records every payment as a hash-chained audit entry anchored on-chain, supporting Article 12 style record-keeping and post-market monitoring.", tags: ["audit", "compliance", "record-keeping"] },
  ],
  provider: { organization: "Mas Boy", url: "https://github.com/masboyalexandria/accountable-setpay" },
  documentation_url: "https://github.com/masboyalexandria/accountable-setpay",
});
writeFileSync(CARD_PATH, card2.agent_card_json);
const hash2 = createHash("sha256").update(card2.agent_card_json).digest("hex");
console.log("round-2 card sha256:", hash2, "| tool hash:", card2.metadata_hash_hex, "| match:", hash2 === card2.metadata_hash_hex);
console.log("CARD2_WRITTEN — commit+push agent-card.json, then run scripts/pin-card-hash.mjs");
wallet.cardHashRound2 = hash2;
saveWallet();
console.log("DONE-ROUND1");
