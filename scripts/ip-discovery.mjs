// Discover testnet identity providers + anonymity revokers (async iterables).
import { ConcordiumGRPCNodeClient, credentials } from "@concordium/web-sdk/nodejs";

const client = new ConcordiumGRPCNodeClient(
  "grpc.testnet.concordium.com",
  20000,
  credentials.createSsl(),
  { timeout: 30000 },
);

for await (const ip of client.getIdentityProviders()) {
  console.log("IP index:", ip.ipIdentity?.toString());
  console.log(JSON.stringify(ip.ipDescription, null, 1).slice(0, 800));
  console.log("---");
}
for await (const ar of client.getAnonymityRevokers()) {
  console.log("AR index:", ar.arIdentity?.toString());
  console.log(JSON.stringify(ar.arDescription, null, 1).slice(0, 400));
  console.log("---");
}
