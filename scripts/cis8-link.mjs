// Link the agent's EVM operational key to its Concordium account via CIS-8,
// then bind CIS-8004 agent 1968 to that external key (setExternalReference).
// Proves: this Concordium agent and this Ethereum key are the same operator.
// Keys are read from chmod-600 files and never printed.
import { readFileSync, writeFileSync, chmodSync } from "node:fs";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import {
  ConcordiumHdWallet, buildAccountSigner, signTransaction,
  AccountAddress, ContractAddress, CcdAmount, Energy, ReceiveName, Parameter,
  AccountTransactionType, TransactionExpiry,
} from "web-sdk9";
import { ConcordiumGRPCNodeClient, credentials } from "web-sdk9/nodejs";

const WALLET_FILE = "/home/hatch/workspace/frantic-and-agents/concordium-testnet-wallet.json";
const EVM_KEY_FILE = "/home/hatch/workspace/frantic-and-agents/elgora-evm-key.txt";
const EXPECTED_EVM = "0x723C179BF1359e484ACf6E624837673cBa37F247";
const wallet = JSON.parse(readFileSync(WALLET_FILE, "utf8"));
const saveWallet = () => { writeFileSync(WALLET_FILE, JSON.stringify(wallet, null, 1)); chmodSync(WALLET_FILE, 0o600); };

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

// --- EVM key → uncompressed pubkey + address (verify identity, never print key) ---
const evmPriv = Buffer.from(readFileSync(EVM_KEY_FILE, "utf8").trim().replace(/^0x/, ""), "hex");
const pubUncompressed = secp256k1.getPublicKey(evmPriv, false); // 65 bytes, 0x04 prefix
const pubHex = Buffer.from(pubUncompressed).toString("hex");
const addrBytes = keccak_256(pubUncompressed.slice(1)).slice(-20);
const evmAddress = "0x" + Buffer.from(addrBytes).toString("hex");
console.log("EVM address derived:", evmAddress);
if (evmAddress.toLowerCase() !== EXPECTED_EVM.toLowerCase()) throw new Error("EVM address mismatch — wrong key file");

const externalKey = { namespace: "eip155:1", key_type: "secp256k1-uncompressed", public_key_hex: pubHex };

// --- Canonical bytes + Ethereum personal-sign ---
const canonical = await mcp("build_cis8_canonical_bytes", {
  network: "testnet",
  concordium_account: wallet.address,
  external_namespace: "eip155:1",
  external_key_namespace: "eip155:1",
  external_key_type: "secp256k1-uncompressed",
  external_public_key_hex: pubHex,
  proof_scheme: "ethereum-personal-sign",
});
console.log("canonical:", JSON.stringify(canonical).slice(0, 300));
const canonicalBytes = Buffer.from(canonical.canonical_bytes_hex ?? canonical.bytes_hex ?? canonical.canonical_hex, "hex");
const prefix = Buffer.from(`\x19Ethereum Signed Message:\n${canonicalBytes.length}`, "utf8");
const digest = keccak_256(Buffer.concat([prefix, canonicalBytes]));
const sigRaw = secp256k1.sign(digest, evmPriv, { prehash: false, format: "recovered" });
let rBytes, sBytes, recovery;
if (sigRaw instanceof Uint8Array) {
  recovery = sigRaw[0];
  rBytes = sigRaw.slice(1, 33);
  sBytes = sigRaw.slice(33, 65);
} else {
  rBytes = Buffer.from(sigRaw.r.toString(16).padStart(64, "0"), "hex");
  sBytes = Buffer.from(sigRaw.s.toString(16).padStart(64, "0"), "hex");
  recovery = sigRaw.recovery;
}
const signatureHex = Buffer.concat([Buffer.from(rBytes), Buffer.from(sBytes), Buffer.from([recovery + 27])]).toString("hex");

// --- Build + submit CIS-8 register ---
const client = new ConcordiumGRPCNodeClient("grpc.testnet.concordium.com", 20000, credentials.createSsl(), { timeout: 30000 });
const hd = ConcordiumHdWallet.fromHex(wallet.seedAsHex, "Testnet");
const signer = buildAccountSigner(hd.getAccountSigningKey(0, wallet.identityIndex ?? 0, 0).toString("hex"));
const sender = AccountAddress.fromBase58(wallet.address);

async function submit(contractIndex, receiveName, parameterHex) {
  const { nonce } = await client.getNextAccountNonce(sender);
  const tx = {
    type: AccountTransactionType.Update,
    header: { sender, nonce, expiry: TransactionExpiry.futureMinutes(10) },
    payload: {
      amount: CcdAmount.fromMicroCcd(0n),
      address: ContractAddress.create(contractIndex, 0),
      receiveName: ReceiveName.fromString(receiveName),
      message: Parameter.fromHexString(parameterHex),
      maxContractExecutionEnergy: Energy.create(60000n),
    },
  };
  const signature = await signTransaction(tx, signer);
  const hash = await client.sendAccountTransaction(tx, signature);
  console.log(receiveName, "tx:", hash.toString());
  await client.waitForTransactionFinalization(hash, 180000);
  return hash.toString();
}

const reg = await mcp("build_cis8_register", {
  network: "testnet",
  external_key: externalKey,
  proof: { scheme: "ethereum-personal-sign", signature_hex: signatureHex },
  metadata: [
    { key: "evm_address", value: EXPECTED_EVM },
    { key: "agent", value: "Accountable SetPay (CIS-8004 token 1968)" },
  ],
  sender: wallet.address,
});
console.log("build_cis8_register:", reg.receive_name, JSON.stringify(reg.contract_address));
wallet.cis8RegisterTx = await submit(reg.contract_address.index, reg.receive_name, reg.parameter_hex);
saveWallet();

const owner = await mcp("owner_of_key", { network: "testnet", external_key: externalKey });
console.log("owner_of_key:", JSON.stringify(owner).slice(0, 300));

// --- Bind agent 1968 to the external key ---
const setRef = await mcp("build_set_external_reference", {
  network: "testnet",
  token_id: wallet.tokenId,
  external_reference: {
    contract_address: { index: 12801, subindex: 0 },
    kind: "Cis8",
    key: externalKey,
  },
  sender: wallet.address,
});
wallet.cis8SetRefTx = await submit(setRef.contract_address.index, setRef.receive_name, setRef.parameter_hex);
saveWallet();

const byRef = await mcp("agent_by_external_reference", {
  network: "testnet",
  external_reference: { contract_address: { index: 12801, subindex: 0 }, kind: "Cis8", key: externalKey },
});
console.log("agent_by_external_reference:", JSON.stringify(byRef).slice(0, 400));
wallet.cis8EvmAddress = EXPECTED_EVM;
saveWallet();
console.log("DONE");
