// Hash-chained payment audit log with on-chain anchoring.
//
// Every payment decision (paid or refused) becomes an entry. Each entry hashes
// the previous entry's hash, so history cannot be rewritten silently. After a
// payment settles, the buyer anchors the current chain head on-chain with a
// transfer-with-memo: "setpay-audit/v1:<seq>:<headHash>". Anyone can recompute
// the chain from the JSONL file and check it against the anchor transaction.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import {
  AccountAddress, AccountTransactionType, CcdAmount, DataBlob,
  TransactionExpiry, signTransaction,
} from "web-sdk9";

export const AUDIT_PATH = new URL("../audit-log.jsonl", import.meta.url).pathname;

function sha256hex(s) {
  return createHash("sha256").update(s).digest("hex");
}

export function readAudit() {
  if (!existsSync(AUDIT_PATH)) return [];
  return readFileSync(AUDIT_PATH, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

export function spentTodayMicroCcd(entries, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  return entries
    .filter((e) => e.type === "payment" && e.ts.startsWith(day))
    .reduce((acc, e) => acc + BigInt(e.amountMicroCcd), 0n);
}

export function appendEntry(entry) {
  const entries = readAudit();
  const prev = entries[entries.length - 1];
  const withChain = {
    seq: entries.length + 1,
    ts: new Date().toISOString(),
    ...entry,
    prevHash: prev ? prev.hash : "0".repeat(64),
  };
  withChain.hash = sha256hex(JSON.stringify(withChain));
  appendFileSync(AUDIT_PATH, JSON.stringify(withChain) + "\n");
  return withChain;
}

/** Recompute the whole chain. Returns { ok, head, count, brokenAt? }. */
export function verifyChain(entries = readAudit()) {
  let prevHash = "0".repeat(64);
  for (const e of entries) {
    const { hash, ...rest } = e;
    if (e.prevHash !== prevHash) return { ok: false, brokenAt: e.seq, head: prevHash, count: entries.length };
    if (sha256hex(JSON.stringify(rest)) !== hash) return { ok: false, brokenAt: e.seq, head: prevHash, count: entries.length };
    prevHash = hash;
  }
  return { ok: true, head: prevHash, count: entries.length };
}

/**
 * Anchor the current chain head on-chain: a 1 microCCD self-transfer whose
 * memo carries "setpay-audit/v1:<seq>:<headHash>".
 * @returns tx hash (finalized)
 */
export async function anchorHead({ client, senderAddress, signer }) {
  const entries = readAudit();
  const head = entries[entries.length - 1];
  if (!head) throw new Error("audit log is empty");
  const memo = `setpay-audit/v1:${head.seq}:${head.hash}`;
  const sender = AccountAddress.fromBase58(senderAddress);
  const { nonce } = await client.getNextAccountNonce(sender);
  const tx = {
    type: AccountTransactionType.TransferWithMemo,
    header: { sender, nonce, expiry: TransactionExpiry.futureMinutes(10) },
    payload: {
      amount: CcdAmount.fromMicroCcd(1n),
      toAddress: sender,
      memo: new DataBlob(Buffer.from(memo, "utf8")),
    },
  };
  const signature = await signTransaction(tx, signer);
  const hash = await client.sendAccountTransaction(tx, signature);
  await client.waitForTransactionFinalization(hash, 180000);
  return { txHash: hash.toString(), memo };
}
