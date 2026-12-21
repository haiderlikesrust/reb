import { PublicKey } from "@solana/web3.js";
import {
  getPumpProgram,
  getPumpAmmProgram,
  canonicalPumpPoolPda,
} from "@pump-fun/pump-sdk";
import bs58 from "bs58";
import { account, move } from "./rules.mjs";

const curve = getPumpProgram(null),
  amm = getPumpAmmProgram(null);
export function instructions(tx) {
  return [
    ...tx.transaction.message.instructions,
    ...tx.meta.innerInstructions.flatMap((x) => x.instructions),
  ];
}
function assertData(tx) {
  if (
    !tx?.meta?.innerInstructions ||
    !tx.meta.preTokenBalances ||
    !tx.meta.postTokenBalances
  )
    throw Error("Missing RPC metadata");
}
export function outflows(tx, mint) {
  assertData(tx);
  const keys = tx.transaction.message.accountKeys;
  const owners = new Map(
    [...tx.meta.postTokenBalances, ...tx.meta.preTokenBalances]
      .filter((b) => b.mint === mint)
      .map((b) => [String(keys[b.accountIndex].pubkey), b.owner]),
  );
  const banned = new Set();
  for (const ix of instructions(tx)) {
    if (!["spl-token", "spl-token-2022"].includes(ix.program)) continue;
    const info = ix.parsed?.info;
    if (!info) continue;
    const source = owners.get(info.source ?? info.account);
    if (
      source &&
      (/^(transfer|burn)/.test(ix.parsed.type) ||
        (ix.parsed.type === "setAuthority" &&
          info.authorityType === "accountOwner"))
    )
      banned.add(source);
  }
  return banned;
}
export function indexTx(s, tx, mint, creator) {
  assertData(tx);
  const signature = tx.transaction.signatures[0];
  const pool = String(canonicalPumpPoolPda(new PublicKey(mint)));
  const changes = new Map(),
    buys = new Map();
  const banned = outflows(tx, mint);
  for (const [balances, sign] of [
    [tx.meta.preTokenBalances, -1n],
    [tx.meta.postTokenBalances, 1n],
  ]) {
    for (const b of balances) {
      if (
        b.mint !== mint ||
        !b.owner ||
        b.owner === creator ||
        !PublicKey.isOnCurve(new PublicKey(b.owner).toBytes())
      )
        continue;
      changes.set(
        b.owner,
        (changes.get(b.owner) ?? 0n) + sign * BigInt(b.uiTokenAmount.amount),
      );
    }
  }
  for (const ix of instructions(tx)) {
    if (!ix.data) continue;
    const program = ix.programId.equals(curve.programId)
      ? curve
      : ix.programId.equals(amm.programId)
        ? amm
        : null;
    if (!program) continue;
    const bytes = Buffer.from(bs58.decode(ix.data));
    // Anchor self-CPI events. Ignore user-controlled log messages.
    if (bytes.subarray(0, 8).toString("hex") !== "e445a52e51cb9a1d") continue;
    const event = program.coder.events.decode(
      bytes.subarray(8).toString("base64"),
    );
    if (!event) continue;
    const d = event.data,
      user = String(d.user);
    const curveBuy =
      event.name === "tradeEvent" && String(d.mint) === mint && d.isBuy;
    const poolBuy = event.name === "buyEvent" && String(d.pool) === pool;
    if (!curveBuy && !poolBuy) continue;
    const prev = buys.get(user) ?? { units: 0n, cost: 0n };
    prev.units += BigInt(curveBuy ? d.tokenAmount : d.baseAmountOut);
    prev.cost += curveBuy
      ? BigInt(d.solAmount) + BigInt(d.fee) + BigInt(d.creatorFee)
      : BigInt(d.userQuoteAmountIn);
    buys.set(user, prev);
  }
  for (const [address, delta] of changes) {
    const a = account(s, address);
    if (banned.has(address)) a.banned = true;
    const b = buys.get(address);
    const reward =
      s.pending?.signature === signature && s.pending.recipient === address;
    if (reward) {
      if (delta !== BigInt(s.pending.units))
        throw Error("Unexpected reward balance");
      s.history.unshift({
        signature,
        address,
        amount: Number(delta) / 10 ** s.decimals,
        at: tx.blockTime * 1000,
      });
    }
    move(a, delta, b && b.units === delta ? b.cost : 0n, reward);
  }
}

// Walk backward to a known checkpoint, then replay in ledger order.
export async function sync(connection, mint, creator, s, save) {
  let before;
  const queue = [];
  outer: while (true) {
    const page = await connection.getSignaturesForAddress(
      mint,
      { before, limit: 1000 },
      "finalized",
    );
    for (const row of page) {
      if (row.signature === s.cursor) break outer;
      queue.push(row);
    }
    if (page.length < 1000) {
      if (s.cursor) throw Error("Archive RPC missing checkpoint");
      break;
    }
    before = page.at(-1).signature;
  }
  queue.reverse();
  if (
    !s.cursor &&
    queue.find((r) => !r.err)?.signature !== process.env.LAUNCH_SIGNATURE
  )
    throw Error("Missing launch transaction");
  const behind = queue.length > 100;
  const batch = queue.slice(0, 100);
  while (batch.length) {
    const rows = batch.splice(0, 10);
    const txs = await Promise.all(
      rows.map((r) =>
        r.err
          ? null
          : connection.getParsedTransaction(r.signature, {
              commitment: "finalized",
              maxSupportedTransactionVersion: 0,
            }),
      ),
    );
    rows.forEach((row, i) => {
      if (!row.err) indexTx(s, txs[i], String(mint), creator);
      s.cursor = row.signature;
    });
  }
  if (behind) {
    s.status = "Syncing";
    s.updated = Date.now();
    await save(s);
  }
  return !behind;
}
