// Create Concordium testnet identity + account (v2: official redirect issuance flow).
// Secrets: seed + idObject only in ~/workspace/frantic-and-agents/concordium-testnet-wallet.json (chmod 600). Never printed.
// One process, one gRPC connection. Issuance: GET issuanceStart?response_type=code&redirect_uri&scope=identity&state={idObjectRequest}
// -> IP redirects with #code_uri=... -> poll code_uri until status done. Duplicate idCredPub -> recovery flow fallback.
import { readFileSync, writeFileSync, existsSync, chmodSync } from "node:fs";
import {
  createIdentityRequest,
  createIdentityRecoveryRequest,
  createCredentialTransaction,
  signCredentialTransaction,
  serializeCredentialDeploymentPayload,
  getAccountAddress,
  ConcordiumHdWallet,
  TransactionExpiry,
  AccountAddress,
  CcdAmount,
} from "web-sdk9";
import { ConcordiumGRPCNodeClient, credentials } from "web-sdk9/nodejs";

const WALLET_FILE = "/home/hatch/workspace/frantic-and-agents/concordium-testnet-wallet.json";
const REDIRECT_URI = "https://localhost/confirm-identity";

function loadWallet() {
  if (!existsSync(WALLET_FILE)) throw new Error("wallet file missing");
  return JSON.parse(readFileSync(WALLET_FILE, "utf8"));
}
function saveWallet(w) {
  writeFileSync(WALLET_FILE, JSON.stringify(w, null, 1));
  chmodSync(WALLET_FILE, 0o600);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const wallet = loadWallet();
console.log("wallet: seed present:", !!wallet.seedAsHex, "| idObject:", !!wallet.idObject, "| address:", wallet.address ?? "no");

const ipList = await (await fetch("https://wallet-proxy.testnet.concordium.com/v1/ip_info")).json();
const ipEntry = ipList.find((e) => e.ipInfo.ipIdentity === 0);
const { ipInfo, arsInfos, metadata } = ipEntry;
console.log("IP:", ipInfo.ipDescription.name, "| issuanceStart:", metadata.issuanceStart);

const client = new ConcordiumGRPCNodeClient("grpc.testnet.concordium.com", 20000, credentials.createSsl(), { timeout: 30000 });
const globalContext = await client.getCryptographicParameters();
console.log("globalContext ok");

async function issuanceViaRedirect() {
  const request = createIdentityRequest({
    ipInfo, globalContext, arsInfos, arThreshold: 1,
    seed: wallet.seedAsHex, net: "Testnet", identityIndex: wallet.identityIndex ?? 0,
  });
  const params = new URLSearchParams({
    response_type: "code",
    redirect_uri: REDIRECT_URI,
    scope: "identity",
    state: JSON.stringify({ idObjectRequest: request }),
  });
  const url = `${metadata.issuanceStart}?${params.toString()}`;
  console.log("issuance GET (url length:", url.length, ")");
  let current = url;
  let codeUri = null;
  let method = "GET";
  let postBody = null;
  for (let hop = 0; hop < 10; hop++) {
    const init = { method, redirect: "manual" };
    if (method === "POST") {
      init.headers = { "content-type": "application/x-www-form-urlencoded" };
      init.body = postBody;
    }
    const res = await fetch(current, init);
    const loc = res.headers.get("location");
    console.log(`hop ${hop}: ${method} HTTP ${res.status} | location: ${loc ? loc.slice(0, 160) : "(none)"}`);
    method = "GET"; postBody = null;
    if (!loc) {
      const body = await res.text();
      const hidden = (name) => {
        const m = body.match(new RegExp(`name="${name}"[^>]*value="([^"]*)"|value="([^"]*)"[^>]*name="${name}"`));
        return m ? (m[1] ?? m[2]) : null;
      };
      const idCredPub = hidden("id_cred_pub");
      if (body.includes('action="/api/submit"') && idCredPub) {
        const form = new URLSearchParams({
          id_cred_pub: idCredPub,
          endpoint_version: hidden("endpoint_version") ?? "v1",
          id_cred_pub_signature: hidden("id_cred_pub_signature") ?? "",
          firstName: "Test",
          lastName: "Agent",
          sex: "9",
          dob: "19900101",
          countryOfResidence: "ID",
          nationality: "ID",
          idDocType: "0",
          idDocNo: "",
          idDocIssuer: "",
          idDocIssuedAt: "",
          idDocExpiresAt: "",
          nationalIdNo: "",
          taxIdNo: "",
          expiry: "2030-01",
          fail_delay: "10",
        });
        current = new URL("/api/submit", current).toString();
        method = "POST";
        postBody = form.toString();
        console.log("verifier form found; submitting test attributes...");
        continue;
      }
      writeFileSync("/tmp/verifier-page.html", body);
      console.log("hop body saved to /tmp/verifier-page.html, length:", body.length);
      throw new Error(`redirect chain ended without code_uri at hop ${hop}, HTTP ${res.status}`);
    }
    const frag = loc.includes("#") ? loc.slice(loc.indexOf("#") + 1) : "";
    const fragParams = new URLSearchParams(frag);
    const err = fragParams.get("error");
    if (err) throw new Error(`issuance error: ${decodeURIComponent(err)}`);
    codeUri = fragParams.get("code_uri");
    if (codeUri) break;
    current = loc;
  }
  if (!codeUri) throw new Error("no code_uri after redirect chain");
  console.log("code_uri received, polling...");
  for (let i = 0; i < 40; i++) {
    const r = await fetch(codeUri);
    const j = await r.json();
    if (j.status === "done") {
      const versioned = j.token.identityObject;
      console.log("identity issued, version:", versioned.v);
      return versioned.value;
    }
    if (j.status === "error" || j.status === "failed") throw new Error(`issuance failed: ${JSON.stringify(j).slice(0, 300)}`);
    await sleep(3000);
  }
  throw new Error("issuance polling timed out");
}

async function recoveryFlow() {
  console.log("falling back to identity recovery flow...");
  const timestamp = Math.floor(Date.now() / 1000);
  const idRecoveryRequest = createIdentityRecoveryRequest({
    ipInfo, globalContext, timestamp,
    seedAsHex: wallet.seedAsHex, net: "Testnet", identityIndex: wallet.identityIndex ?? 0,
  });
  const params = new URLSearchParams({ state: JSON.stringify({ idRecoveryRequest }) });
  const res = await fetch(`${metadata.recoveryStart}?${params.toString()}`);
  const text = await res.text();
  console.log("recovery HTTP", res.status, text.slice(0, 200));
  if (!res.ok) throw new Error(`recovery failed HTTP ${res.status}`);
  const parsed = JSON.parse(text);
  const versioned = parsed.v !== undefined ? parsed : parsed.identityObject ?? parsed;
  return versioned.value ?? versioned;
}

if (!wallet.idObject) {
  try {
    wallet.idObject = await issuanceViaRedirect();
  } catch (e) {
    console.log("issuance error:", e.message);
    if (/duplicate/i.test(e.message)) {
      wallet.idObject = await recoveryFlow();
    } else throw e;
  }
  saveWallet(wallet);
  console.log("idObject stored, keys:", Object.keys(wallet.idObject).join(","));
} else {
  console.log("idObject already stored");
}

if (!wallet.address) {
  const expiry = TransactionExpiry.futureMinutes(10);
  const credTx = createCredentialTransaction(
    {
      ipInfo, globalContext, arsInfos,
      idObject: wallet.idObject,
      revealedAttributes: [], credNumber: 0,
      seedAsHex: wallet.seedAsHex, net: "Testnet", identityIndex: wallet.identityIndex ?? 0,
    },
    expiry,
  );
  const details = { expiry: credTx.expiry, unsignedCdi: credTx.unsignedCdi };
  const hd = ConcordiumHdWallet.fromHex(wallet.seedAsHex, "Testnet");
  const signingKey = hd.getAccountSigningKey(0, wallet.identityIndex ?? 0, 0).toString("hex");
  const signature = await signCredentialTransaction(details, signingKey);
  const payload = serializeCredentialDeploymentPayload([signature], credTx);
  const hash = await client.sendCredentialDeploymentTransaction(payload, expiry);
  const hashHex = hash.toString();
  console.log("credential deployment submitted, tx:", hashHex);
  wallet.credentialTx = hashHex;
  saveWallet(wallet);
  const summary = await client.waitForTransactionFinalization(hash, 180000);
  console.log("finalized, summary type:", summary?.summary?.type ?? JSON.stringify(summary).slice(0, 300));
  const address = getAccountAddress(credTx.unsignedCdi.credId).toString();
  wallet.address = address;
  wallet.credId = credTx.unsignedCdi.credId;
  saveWallet(wallet);
  console.log("ACCOUNT ADDRESS:", address);
} else {
  console.log("ACCOUNT ADDRESS (existing):", wallet.address);
}

const addr = AccountAddress.fromBase58(wallet.address);
const info1 = await client.getAccountInfo(addr);
const bal1 = CcdAmount.toMicroCcd(info1.accountAmount);
console.log("balance before faucet (microCCD):", bal1.toString());
if (bal1.toString() === "0") {
  const fr = await fetch(`https://wallet-proxy.testnet.concordium.com/v0/testnetGTUDrop/${wallet.address}`, { method: "PUT" });
  console.log("faucet HTTP", fr.status, (await fr.text()).slice(0, 200));
  for (let i = 0; i < 8; i++) {
    await sleep(8000);
    const info = await client.getAccountInfo(addr);
    if (CcdAmount.toMicroCcd(info.accountAmount).toString() !== "0") break;
  }
}
const info2 = await client.getAccountInfo(addr);
const bal2 = CcdAmount.toMicroCcd(info2.accountAmount);
console.log("balance after faucet (microCCD):", bal2.toString(), "=", Number(bal2) / 1e6, "CCD");
console.log("nonce:", info2.accountNonce?.toString?.() ?? info2.accountNonce);
console.log("explorer account:", `https://testnet.ccdscan.io/accounts/${wallet.address}`);
console.log("DONE");
