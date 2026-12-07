// Debug identity issuance body formats against testnet id-service.
import { readFileSync } from "node:fs";
import { createIdentityRequest } from "web-sdk9";
import { ConcordiumGRPCNodeClient, credentials } from "web-sdk9/nodejs";

const wallet = JSON.parse(readFileSync("/home/hatch/workspace/frantic-and-agents/concordium-testnet-wallet.json", "utf8"));
const ipList = await (await fetch("https://wallet-proxy.testnet.concordium.com/v1/ip_info")).json();
const ipEntry = ipList.find((e) => e.ipInfo.ipIdentity === 0);
const client = new ConcordiumGRPCNodeClient("grpc.testnet.concordium.com", 20000, credentials.createSsl(), { timeout: 30000 });
const globalContext = await client.getCryptographicParameters();
const request = createIdentityRequest({
  ipInfo: ipEntry.ipInfo, globalContext, arsInfos: ipEntry.arsInfos,
  arThreshold: 1, seed: wallet.seedAsHex, net: "Testnet", identityIndex: 0,
});
console.log("request keys:", Object.keys(request));
console.log("request head:", JSON.stringify(request).slice(0, 300));

const URL_ = "https://id-service.testnet.concordium.com/api/v1/identity";
const variants = [
  ["wrapped idObjectRequest", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idObjectRequest: request }) }],
  ["value only", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request.value) }],
  ["form idObjectRequest", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ idObjectRequest: JSON.stringify(request) }).toString() }],
  ["wrapped value", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idObjectRequest: request.value }) }],
];
for (const [name, init] of variants) {
  const res = await fetch(URL_, init);
  const text = await res.text();
  console.log(name, "-> HTTP", res.status, text.slice(0, 250));
  if (res.ok) { console.log("SUCCESS variant:", name); break; }
}
