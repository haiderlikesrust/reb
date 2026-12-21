import BN from "bn.js";
import test from "node:test";
import assert from "node:assert/strict";
import { account, move, rank, fresh } from "./lib/rules.mjs";
import { affordable } from "./lib/chain.mjs";
import { indexTx, sync } from "./lib/indexer.mjs";
import { Keypair } from "@solana/web3.js";
import { getPumpProgram } from "@pump-fun/pump-sdk";
import bs58 from "bs58";
const key = () => Keypair.generate().publicKey;
function sample() {
  const s = fresh(10000n, 0);
  for (let i = 0; i < 10; i++)
    move(account(s, "top" + i), 400n, i % 2 ? 1200n : 400n);
  return s;
}
test("equal-weight target, partial fill and stop at target", () => {
  const s = sample(),
    a = account(s, "a");
  move(a, 100n, 600n);
  assert.equal(rank(s).target, 0.002);
  assert.equal(rank(s).rows[0].needed, "200");
  move(a, 80n, 0n, true);
  assert.equal(rank(s).rows[0].needed, "120");
  move(a, 120n, 0n, true);
  assert.equal(rank(s).rows.find((r) => r.address === "a").status, "On target");
});
test("purchases plus rewards and incoming transfers stop at 3.5%", () => {
  const s = sample(),
    a = account(s, "a");
  move(a, 250n, 2500n);
  move(a, 10n);
  move(a, 80n, 0n, true);
  assert.equal(rank(s).rows[0].needed, "10");
  move(a, 10n, 0n, true);
  assert.equal(rank(s).rows[0].status, "At cap");
  move(a, -1n);
  move(a, 1n, 5n);
  assert.equal(rank(s).rows[0].status, "Blacklisted");
});
test("wait for ten priced wallets", () => {
  const s = fresh(1000n);
  move(account(s, "x"), 1n, 200n);
  assert.equal(rank(s).rows[0].status, "Waiting");
});
test("binary search stays under fee budget", () => {
  assert.equal(
    affordable(1000n, 100n, (n) => n * 3n),
    33n,
  );
  assert.equal(
    affordable(5n, 100n, (n) => n * 3n),
    5n,
  );
});
test("same transaction outgoing and incoming still blacklists", () => {
  const s = sample(),
    mint = String(key()),
    owner = String(key()),
    source = key();
  const b = { accountIndex: 0, mint, owner, uiTokenAmount: { amount: "10" } };
  const ix = {
    program: "spl-token-2022",
    parsed: { type: "transferChecked", info: { source: String(source) } },
  };
  const tx = {
    transaction: {
      signatures: ["id"],
      message: { accountKeys: [{ pubkey: source }], instructions: [ix] },
    },
    meta: {
      preTokenBalances: [b],
      postTokenBalances: [b],
      innerInstructions: [],
    },
  };
  indexTx(s, tx, mint, "creator");
  assert.ok(s.accounts[owner].banned);
});
test("native Pump event from signed program CPI supplies cost basis", () => {
  const s = sample(),
    mint = key(),
    owner = key(),
    source = key(),
    program = getPumpProgram(null);
  const type = program.idl.types.find((t) => t.name === "tradeEvent");
  const data = Object.fromEntries(
    type.type.fields.map((f) => [
      f.name,
      f.type === "pubkey"
        ? key()
        : f.type === "string"
          ? "buy"
          : f.type === "bool"
            ? false
            : typeof f.type === "object"
              ? []
              : 0,
    ]),
  );
  Object.assign(data, {
    user: owner,
    mint,
    isBuy: true,
    solAmount: 500,
    tokenAmount: 20,
    fee: 2,
    creatorFee: 1,
  });
  for (const f of type.type.fields)
    if (/^[iu](64|128)$/.test(f.type)) data[f.name] = new BN(data[f.name]);
  const payload = program.coder.types.encode("tradeEvent", data);
  const ix = {
    programId: program.programId,
    data: bs58.encode(
      Buffer.concat([
        Buffer.from("e445a52e51cb9a1d", "hex"),
        Buffer.from(
          program.idl.events.find((e) => e.name === "tradeEvent").discriminator,
        ),
        payload,
      ]),
    ),
  };
  indexTx(
    s,
    {
      transaction: {
        signatures: ["sig"],
        message: { accountKeys: [{ pubkey: source }], instructions: [] },
      },
      meta: {
        preTokenBalances: [],
        postTokenBalances: [
          {
            accountIndex: 0,
            mint: String(mint),
            owner: String(owner),
            uiTokenAmount: { amount: "20" },
          },
        ],
        innerInstructions: [{ instructions: [ix] }],
      },
    },
    String(mint),
    "creator",
  );
  assert.equal(s.accounts[owner].cost, "503");
});
test("missing archive checkpoint fails closed", async () => {
  await assert.rejects(
    sync({ getSignaturesForAddress: async () => [] }, key(), "creator", {
      cursor: "abc",
    }),
    /checkpoint/,
  );
});

import { profile } from "./lib/profile.mjs";
test("X account only links to a profile on x.com", () => {
  for (const value of ["demo", "@demo", "https://x.com/demo/"])
    assert.equal(profile(value), "https://x.com/demo");
  for (const value of [
    undefined,
    "",
    "https://x.com.example/demo",
    "https://x.com/demo/status/1",
  ])
    assert.equal(profile(value), null);
});
