// Create extra testnet accounts (seller + facilitator sponsor) from the same identity.
// Secrets stay in the wallet file (chmod 600). Never printed.
import { readFileSync, writeFileSync, chmodSync } from "node:fs";
import {
  createCredentialTransaction, signCredentialTransaction,
  serializeCredentialDeploymentPayload, getAccountAddress,
  ConcordiumHdWallet, TransactionExpiry, AccountAddress, CcdAmount,
} from "web-sdk9";
import { ConcordiumGRPCNodeClient, credentials } from "web-sdk9/nodejs";

const WALLET_FILE = "/home/hatch/workspace/frantic-and-agents/concordium-testnet-wallet.json";
const wallet = JSON.parse(readFileSync(WALLET_FILE, "utf8"));
const saveWallet = () => { writeFileSync(WALLET_FILE, JSON.stringify(wallet, null, 1)); chmodSync(WALLET_FILE, 0o600); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ipList = await (await fetch("https://wallet-proxy.testnet.concordium.com/v1/ip_info")).json();
const ipEntry = ipList.find((e) => e.ipInfo.ipIdentity === 0);
const client = new ConcordiumGRPCNodeClient("grpc.testnet.concordium.com", 20000, credentials.createSsl(), { timeout: 30000 });
const globalContext = await client.getCryptographicParameters();
const hd = ConcordiumHdWallet.fromHex(wallet.seedAsHex, "Testnet");

async function ensureAccount(field, credNumber) {
  if (wallet[field]) {
    console.log(field, "exists:", wallet[field]);
    return wallet[field];
  }
  const expiry = TransactionExpiry.futureMinutes(10);
  const credTx = createCredentialTransaction(
    {
      ipInfo: ipEntry.ipInfo, globalContext, arsInfos: ipEntry.arsInfos,
      idObject: wallet.idObject, revealedAttributes: [], credNumber,
      seedAsHex: wallet.seedAsHex, net: "Testnet", identityIndex: wallet.identityIndex ?? 0,
    },
    expiry,
  );
  const details = { expiry: credTx.expiry, unsignedCdi: credTx.unsignedCdi };
  const signingKey = hd.getAccountSigningKey(0, wallet.identityIndex ?? 0, credNumber).toString("hex");
  const signature = await signCredentialTransaction(details, signingKey);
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
  return address;
}

await ensureAccount("sellerAddress", 1);
await ensureAccount("facilitatorAddress", 2);
await ensureAccount("opentabWalletAddress", 3);
console.log("DONE");
