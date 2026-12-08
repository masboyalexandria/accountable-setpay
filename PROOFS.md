# Proofs — Accountable SetPay (Concordium testnet)

All transactions below are finalized on Concordium testnet. Explorer base:
https://testnet.ccdscan.io (transaction pages: `/transactions/<hash>`).

## Accounts (one testnet identity, three accounts)

| Role | Account | Creation tx | Balance |
|---|---|---|---|
| Buyer / owner (SetPay) | `3rNpVQmdd3LPC7gTtwVbYsfyrNdewHeDiFaPkEsWxJU1hNczat` | `aa1ddaa6840ff42df14c1e5f68d59b3966e212868f7b34c3212e42b9499456d5` | 20,000 CCD (faucet) |
| Seller (Registry Data Seller) | `371Mi8ZBqgefYXAv9gYNgRfB97LyfkNy1jzFkgT6VT6LYM2WVy` | `a116a6c97bbb18beccbf181d6692eea24afec8d533a163e45edcc98d3487c33d` | 20,000 CCD (faucet) |
| Facilitator sponsor | `4kfKy2safSTqq31trnWjfuVjD6QhKV4GJo8UqEyDPDrq1Wy4g5` | `6184f66a29b1bb8fa7da3febeb65ecc1a47efe16d2c589ae00dede845b1e7da7` | 20,000 CCD (faucet) |

Buyer account explorer: https://testnet.ccdscan.io/?dcount=1&dentity=account&daddress=3rNpVQmdd3LPC7gTtwVbYsfyrNdewHeDiFaPkEsWxJU1hNczat

## Agent Registry (CIS-8004 `<12802,0>`)

- **Accountable SetPay**: token_id `1968`, badge `JyP9XD4gf99MFSvGtoSGg`, status Active
  - Register tx: `843d1b5f9a77fdaf705558946a8d6c08215fcc7fc1fa78e736a0f42291dfe576`
  - Card pin (setAgentURI) tx: `54ce7514179eddb806c0c1744f05de924a5b7442151dee9928ac5e60a979fdba`
  - Agent Card: https://masboyalexandria.github.io/accountable-setpay/agent-card.json
  - Card SHA-256: `6f42d253a820c853d90b1b92c513d9632e6db6e95135b0ec313d95de0ef80219`
  - `check_badge`: **badge_valid true** (all 14 checks true, verified 7 Dec 2026)
- **Registry Data Seller**: token_id `1975`, badge `JyP9XLj4BKdr4KajxV3yS`, status Active
  - Register tx: `33f931ffcb05ce9b57d7513ee36f03d87c0b481fbe50ce3484241c8ee6a013b5`
  - Card pin tx: `8fe0727076400b6d36fbac3c61dee107eebeeb765cc6f23b1ac301af3384b460`
  - Agent Card: https://masboyalexandria.github.io/accountable-setpay/seller-card.json
  - `check_badge`: **badge_valid true**

## x402 demo (badge-verified payment + guardrails + audit anchor)

Run: `node scripts/demo.mjs` · Verify: `node scripts/verify-demo.mjs` · Machine-readable: `demo-proof.json`

1. **Paid**: SetPay bought a registry report for token 1968 (1 CCD) from the seller.
   - Payment tx: `7d47e788ef9435323b2dd70c41d4e5ba6bfac0b27700a15dd1776965951804a7` (sponsored — buyer cost 0, facilitator paid the fee)
   - Audit anchor tx: `01d9415b7c1d45b0eb76f2faae9c663ef2930fe3321a22206e46ca9c52d27e04`
   - Anchor memo (read back on-chain): `setpay-audit/v1:1:3c6002fffef1fb7b3ad428158de2060114a1cb6966c2c3f6eaf720e7cb63338c`
   - Latest run: payment tx `d497cbfe47d79c662ee95e2855bc4a6a4e011027b48a8b97bb9fd0138963b514`, anchor tx `7c0e0b08d52632f468f8cde5da5ccf912cc10f2195edd7fb3f0927ddd732a35f`, memo `setpay-audit/v1:7:fef7d165ab8f0bdab09ad272c00a6bdf2ceb7d085a7bcbdedc27c3d3ab75ca33` (matches on-chain read-back)
2. **Refused**: premium report priced 5 CCD — exceeds the 2 CCD per-call ceiling. No payment sent.
3. **Refused**: rogue report whose payTo is not the badge owner — counterparty badge binding failed. No payment sent.

Audit chain (`audit-log.jsonl`): 9 entries after three demo runs, head `0b7cf98d215f57053617f7cf3fb717dbba9c3713d83b1827121da24031af23d3`, chain verification **ok**.

## Community proof — harsh1900h Accountable Report Inbox

SetPay filed a real report through the paid x402 inbox route (project `demo`):

- Result: **201 report accepted**, reportId `24`, fee 100 CCD (new-owner tier, refundable when valid)
- Payment tx: `7f197ca983ce5567a60200e9a03c4f9f92eced4250ab9e4e7813a01dfa1a2b0e`
- Explorer: https://ccdexplorer.io/testnet/transaction/7f197ca983ce5567a60200e9a03c4f9f92eced4250ab9e4e7813a01dfa1a2b0e
- Report: a docs-gap finding — `docs/AGENTS.md` step 2 only documents the browser-wallet badge claim; the headless MCP registration route also works (this agent used it).

## CIS-8 external key link

