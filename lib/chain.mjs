import {
  Connection,
  Keypair,
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import {
  NATIVE_MINT,
  getAssociatedTokenAddressSync,
  createTransferCheckedInstruction,
} from "@solana/spl-token";
import {
  OnlinePumpSdk,
  PUMP_SDK,
  canonicalPumpPoolPda,
  getBuySolAmountFromTokenAmount,
  OnlinePumpAmmSdk,
  PUMP_AMM_SDK,
  buyBaseInput,
} from "./pump.mjs";
import BN from "bn.js";
import bs58 from "bs58";
import { rank, fresh } from "./rules.mjs";
import { sync, outflows } from "./indexer.mjs";

export function affordable(limit, budget, quote) {
  let lo = 0n,
    hi = limit;
  while (hi > lo) {
    const mid = (hi + lo + 1n) / 2n;
    if (quote(mid) <= budget) lo = mid;
    else hi = mid - 1n;
  }
  return lo;
}
const bn = (x) => new BN(String(x));
async function buy(
  connection,
  sdk,
  mint,
  user,
  tokenProgram,
  state,
  s,
  limit,
  budget,
) {
  let quote, build;
  if (state.bondingCurve.complete) {
    const swap = await new OnlinePumpAmmSdk(connection).swapSolanaState(
      canonicalPumpPoolPda(mint),
      user,
    );
    const { pool } = swap;
    if (
      !pool.quoteMint.equals(NATIVE_MINT) ||
      !pool.baseMint.equals(mint) ||
      !pool.coinCreator.equals(user)
    )
      throw Error("Unsupported pool");
    limit =
      limit < BigInt(swap.poolBaseAmount)
        ? limit
        : BigInt(swap.poolBaseAmount) - 1n;
    quote = (n) =>
      BigInt(
        buyBaseInput({
          ...swap,
          base: bn(n),
          slippage: 1,
          baseReserve: swap.poolBaseAmount,
          quoteReserve: swap.poolQuoteAmount,
          virtualQuoteReserves: pool.virtualQuoteReserves,
          quoteMint: pool.quoteMint,
          creator: pool.creator,
          coinCreator: pool.coinCreator,
          isMayhemMode: pool.isMayhemMode,
          creatorFeeBps: pool.creatorFeeBps,
        }).maxQuote,
      );
    build = (n) => PUMP_AMM_SDK.buyBaseInput(swap, bn(n), 1);
  } else {
    const global = await sdk.fetchGlobal(),
      feeConfig = await sdk.fetchFeeConfig();
    const available = BigInt(state.bondingCurve.realTokenReserves);
    limit = limit < available ? limit : available;
    const cost = (n) =>
      getBuySolAmountFromTokenAmount({
        global,
        feeConfig,
        mintSupply: bn(s.supply),
        bondingCurve: state.bondingCurve,
        amount: bn(n),
      });
    quote = (n) => (BigInt(cost(n)) * 101n) / 100n;
    build = (n) =>
      PUMP_SDK.buyInstructions({
        ...state,
        global,
        mint,
        user,
        amount: bn(n),
        solAmount: cost(n),
        slippage: 1,
        tokenProgram,
      });
  }
  const units = affordable(limit, budget, quote);
  if (!units || quote(units) <= 0n) return null;
  return { units, max: String(quote(units)), instructions: await build(units) };
}

// Recheck the recipient's full current holdings and audit the ATA even for
// legacy transfers that did not include the mint as an instruction account.
async function verify(connection, mint, tokenProgram, address, s, units) {
  const owner = new PublicKey(address),
    ata = getAssociatedTokenAddressSync(mint, owner, false, tokenProgram);
  const a = s.accounts[address];
  const { value } = await connection.getParsedTokenAccountsByOwner(
    owner,
    { mint },
    "confirmed",
  );
  if (value.length !== 1 || !value[0].pubkey.equals(ata)) return null;
  const balance = BigInt(value[0].account.data.parsed.info.tokenAmount.amount);
  if (balance + units > (BigInt(s.supply) * 35n) / 1000n) return null;
  let before;
  while (true) {
    const page = await connection.getSignaturesForAddress(
      ata,
      { before, limit: 1000 },
      "finalized",
    );
    for (const r of page) {
      if (r.err) continue;
      const tx = await connection.getParsedTransaction(r.signature, {
        commitment: "finalized",
        maxSupportedTransactionVersion: 1,
      });
      if (outflows(tx, String(mint)).has(address)) {
        a.banned = true;
        return null;
      }
    }
    if (page.length < 1000) break;
    before = page.at(-1).signature;
  }
  return balance === BigInt(a.balance) ? ata : null;
}

export function creatorConfig({ CREATOR, CREATOR_SECRET, PAYOUTS_ENABLED }) {
  const enabled = PAYOUTS_ENABLED === "true";
  const secret = CREATOR_SECRET?.trim();
  if (enabled && !secret) throw Error("Payouts require CREATOR_SECRET");
  let key;
  if (secret) {
    try {
      key = Keypair.fromSecretKey(bs58.decode(secret));
    } catch {
      throw Error("CREATOR_SECRET must be a base58 Solana keypair");
    }
  }
  const expected = CREATOR?.trim() ? new PublicKey(CREATOR.trim()) : null;
  if (key && expected && !key.publicKey.equals(expected))
    throw Error("Dedicated creator key mismatch");
  return { user: key?.publicKey ?? expected, signer: enabled ? key : null };
}

export async function resolveCreator(sdk, mint, configured, previous) {
  const user = previous
    ? new PublicKey(previous)
    : (await sdk.fetchBondingCurve(mint)).creator;
  if (configured && !user.equals(configured))
    throw Error("Wallet does not match Pump.fun creator");
  return user;
}

const reserve = 20000000n;
export function funding(s, balance, useWallet, activate) {
  const available = balance > reserve ? balance - reserve : 0n;
  const credit = BigInt(s.credit);
  // Snapshot existing principal once. Previously claimed fees are already in SOL.
  const principal = available > credit ? available - credit : 0n;
  if (useWallet && activate && !s.pending)
    s.walletAllocation ??= String(principal);
  const remaining = BigInt(s.walletAllocation ?? principal) - BigInt(s.walletSpent ?? 0);
  const limit = credit + (useWallet ? remaining : 0n);
  return available < limit ? available : limit;
}

export function debit(s, amount) {
  const credit = BigInt(s.credit);
  const fees = amount < credit ? amount : credit;
  s.credit = String(credit - fees);
  s.walletSpent = String(BigInt(s.walletSpent ?? 0) + amount - fees);
}

// A new finalized slot can land while a transaction is being simulated.
// Replay it and re-rank before retrying the same strict head check.
export async function revalidate(connection, mint, s, pending, save) {
  const address = pending.recipient;
  const balance = s.accounts[address].balance;
  for (let attempt = 0; attempt < 5; attempt++) {
    const [head, check] = await Promise.all([
      connection.getSignaturesForAddress(mint, { limit: 1 }, "finalized"),
      connection.getParsedTokenAccountsByOwner(
        new PublicKey(address), { mint }, "confirmed",
      ),
    ]);
    if (check.value.length !== 1 ||
        check.value[0].account.data.parsed.info.tokenAmount.amount !== balance)
      return false;
    if (head[0]?.signature === s.cursor) return true;
    if (!head.length || !(await sync(connection, mint, s.creator, s, save)))
      return false;
    const first = rank(s).rows.find((r) => r.status === "Eligible");
    if (first?.address !== address || s.accounts[address].balance !== balance ||
        BigInt(first.needed) < BigInt(pending.units))
      return false;
  }
  return false;
}

export async function engine() {
  const { MINT, RPC_URL, MAX_BUY_LAMPORTS = "10000000" } = process.env;
  const useWallet = process.env.USE_DEV_WALLET === undefined
    ? process.env.USE_DEV_WALLET_FOR_MINT === MINT
    : process.env.USE_DEV_WALLET === "true";
  if (!RPC_URL) throw Error("Set RPC_URL to an archival Solana RPC");
  const connection = new Connection(RPC_URL, "finalized"),
    mint = new PublicKey(MINT);
  const sdk = new OnlinePumpSdk(connection);
  // Read-only indexing uses the public curve and does not need wallet secrets.
  const { user: configured, signer } = creatorConfig(
    process.env.PAYOUTS_ENABLED === "true" ? process.env : { CREATOR: process.env.CREATOR },
  );
  const max = BigInt(MAX_BUY_LAMPORTS);
  if (max < 1n || max > 1000000000n) throw Error("Invalid buy limit");
  return async (previous, save) => {
    const { value } = await connection.getParsedAccountInfo(mint);
    const info = value.data.parsed.info;
    const tokenProgram = value.owner;
    const s = previous ?? fresh(info.supply, info.decimals);
    const user = await resolveCreator(sdk, mint, configured, s.creator);
    s.creator = String(user);
    s.supply = info.supply;
    s.credit ??= "0";
    const [state, vault, balance] = await Promise.all([
      sdk.fetchBuyState(mint, user, tokenProgram),
      sdk.getCreatorVaultBalanceBothPrograms(user),
      connection.getBalance(user),
    ]);
    const curve = state.bondingCurve;
    if (
      !curve.creator.equals(user) ||
      curve.isCashbackCoin ||
      (curve.quoteMint &&
        ![String(NATIVE_MINT), String(PublicKey.default)].includes(
          String(curve.quoteMint),
        ))
    )
      throw Error("Use a dedicated SOL creator-fee coin");
    const unswept = BigInt(curve.creatorFee ?? 0);
    const claimable = BigInt(vault) + unswept;
    s.fees = Number(claimable) / 1e9;
    s.walletBalance = balance / 1e9;
    s.payoutsEnabled = Boolean(signer);
    s.buyBudget = s.pending ? null : Number(funding(s, BigInt(balance), useWallet, signer)) / 1e9;
    if (s.status === "Syncing" || !s.cursor) {
      s.status = "Syncing";
      s.updated = Date.now();
      await save(s);
    }
    if (!(await sync(connection, mint, s.creator, s, save))) return true;
    s.status = signer ? "Tracking" : "Read only";
    s.updated = Date.now();
    if (s.pending) {
      const p = s.pending;
      const result = await connection.getParsedTransaction(p.signature, {
        commitment: "finalized",
        maxSupportedTransactionVersion: 1,
      });
      if (!result) {
        s.status = "Awaiting finality";
        if ((await connection.getBlockHeight()) > p.expiry)
          s.status = "Needs review";
        await save(s);
        return;
      }
      if (result.meta.err) {
        s.status = "Failed transaction";
        await save(s);
        return;
      }
      if (p.recipient) {
        if (!s.history.some((h) => h.signature === p.signature)) {
          await save(s);
          return;
        }
        debit(s, BigInt(p.max));
      } else {
        const net =
          BigInt(result.meta.postBalances[0]) -
          BigInt(result.meta.preBalances[0]);
        if (net <= 0n) throw Error("No claim proceeds");
        s.credit = String(
          BigInt(s.credit) + (net < BigInt(p.claim) ? net : BigInt(p.claim)),
        );
      }
      delete s.pending;
    }
    const budget = funding(s, BigInt(balance), useWallet, signer);
    s.buyBudget = Number(budget) / 1e9;
    await save(s);
    if (!signer || Date.now() - (s.lastSend ?? 0) < 60000) return;
    const winner = rank(s).rows.find((r) => r.status === "Eligible");
    if (!winner) return;
    let instructions, pending;
    if (budget < 100000n) {
      if (claimable < 10000000n) return;
      instructions = await sdk.collectCoinCreatorFeeInstructions(user);
      if (unswept > 0n)
        instructions.unshift(await PUMP_SDK.sweepCreatorFeeInstruction({
          payer: user, mint, creator: user, quoteMint: NATIVE_MINT,
        }));
      pending = { claim: String(claimable) };
    } else {
      const plan = await buy(
        connection,
        sdk,
        mint,
        user,
        tokenProgram,
        state,
        s,
        BigInt(winner.needed),
        budget < max ? budget : max,
      );
      if (!plan) return;
      const dst = await verify(
        connection,
        mint,
        tokenProgram,
        winner.address,
        s,
        plan.units,
      );
      if (!dst) {
        s.status = "Checking recipient";
        await save(s);
        return;
      }
      const source = getAssociatedTokenAddressSync(
        mint,
        user,
        false,
        tokenProgram,
      );
      instructions = [
        ...plan.instructions,
        createTransferCheckedInstruction(
          source,
          mint,
          dst,
          user,
          plan.units,
          s.decimals,
          [],
          tokenProgram,
        ),
      ];
      pending = {
        recipient: winner.address,
        units: String(plan.units),
        max: plan.max,
      };
    }
    const latest = await connection.getLatestBlockhash("confirmed");
    const msg = new TransactionMessage({
      payerKey: user,
      recentBlockhash: latest.blockhash,
      instructions,
    }).compileToV0Message();
    const tx = new VersionedTransaction(msg);
    tx.sign([signer]);
    const bytes = tx.serialize();
    if (bytes.length > 1232) throw Error("Oversize transaction");
    const sim = await connection.simulateTransaction(tx, {
      sigVerify: true,
      accounts: { encoding: "base64", addresses: [String(user)] },
      commitment: "confirmed",
    });
    if (sim.value.err) throw Error("Simulation rejected");
    if (BigInt(sim.value.accounts?.[0]?.lamports ?? 0) < reserve)
      throw Error("Insufficient SOL reserve");
    if (pending.recipient && !(await revalidate(connection, mint, s, pending, save))) {
      await save(s);
      return true;
    }
    s.lastSend = Date.now();
    s.pending = {
      ...pending,
      signature: bs58.encode(tx.signatures[0]),
      expiry: latest.lastValidBlockHeight,
    };
    await save(s);
    await connection.sendRawTransaction(bytes, {
      maxRetries: 3,
      preflightCommitment: "confirmed",
    });
  };
}
