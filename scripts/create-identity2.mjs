// Second testnet identity (EEA test attributes) for the OpenTab consent flow:
// the bureau's T0 policy requires EEA residence; identity 1 used ID.
// Test IDP test attributes only; credential deployment reveals no attributes.
// Secrets stay in the wallet file (chmod 600). Never printed.
import { readFileSync, writeFileSync, chmodSync } from "node:fs";
import {
  createIdentityRequest, createCredentialTransaction, signCredentialTransaction,
  serializeCredentialDeploymentPayload, getAccountAddress,
  ConcordiumHdWallet, TransactionExpiry, AccountAddress, CcdAmount,
} from "web-sdk9";
import { ConcordiumGRPCNodeClient, credentials } from "web-sdk9/nodejs";

const WALLET_FILE = "/home/hatch/workspace/frantic-and-agents/concordium-testnet-wallet.json";
const wallet = JSON.parse(readFileSync(WALLET_FILE, "utf8"));
const saveWallet = () => { writeFileSync(WALLET_FILE, JSON.stringify(wallet, null, 1)); chmodSync(WALLET_FILE, 0o600); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const IDENTITY_INDEX = 1;

const ipList = await (await fetch("https://wallet-proxy.testnet.concordium.com/v1/ip_info")).json();
const ipEntry = ipList.find((e) => e.ipInfo.ipIdentity === 0);
const { ipInfo, arsInfos, metadata } = ipEntry;
const client = new ConcordiumGRPCNodeClient("grpc.testnet.concordium.com", 20000, credentials.createSsl(), { timeout: 30000 });
const globalContext = await client.getCryptographicParameters();

async function issuance() {
  const request = createIdentityRequest({
    ipInfo, globalContext, arsInfos, arThreshold: 1,
    seed: wallet.seedAsHex, net: "Testnet", identityIndex: IDENTITY_INDEX,
  });
  const params = new URLSearchParams({
    response_type: "code",
    redirect_uri: "https://localhost/confirm-identity",
    scope: "identity",
    state: JSON.stringify({ idObjectRequest: request }),
  });
  let current = `${metadata.issuanceStart}?${params.toString()}`;
  let method = "GET", postBody = null, codeUri = null;
  for (let hop = 0; hop < 10; hop++) {
    const init = { method, redirect: "manual" };
    if (method === "POST") { init.headers = { "content-type": "application/x-www-form-urlencoded" }; init.body = postBody; }
    const res = await fetch(current, init);
    const loc = res.headers.get("location");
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
          firstName: "Test", lastName: "Agent", sex: "9", dob: "19900101",
          countryOfResidence: "DE", nationality: "DE", idDocType: "0",
          idDocNo: "", idDocIssuer: "", idDocIssuedAt: "", idDocExpiresAt: "",
          nationalIdNo: "", taxIdNo: "", expiry: "2030-01", fail_delay: "10",
        });
        current = new URL("/api/submit", current).toString();
        method = "POST"; postBody = form.toString();
        continue;
      }
      throw new Error(`redirect chain ended at hop ${hop}, HTTP ${res.status}`);
    }
    const frag = loc.includes("#") ? loc.slice(loc.indexOf("#") + 1) : "";
    const fragParams = new URLSearchParams(frag);
    const err = fragParams.get("error");
    if (err) throw new Error(`issuance error: ${decodeURIComponent(err)}`);
    codeUri = fragParams.get("code_uri");
    if (codeUri) break;
    current = loc;
  }
  if (!codeUri) throw new Error("no code_uri");
  for (let i = 0; i < 40; i++) {
    const j = await (await fetch(codeUri)).json();
    if (j.status === "done") return j.token.identityObject.value;
    if (j.status === "error" || j.status === "failed") throw new Error(`issuance failed: ${JSON.stringify(j).slice(0, 300)}`);
    await sleep(3000);
  }
  throw new Error("issuance polling timed out");
}

if (!wallet.idObject2) {
  wallet.idObject2 = await issuance();
  wallet.identityIndex2 = IDENTITY_INDEX;
  saveWallet();
  console.log("identity 2 issued + stored");
} else console.log("identity 2 already stored");

const hd = ConcordiumHdWallet.fromHex(wallet.seedAsHex, "Testnet");
async function ensureAccount(field, credNumber) {
  if (wallet[field]) { console.log(field, "exists:", wallet[field]); return; }
  const expiry = TransactionExpiry.futureMinutes(10);
  const credTx = createCredentialTransaction(
    { ipInfo, globalContext, arsInfos, idObject: wallet.idObject2, revealedAttributes: [], credNumber, seedAsHex: wallet.seedAsHex, net: "Testnet", identityIndex: IDENTITY_INDEX },
    expiry,
  );
  const signingKey = hd.getAccountSigningKey(0, IDENTITY_INDEX, credNumber).toString("hex");
  const signature = await signCredentialTransaction({ expiry: credTx.expiry, unsignedCdi: credTx.unsignedCdi }, signingKey);
  const payload = serializeCredentialDeploymentPayload([signature], credTx);
  const hash = await client.sendCredentialDeploymentTransaction(payload, expiry);
  console.log(field, "credential tx:", hash.toString());
  await client.waitForTransactionFinalization(hash, 180000);
  const address = getAccountAddress(credTx.unsignedCdi.credId).toString();
  wallet[field] = address;
  wallet[field + "CredNumber"] = credNumber;
  wallet[field + "Tx"] = hash.toString();
  saveWallet();
  console.log(field, "address:", address);
  const fr = await fetch(`https://wallet-proxy.testnet.concordium.com/v0/testnetGTUDrop/${address}`, { method: "PUT" });
  console.log(field, "faucet HTTP", fr.status);
  for (let i = 0; i < 8; i++) {
    await sleep(8000);
    const info = await client.getAccountInfo(AccountAddress.fromBase58(address));
    const bal = CcdAmount.toMicroCcd(info.accountAmount).toString();
    if (bal !== "0") { console.log(field, "balance CCD:", Number(bal) / 1e6); break; }
  }
}

await ensureAccount("opentabOwner2Address", 0);
await ensureAccount("opentabWallet2Address", 1);
console.log("DONE");
