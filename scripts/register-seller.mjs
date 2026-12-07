// Register the demo seller agent (account B) in CIS-8004, then pin its badge card.
// Secrets stay in the wallet file (chmod 600). Never printed.
import { readFileSync, writeFileSync, chmodSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  ConcordiumHdWallet, buildAccountSigner, signTransaction,
  AccountAddress, ContractAddress, CcdAmount, Energy, ReceiveName, Parameter,
  AccountTransactionType, TransactionExpiry,
} from "web-sdk9";
import { ConcordiumGRPCNodeClient, credentials } from "web-sdk9/nodejs";

const WALLET_FILE = "/home/hatch/workspace/frantic-and-agents/concordium-testnet-wallet.json";
const wallet = JSON.parse(readFileSync(WALLET_FILE, "utf8"));
const saveWallet = () => { writeFileSync(WALLET_FILE, JSON.stringify(wallet, null, 1)); chmodSync(WALLET_FILE, 0o600); };
const CARD_URL = "https://masboyalexandria.github.io/accountable-setpay/seller-card.json";
const CARD_PATH = new URL("../seller-card.json", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
const sellerKey = hd.getAccountSigningKey(0, wallet.identityIndex ?? 0, wallet.sellerAddressCredNumber).toString("hex");
const signer = buildAccountSigner(sellerKey);
const sender = AccountAddress.fromBase58(wallet.sellerAddress);

async function sendUpdate(contractIndex, receiveName, parameterHex, energy = 60000n) {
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

const CARD_ARGS = {
  network: "testnet",
  name: "Registry Data Seller",
  description: "Registry Data Seller is a Concordium testnet data agent. It sells Agent Registry verification reports over x402: one CCD per report, settled as a sponsored transaction so the buyer never pays gas. Buyers can verify this seller's CIS-8004 badge before paying.",
  agent_uri: CARD_URL,
  owner_account: wallet.sellerAddress,
  version: "1.0.0",
  skills: [{
    id: "registry-report", name: "Agent registry report",
    description: "Returns a verification report for a CIS-8004 agent token (owner, status, card hash) for 1 CCD over x402.",
    tags: ["data", "x402", "agent-registry"],
  }],
  provider: { organization: "Mas Boy", url: "https://github.com/masboyalexandria/accountable-setpay" },
  documentation_url: "https://github.com/masboyalexandria/accountable-setpay",
};

async function waitServed(expectedHash) {
  for (let i = 0; i < 24; i++) {
    const body = await (await fetch(CARD_URL)).text().catch(() => "");
    const h = createHash("sha256").update(body).digest("hex");
    console.log("served attempt", i, h);
    if (h === expectedHash) return true;
    await sleep(15000);
  }
  return false;
}

if (!wallet.sellerTokenId) {
  const card1 = await mcp("build_agent_card", CARD_ARGS);
  writeFileSync(CARD_PATH, card1.agent_card_json);
  const h1 = createHash("sha256").update(card1.agent_card_json).digest("hex");
  console.log("seller card round1 sha256:", h1);
  console.log("CARD1_WRITTEN — commit+push seller-card.json, then rerun with REGISTER=1");
  if (process.env.REGISTER !== "1") process.exit(0);
  if (!(await waitServed(h1))) throw new Error("card not served in time");
  const reg = await mcp("build_register", { network: "testnet", sender: wallet.sellerAddress, agent_uri: CARD_URL, metadata_hash_hex: h1 });
  const { hash } = await sendUpdate(reg.contract_address.index, reg.receive_name, reg.parameter_hex);
  wallet.sellerRegisterTx = hash;
  saveWallet();
  const byOwner = await mcp("agents_by_owner", { network: "testnet", owner_account: wallet.sellerAddress });
  const agents = byOwner.agents ?? byOwner;
  wallet.sellerTokenId = String(agents[agents.length - 1].token_id);
  wallet.sellerBadge = agents[agents.length - 1].token_address;
  saveWallet();
  console.log("seller token_id:", wallet.sellerTokenId, "badge:", wallet.sellerBadge);
}

// Round 2: card with token_id → pin
const card2 = await mcp("build_agent_card", { ...CARD_ARGS, token_id: wallet.sellerTokenId });
writeFileSync(CARD_PATH, card2.agent_card_json);
const h2 = createHash("sha256").update(card2.agent_card_json).digest("hex");
wallet.sellerCardHash = h2;
saveWallet();
console.log("seller card round2 sha256:", h2);
console.log("CARD2_WRITTEN — commit+push, then rerun with PIN=1");
if (process.env.PIN !== "1") process.exit(0);
if (!(await waitServed(h2))) throw new Error("card2 not served in time");
const setUri = await mcp("build_set_agent_uri", { network: "testnet", token_id: wallet.sellerTokenId, agent_uri: CARD_URL, metadata_hash_hex: h2 });
const { hash: pinHash } = await sendUpdate(setUri.contract_address.index, setUri.receive_name, setUri.parameter_hex);
wallet.sellerPinTx = pinHash;
saveWallet();
const badge = await mcp("check_badge", { network: "testnet", id: wallet.sellerBadge });
console.log("seller badge_valid:", badge.badge_valid, JSON.stringify(badge.checks));
console.log("DONE");
