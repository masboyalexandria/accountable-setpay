# Accountable SetPay

A guardrailed payment agent on **Concordium testnet** that pays other agents and APIs over **x402** with **sponsored transactions**, verifies counterparty badges through the **Agent Registry (CIS-8004)** before paying, and writes a **hash-chained audit record** for every payment — so each transfer can be traced back to an accountable owner, in the spirit of EU AI Act Article 12 record-keeping.

Built for the Encode Club **Concordium Trusted Agents Hackathon** (Checkpoint 2, Dec 2026).

**First screen — the proof:** agent token `1968`, badge `JyP9XD4gf99MFSvGtoSGg` (badge_valid: true), a real sponsored x402 payment `d497cbfe47d79c662ee95e2855bc4a6a4e011027b48a8b97bb9fd0138963b514`, its on-chain audit anchor `7c0e0b08d52632f468f8cde5da5ccf912cc10f2195edd7fb3f0927ddd732a35f`. Full list in [PROOFS.md](PROOFS.md).

## How it works

1. **Registered identity** — SetPay is registered in the Concordium Agent Registry (CIS-8004 testnet `<12802,0>`, token 1968). Its A2A Agent Card is hosted on GitHub Pages and its SHA-256 is pinned on-chain; the Verified by Concordium badge is embedded in the card. `check_badge` passes 14/14.
2. **Verify before paying** — the seller's 402 response names its badge. SetPay verifies it through the official Agent Registry MCP (agent active, card hash matches the on-chain anchor) **and** checks the badge owner is the payee. A badge presented by someone else is refused.
3. **Owner guardrails** — "approve a ceiling, pay per use": per-call ceiling 2 CCD, daily cap 50 CCD, payee allowlist, kill switch. Anything outside is refused before signing, and the refusal is audit-logged.
4. **x402 payment, sponsored** — SetPay signs the exact-scheme payment naming the facilitator as fee payer; the facilitator verifies the nine MUST rules, co-signs as sponsor, submits, and waits for finalization. The buyer pays the price, never the gas.
5. **Audit trail** — every decision (paid or refused) becomes a hash-chained JSONL entry. After settlement the chain head is anchored on-chain as a transfer-with-memo (`setpay-audit/v1:<seq>:<headHash>`). Anyone can recompute the chain and check it against the anchor on CCDScan.
6. **Cross-chain accountability** — SetPay's Ethereum operational key is bound to agent 1968 in CIS-8 (`<12801,0>`, `ethereum-personal-sign` proof), so the same operator is accountable on both chains.

## Demo

`node scripts/demo.mjs` runs the whole loop against a local seller (Registry Data Seller, token 1975):

- buys a registry report for 1 CCD → paid, sponsored, finalized, audit-anchored;
- a 5 CCD premium price → refused (over the 2 CCD ceiling);
- a rogue payee presenting the seller's badge → refused (badge binding fails).

`node scripts/verify-demo.mjs` recomputes the audit chain and reads the anchor memo back from chain.

SetPay also works against other teams' surfaces: it filed a paid report into harsh1900h's Accountable Report Inbox (201 accepted, report 24, tx `7f197ca983ce5567a60200e9a03c4f9f92eced4250ab9e4e7813a01dfa1a2b0e`), and is onboarded as an OpenTab buyer (token 1977) for tab-based metered payments — the OpenTab line-consent step completed headlessly on 8 Dec 2026, with the consent proof and receipt chain verified on-chain (buyer token 2003, line 8, openLineTx `804dacd1b765275f7ce2117686cfa8472f1b81095e99f3ce4b96cb53dc9fded2`).

**Peer testing performed (9 Dec 2026):** at vader's invitation we tested Earmark's judge surface (earmark-concordium.vercel.app/judge) with two promised tests. Sibling cumulative spend — **PASS**: against a 50,000 microCCD mandate cap with 1,000 already consumed, a 30,000 settle succeeded (consumed 31,000; tx `327010888b2167052788a120f336de707611d768347660c71d5fd293b384cd5b`, verified on ccdexplorer testnet, block 51,859,221) and a second 30,000 settle was blocked `BUDGET_EXHAUSTED` with 19,000 remaining — the cumulative cap holds, and chain mode also halts before signing. Retry idempotency — one real gap found: repeating an identical 5,000 settle double-charged (consumed 36,000→41,000, two distinct txs) because the shipped client sends no idempotency key; with a client-supplied `requestId` the server replays correctly (same tx, no second charge), so the fix is one client line. Over-cap singles (100,000 and 350,000) were blocked and an unapproved merchant was rejected. Results posted in Encode Club #general: https://discord.com/channels/705799923014041651/1557762021792157797/1580025130355130479

## Concordium components used

- Concordium ID (testnet identity provider, headless issuance) + Verify & Access eligibility flow (OpenTab consent, completed 8 Dec 2026 and verified on-chain)
- Agent Registry CIS-8004 + Verified by Concordium badge (CIS-2)
- CIS-8 external key registry (EVM key link + OpenTab session key)
- x402 Exact scheme for CCD (`@x402/concordium`) with sponsored transactions (Protocol 10 V1)
- Agent Registry MCP server (official) for card building, registration payloads, badge verification
- Transfer-with-memo audit anchoring

## Honest limits

- The testnet badge proves testnet account ownership and card integrity — **not** real-world KYC. Identities here come from the testnet Test IDP. A mainnet deployment must use mainnet identity verification (real identity providers) before the badge means anything about a real person.
- The facilitator and seller in the demo are self-hosted by the same operator (three accounts, one test identity). The payment, sponsorship, badge checks and audit anchor are real testnet transactions; a production deployment separates these roles across operators.
- Guardrail policy is code-level (`src/guardrails.mjs`); the owner approves limits by configuration, not by an on-chain policy contract. OpenTab lines are the on-chain enforcement path and are the next integration step.

## Path to production

1. Mainnet identity verification for owners; badge then binds a verified person to the agent (the Article 12 accountability chain).
2. OpenTab credit lines as the on-chain spending envelope (line limit, per-seller caps, cycle settlement), with SetPay guardrails as the agent-side policy mirror.
3. Hosted facilitator + seller onboarding so third-party agents can sell data to SetPay buyers; PLT stablecoin pricing (EURR/USDR) next to CCD.
4. Audit anchoring batched per cycle with public verification tooling (recompute chain → check anchor → check payment txs).

## Run it

```bash
npm install
node scripts/create-account-v2.mjs    # testnet identity + account + faucet (idempotent)
node scripts/register-agent.mjs       # Agent Registry registration + badge card
node scripts/pin-card-hash.mjs        # pin card hash, verify badge
node scripts/create-extra-accounts.mjs # seller + facilitator accounts
node scripts/register-seller.mjs      # seller agent registration (REGISTER=1, then PIN=1)
node scripts/demo.mjs                 # x402 demo: pay, refuse, refuse, anchor
node scripts/verify-demo.mjs          # recompute audit chain, read anchor back
node scripts/cis8-link.mjs            # bind the EVM key in CIS-8
```

Secrets (seed, keys) live outside the repo (chmod 600) and are never committed or printed.

## Proofs

See [PROOFS.md](PROOFS.md) — every transaction hash, badge, and verification result, all checkable on CCDScan.