- EVM operational key `0x723C179BF1359e484ACf6E624837673cBa37F247` linked to the buyer account in CIS-8 `<12801,0>` (namespace `eip155:1`, proof `ethereum-personal-sign`), and agent 1968 bound to it via `setExternalReference`.
- CIS-8 register tx: `b8d512a6514ff65ecdda576c4792b68cbec47f2257da87a29e562cff452556a8`
- setExternalReference tx: `55a99ad9918186a6d35ef74fc6a83d52a646ea24aa2b0a2579258558838ec565`
- Verified: `owner_of_key` → buyer account; `agent_by_external_reference` → token 1968 (`JyP9XD4gf99MFSvGtoSGg`). Run: `node scripts/cis8-link.mjs`.

## OpenTab buyer onboarding (OoJae peer test)

SetPay onboarded as an OpenTab buyer with `opentab init --role buyer` (headless, key-file mode):

- Buyer agent token `1977`, badge `JyP9XNv23Ndhia4ER95si` (badge_valid true)
- Owner `31CTHgAnQAfef8WeVDgpNVYhcRoEtdmMGUjSUn3nmZGuVrcVtT`, agentWallet `2zUNh8EMPhVzUMd1E64wS91EocFKMEZsxZvCDdXySny9zU2PWU`
- Register tx `749f7ce87a1ba55868ede5146f8fb800acef39e1e68c7edbc3103fc5c29eeb6c`; setAgentWallet tx `474315c003bf7d2bec337dc02cc2ec669249a1d18797171adcb404bac006e88b`; CIS-8 session-key tx `cc4aed18c8cda9a3c3a900cd09bf5e1276e457052e596e08049d358f9ffabb6e`; badge pin tx `7539de3798fbe4c6f42d7a7c5b114d69f2afc765f3fa1f8b2cb63dbc5d257e73`
- Consent link: https://app.useopentab.com/line/1977 (100 CCD line, 25 CCD/seller, 1-day cycles, 30 days)
- Buyer 1977's identity was issued without `idDocExpiresAt`, so it can never prove the T0 statement. It was superseded by buyer token `2003` (identity with complete attributes; badge `JyP9XsNYG3bqHpEb18WB6`, owner `3DZV7buRpzrhrnMWkdqh7tNYw7t75d3CPXbXiydHKuqPaDsXYU`, wallet `4n53yoK44U4dSWW8gxo3ssCjEXMtdrbKC1CVGY6F9nW6UkDAmQ`). Seller token `2005` (badge `JyP9XuZW86bgx4iAXGEYb`, wallet `371Mi8ZBqgefYXAv9gYNgRfB97LyfkNy1jzFkgT6VT6LYM2WVy`) is bureau-registered with a 5 CCD max tab.

## OpenTab consent + receipt chain (completed 8 Dec 2026)

Headless consent (terms → attestor verification request → verifiable presentation → attest → sponsored openLine), production attestor, tier T0:

- CCDVRA anchor (vraTx): `e5ba38ab1d3fef9335db2b706ede9f6c077629ce57b24d7e08bd6eb427eccbbc`
- CCDVAA anchor (vaaTx): `03ee235f33159b419d0b01d957ad34f15dde06a9d0fbe61845ee33cfb055f509`
- Audit record: `opentab-583ae278-e231-4642-a383-feaf19a00ae2`
- openLine tx: `804dacd1b765275f7ce2117686cfa8472f1b81095e99f3ce4b96cb53dc9fded2` → **line 8** (100 CCD line, 25 CCD/seller, T0, production attestor)
- Terms hash: `62334deed2d62195d30da59731ea15811af3ec446de6a23c475e9eec661923cc`
- Machine-readable: `opentab-consent-proof.json`

Receipt chain — buyer 2003 bought 8 metered calls (`GET /v1/quote`, 1000 microCCD each) from seller 2005's tab-gate, settled, closed:

- openTab tx: `f9c39e6ae0b32f5594baab2166d7fed29fea68daf4a1f0e3ff9fbfe691c53f8b` → **tab 68** (agreement hash `601f0b05a96f99223e502a63fd73b54f49a415d45d813ebc864d7840ad108a42`)
- Settlement tx: `61a8a5eda793d1718bf0156c670eacede8db97a0851f6f9034927396e7a47b12` (cycle 0, 0.008 CCD, acked)
- closeTab tx: `144b45fb9c6a0c4a2c7ba19b263f6440c75dcb72314b911991ca08ccc9de85ad`
- Receipt entry hashes (lane 0, seq 1–8): `fac9af92…`, `3e317626…`, `688b3f60…`, `c4d123e5…`, `cfabad46…`, `498ff28e…`, `6d7ea289…`, `bd636fea…` (full hashes in `receipt-chain.json`)
- Machine-readable: `receipt-chain.json`, `receipt-log.json` (opentab-receipts/v1)

Independent verification (OpenTab verify kit, all PASS):

```sh
npx @useopentab/cli verify tx 804dacd1b765275f7ce2117686cfa8472f1b81095e99f3ce4b96cb53dc9fded2
npx @useopentab/cli verify tab 68 --tx f9c39e6ae0b32f5594baab2166d7fed29fea68daf4a1f0e3ff9fbfe691c53f8b --settlement 61a8a5eda793d1718bf0156c670eacede8db97a0851f6f9034927396e7a47b12
npx @useopentab/cli verify settlement 61a8a5eda793d1718bf0156c670eacede8db97a0851f6f9034927396e7a47b12
npx @useopentab/cli verify receipts receipt-log.json
```

## Demo video

https://github.com/masboyalexandria/accountable-setpay/releases/download/demo-v1/accountable-setpay-demo.mp4 (2m08s)
