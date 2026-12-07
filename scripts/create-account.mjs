// Create Concordium testnet identity + account headlessly, fund via faucet.
// Secrets: seed + idObject stored only in ~/workspace/frantic-and-agents/concordium-testnet-wallet.json (chmod 600). Never printed.
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, chmodSync } from "node:fs";
import {
  createIdentityRequest,
  createCredentialTransaction,
  signCredentialTransaction,
  serializeCredentialDeploymentTransactionForSubmission,
  getAccountAddress,
  ConcordiumHdWallet,
  TransactionExpiry,
} from "web-sdk9";
import { ConcordiumGRPCNodeClient, credentials } from "web-sdk9/nodejs";

const WALLET_FILE = "/home/hatch/workspace/frantic-and-agents/concordium-testnet-wallet.json";
const ISSUANCE_URL = "https://id-service.testnet.concordium.com/api/v1/identity";

function loadWallet() {
  if (existsSync(WALLET_FILE)) return JSON.parse(readFileSync(WALLET_FILE, "utf8"));
  const w = { seedAsHex: randomBytes(64).toString("hex"), net: "Testnet", identityIndex: 0, ipIdentity: 0 };
  saveWallet(w);
  return w;
}
function saveWallet(w) {
  writeFileSync(WALLET_FILE, JSON.stringify(w, null, 1));
  chmodSync(WALLET_FILE, 0o600);
}

const wallet = loadWallet();
console.log("wallet file:", WALLET_FILE, "seed present:", !!wallet.seedAsHex, "address known:", wallet.address ?? "no");

const ipRes = await fetch("https://wallet-proxy.testnet.concordium.com/v1/ip_info");
const ipList = await ipRes.json();
const ipEntry = ipList.find((e) => e.ipInfo.ipIdentity === 0);
const ipInfo = ipEntry.ipInfo;
const arsInfos = ipEntry.arsInfos;
console.log("IP:", ipInfo.ipDescription.name, "ARs:", Object.keys(arsInfos).join(","));

const client = new ConcordiumGRPCNodeClient("grpc.testnet.concordium.com", 20000, credentials.createSsl(), { timeout: 30000 });
const globalContext = await client.getCryptographicParameters();
console.log("globalContext ok");

if (!wallet.idObject) {
  const request = createIdentityRequest({
    ipInfo,
    globalContext,
    arsInfos,
    arThreshold: 1,
    seed: wallet.seedAsHex,
    net: "Testnet",
    identityIndex: 0,
  });
  console.log("identity request created, version:", request.v ?? request.version);
  const res = await fetch(ISSUANCE_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request),
  });
  const text = await res.text();
  console.log("issuance HTTP", res.status, "body head:", text.slice(0, 400));
  if (!res.ok) process.exit(1);
  const parsed = JSON.parse(text);
  const idObject = parsed.idObject ?? parsed.value ?? parsed;
  wallet.idObject = idObject;
  saveWallet(wallet);
  console.log("idObject stored, keys:", Object.keys(idObject).join(","));
} else {
  console.log("idObject already stored");
}

if (!wallet.address) {
  const expiry = TransactionExpiry.futureMinutes(10);
  const credTx = createCredentialTransaction(
    {
      ipInfo,
      globalContext,
      arsInfos,
      idObject: wallet.idObject,
      revealedAttributes: [],
      credNumber: 0,
      seedAsHex: wallet.seedAsHex,
      net: "Testnet",
      identityIndex: 0,
    },
    expiry,
  );
  const details = { expiry: credTx.expiry, unsignedCdi: credTx.unsignedCdi };
  const hd = ConcordiumHdWallet.fromHex(wallet.seedAsHex, "Testnet");
  const signingKey = hd.getAccountSigningKey(0, 0, 0).toString("hex");
  const signature = await signCredentialTransaction(details, signingKey);
  const payload = serializeCredentialDeploymentTransactionForSubmission(details, [signature]);
  const hash = await client.sendCredentialDeploymentTransaction(payload, expiry);
  const hashHex = typeof hash === "string" ? hash : hash.toString();
  console.log("credential deployment submitted, tx:", hashHex);
  wallet.credentialTx = hashHex;
  saveWallet(wallet);
  const summary = await client.waitForTransactionFinalization(hash, 120000);
  console.log("finalized. summary type:", summary?.summary?.type ?? JSON.stringify(summary).slice(0, 200));
  const address = getAccountAddress(credTx.unsignedCdi.credId).toString();
  wallet.address = address;
  wallet.credId = credTx.unsignedCdi.credId;
  saveWallet(wallet);
  console.log("ACCOUNT ADDRESS:", address);
} else {
  console.log("ACCOUNT ADDRESS (existing):", wallet.address);
}

const info1 = await client.getAccountInfo(wallet.address);
const bal1 = info1.accountAmount?.microCcdAmount?.toString() ?? String(info1.accountAmount);
console.log("balance before faucet (microCCD):", bal1);
if (bal1 === "0") {
  const fr = await fetch(`https://wallet-proxy.testnet.concordium.com/v0/testnetGTUDrop/${wallet.address}`, { method: "PUT" });
  console.log("faucet HTTP", fr.status, (await fr.text()).slice(0, 200));
  await new Promise((r) => setTimeout(r, 8000));
}
const info2 = await client.getAccountInfo(wallet.address);
const bal2 = info2.accountAmount?.microCcdAmount?.toString() ?? String(info2.accountAmount);
console.log("balance after faucet (microCCD):", bal2, "=", Number(bal2) / 1e6, "CCD");
console.log("explorer:", `https://testnet.ccdscan.io/accounts/${wallet.address}`);
