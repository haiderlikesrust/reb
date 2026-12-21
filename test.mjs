import BN from "bn.js";
import test from "node:test";
import assert from "node:assert/strict";
import { account, move, rank, fresh } from "./lib/rules.mjs";
import { affordable } from "./lib/chain.mjs";
import { indexTx, sync } from "./lib/indexer.mjs";
import { Keypair } from "@solana/web3.js";
import { getPumpProgram } from "./lib/pump.mjs";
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
import { creatorConfig, resolveCreator } from "./lib/chain.mjs";

test("creator is discovered without secrets and the signer must match the curve", async () => {
  const pair = Keypair.generate(),
    mint = key();
  const sdk = { fetchBondingCurve: async () => ({ creator: pair.publicKey }) };
  const env = { CREATOR_SECRET: bs58.encode(pair.secretKey) };
  assert.equal(creatorConfig({}).user, null);
  assert.equal(creatorConfig(env).signer, null);
  assert.ok(creatorConfig(env).user.equals(pair.publicKey));
  assert.ok(
    creatorConfig({ ...env, PAYOUTS_ENABLED: "true" }).signer.publicKey.equals(
      pair.publicKey,
    ),
  );
  assert.ok((await resolveCreator(sdk, mint, null)).equals(pair.publicKey));
  assert.ok(
    (await resolveCreator({}, mint, null, String(pair.publicKey))).equals(
      pair.publicKey,
    ),
  );
  await assert.rejects(resolveCreator(sdk, mint, key()), /does not match/);
  assert.throws(
    () => creatorConfig({ ...env, CREATOR: String(key()) }),
    /mismatch/,
  );
  assert.throws(() => creatorConfig({ PAYOUTS_ENABLED: "true" }), /require/);
  assert.throws(() => creatorConfig({ CREATOR_SECRET: "invalid" }), /base58/);
});

function launchFixture(name = "createV2", inner = false) {
  const mint = key(),
    pump = getPumpProgram(null);
  const ix = {
    programId: pump.programId,
    accounts: [mint],
    data: bs58.encode(
      Uint8Array.from(
        pump.idl.instructions.find((i) => i.name === name).discriminator,
      ),
    ),
  };
  const rows = [
    { signature: "trade" },
    { signature: "launch" },
    { signature: "dust" },
    { signature: "failed", err: {} },
  ];
  const read = [];
  const rpc = {
    getSignaturesForAddress: async () => rows,
    getParsedTransaction: async (signature, config) => {
      assert.equal(config.maxSupportedTransactionVersion, 1);
      read.push(signature);
      const instructions = signature === "launch" ? [ix] : [];
      return {
        version: 1,
        transaction: {
          signatures: [signature],
          message: { accountKeys: [], instructions: inner ? [] : instructions },
        },
        meta: {
          err: null,
          preTokenBalances: [],
          postTokenBalances: [],
          innerInstructions: inner ? [{ instructions }] : [],
        },
      };
    },
  };
  return { mint, ix, read, rpc, rows };
}
for (const name of ["create", "createV2"])
  test(
    "discovers " + name + " and resumes without replaying creation",
    async () => {
      const { mint, rpc, read } = launchFixture(name, name === "createV2");
      const s = fresh(1000n),
        creator = String(key());
      let checkpoint;
      assert.equal(
        await sync(
          rpc,
          mint,
          creator,
          s,
          async (data) => {
            checkpoint = structuredClone(data);
          },
          "",
        ),
        true,
      );
      assert.equal(checkpoint.launchSignature, "launch");
      assert.equal(checkpoint.cursor, "launch");
      assert.equal(s.cursor, "trade");
      assert.deepEqual(read, ["dust", "launch", "trade"]);
      read.length = 0;
      await sync(rpc, mint, creator, checkpoint, async () => {}, "launch");
      assert.deepEqual(read, ["trade"]);
      await assert.rejects(
        sync(rpc, mint, creator, checkpoint, async () => {}, "other"),
        /conflicts/,
      );
    },
  );
test("wrong mint, unrelated program, truncated history or wrong launch pin cannot start a ledger", async () => {
  for (const mode of ["mint", "program", "pruned", "pin"]) {
    const { mint, rpc, ix, rows } = launchFixture();
    if (mode === "mint") ix.accounts = [key()];
    if (mode === "program") ix.programId = key();
    if (mode === "pruned") rows.splice(1);
    const state = fresh(1000n);
    await assert.rejects(
      sync(
        rpc,
        mint,
        "creator",
        state,
        async () => assert.fail(),
        mode === "pin" ? "other" : "",
      ),
      /not found|mismatch/,
    );
    assert.equal(state.cursor, null);
  }
});
import { funding, debit } from "./lib/chain.mjs";
test("wallet allocation survives restart and excludes fees and reserve", () => {
  const s = {credit: "5000000"};
  assert.equal(funding(s, 100000000n, false, true), 5000000n);
  assert.equal(funding(s, 100000000n, true, false), 80000000n);
  assert.equal(s.walletAllocation, undefined);
  assert.equal(funding(s, 100000000n, true, true), 80000000n);
  debit(s, 10000000n);
  assert.equal(s.walletSpent, "5000000");
  assert.equal(funding(JSON.parse(JSON.stringify(s)), 200000000n, true, true), 70000000n);
  assert.equal(funding(s, 19000000n, true, true), 0n);
  assert.equal(funding(s, 50000000n, false, true), 0n);
});
import { revalidate } from "./lib/chain.mjs";
test("a busy mint must reach a verified head with unchanged recipient and sufficient room", async () => {
  const recipient = String(key());
  const s = sample();
  move(account(s, recipient), 100n, 600n);
  s.cursor = "a";
  const rpc = {
    getSignaturesForAddress: async (_, { limit }) =>
      [{signature:"b", err:{}}, {signature:"a"}].slice(0, limit),
    getParsedTokenAccountsByOwner: async () => ({
      value: [{account:{data:{parsed:{info:{tokenAmount:{amount:"100"}}}}}}],
    }),
  };
  const check = (units) => revalidate(rpc, key(), s, {recipient, units}, async () => {});
  assert.equal(await check("50"), true);
  assert.equal(s.cursor, "b");
  s.cursor = "a";
  assert.equal(await check("251"), false);
  s.cursor = "a";
  s.accounts[recipient].banned = true;
  assert.equal(await check("50"), false);
  rpc.getParsedTokenAccountsByOwner = async () => ({value:[]});
  assert.equal(await check("50"), false);
});
