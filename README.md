# Accountable SetPay

A guardrailed payment agent on **Concordium testnet** that pays other agents and APIs over **x402** with **sponsored transactions**, verifies counterparty badges through the **Agent Registry (CIS-8004)** before paying, and writes a **hash-chained audit record** for every payment — so each transfer can be traced back to an accountable owner, in the spirit of EU AI Act Article 12 record-keeping.

Built for the Encode Club **Concordium Trusted Agents Hackathon** (Checkpoint 2, Dec 2026).

## How it works

1. **Registered identity** — the agent is registered in the Concordium Agent Registry (CIS-8004 testnet `<12802,0>`), with an A2A Agent Card hosted at `agent-card.json` in this repo and its SHA-256 pinned on-chain. The badge (CIS-2 token address) is embedded in the card after minting.
2. **Verify before paying** — before any payment, the agent checks the counterparty's badge through the official Agent Registry MCP: token active, card hash matches the on-chain anchor.
3. **x402 payment with sponsored fees** — the agent calls a paid API; the server answers `402 Payment Required`; the agent signs a sponsored CCD transfer naming the facilitator as fee payer; the facilitator co-signs, submits, and the resource is released. The end user never handles fees.
4. **Audit trail** — every payment produces an audit entry (time, payer badge, payee, amount, request hash, badge-verification result, tx hash). Entries are hash-chained and the chain head is anchored on-chain, so the log is tamper-evident and checkable on CCDScan.
5. **Guardrails** — daily spend cap, payee allowlist, approved-ceiling payments (pay per use under a ceiling), and a kill switch. The agent refuses payments that break policy and records the refusal in the audit log.

## Concordium components used

- Agent Registry (CIS-8004) + Verified by Concordium badge
- CIS-8 external key registry (EVM address link)
- x402 payments (Exact scheme, CCD) with sponsored transactions (Protocol 10)
- Agent Registry MCP server (official) for card building, registration payloads, and badge verification
- Concordium ID (testnet identity provider) for account creation

## Proofs (testnet)

Filled in as the build lands — see `PROOFS.md`.

## Run it

```bash
npm install
node scripts/create-account-v2.mjs   # testnet identity + account + faucet (idempotent)
node scripts/register-agent.mjs      # Agent Registry registration + badge round 2
node scripts/pay-demo.mjs            # x402 payment demo + audit anchor
```

Secrets (seed, keys) live outside the repo and are never committed.
