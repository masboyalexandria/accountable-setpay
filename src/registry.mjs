// Agent Registry MCP client (Concordium testnet).
const MCP_URL = "https://agent-registry-mcp.concordium.com/mcp";

export async function mcp(name, args) {
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const j = await res.json();
  if (j.error) throw new Error(`MCP ${name}: ${JSON.stringify(j.error)}`);
  const text = j.result?.content?.find((c) => c.type === "text")?.text;
  return JSON.parse(text);
}

/** Full badge verification: on-chain agent active, card hash matches, badge well-formed. */
export async function checkBadge(tokenAddress) {
  return mcp("check_badge", { network: "testnet", id: tokenAddress });
}

export async function agentOf(tokenId) {
  return mcp("agent_of", { network: "testnet", token_id: String(tokenId) });
}
