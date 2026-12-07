// Chain connectivity + identity provider discovery (Concordium testnet).
import { ConcordiumGRPCNodeClient, credentials } from "@concordium/web-sdk/nodejs";

const client = new ConcordiumGRPCNodeClient(
  "grpc.testnet.concordium.com",
  20000,
  credentials.createSsl(),
  { timeout: 30000 },
);

const status = await client.getConsensusStatus();
console.log("genesisBlock:", status.genesisBlock?.toString());
console.log("lastFinalizedBlockHeight:", status.lastFinalizedBlockHeight?.toString());

const params = await client.getCryptographicParameters();
console.log("crypto params ok, keys:", Object.keys(params).join(","));

const ips = await client.getIdentityProviders();
console.log("identity providers type:", ips?.constructor?.name);
const entries = ips instanceof Map ? [...ips.entries()] : Object.entries(ips ?? {});
console.log("identity providers count:", entries.length);
for (const [k, v] of entries) {
  console.log("IP", k, JSON.stringify(v?.ipDescription ?? v).slice(0, 500));
}

const ars = await client.getAnonymityRevokers();
const arsEntries = ars instanceof Map ? [...ars.entries()] : Object.entries(ars ?? {});
console.log("anonymity revokers count:", arsEntries.length);
for (const [k, v] of arsEntries.slice(0, 3)) {
  console.log("AR", k, JSON.stringify(v?.arDescription ?? v).slice(0, 300));
}
