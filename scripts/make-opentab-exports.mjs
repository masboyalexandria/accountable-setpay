// Generate Browser-Wallet-format key exports for the OpenTab CLI (owner + agent wallet).
// Written to ~/workspace/frantic-and-agents/ chmod 600. Keys never printed.
import { readFileSync, writeFileSync, chmodSync } from "node:fs";
import * as ed from "@noble/ed25519";
import { ConcordiumHdWallet, AccountAddress } from "web-sdk9";
import { ConcordiumGRPCNodeClient, credentials } from "web-sdk9/nodejs";

const WALLET_FILE = "/home/hatch/workspace/frantic-and-agents/concordium-testnet-wallet.json";
const wallet = JSON.parse(readFileSync(WALLET_FILE, "utf8"));
const client = new ConcordiumGRPCNodeClient("grpc.testnet.concordium.com", 20000, credentials.createSsl(), { timeout: 30000 });
const hd = ConcordiumHdWallet.fromHex(wallet.seedAsHex, "Testnet");

async function makeExport(address, credNumber, outFile, identityIndex = wallet.identityIndex ?? 0) {
  const info = await client.getAccountInfo(AccountAddress.fromBase58(address));
  const creds = info.accountCredentials;
  const credIndex = Object.keys(creds)[0];
  const contents = creds[credIndex].value.contents;
  const credId = contents.credId;
  const signSeed = hd.getAccountSigningKey(0, identityIndex, credNumber);
  const signKeyHex = signSeed.toString("hex");
  const verifyKeyHex = Buffer.from(await ed.getPublicKeyAsync(signSeed)).toString("hex");
  const onChainVerify = contents.credentialPublicKeys.keys["0"].verifyKey;
  console.log(address, "credIndex", credIndex, "verifyKey match:", onChainVerify.toLowerCase() === verifyKeyHex);
  const exp = {
    type: "concordium-browser-wallet-account",
    v: 1,
    environment: "testnet",
    value: {
      address,
      accountKeys: {
        keys: { [credIndex]: { keys: { "0": { signKey: signKeyHex, verifyKey: verifyKeyHex } }, threshold: 1 } },
        threshold: 1,
      },
      credentials: { [credIndex]: credId },
    },
  };
  writeFileSync(outFile, JSON.stringify(exp, null, 2));
  chmodSync(outFile, 0o600);
  console.log("wrote", outFile);
}

await makeExport(wallet.opentabOwner2Address, wallet.opentabOwner2AddressCredNumber, "/home/hatch/workspace/frantic-and-agents/concordium-owner2.export", wallet.identityIndex2);
await makeExport(wallet.opentabWallet2Address, wallet.opentabWallet2AddressCredNumber, "/home/hatch/workspace/frantic-and-agents/concordium-opentab-wallet2.export", wallet.identityIndex2);
console.log("DONE");
