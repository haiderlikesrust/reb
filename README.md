# Reboost ($BOOST)

A Solana dashboard and optional buyback worker for one SOL-paired Pump.fun mint. This repository does not launch a coin, hold a production key or submit transactions by default.

## Run locally

Wallet avatars are generated locally from each public wallet address. They are decorative and require no profile API.

Set `X_ACCOUNT=@YourHandle` in `.env` or Dokploy runtime variables. A full X profile URL also works. Restart the server after editing. Leave this blank to hide the icon. The $BOOST strip switches from pre-launch to the configured mint, copy button and explorer links when tracking is configured.

Use Node 22.13+ and npm. Run `npm ci`, `npm test`, then `npm run dev`. Open http://localhost:3000. Preview data is synthetic. Rebuild after changing frontend files. For production see [Dokploy setup](docs/DOKPLOY.md).

## Reward policy

* Track finalized direct Pump and canonical PumpSwap buys. Exclude the creator and off-curve program authorities. Sum SOL paid, including recorded trade fees. Divide by bought units plus confirmed boosts. Display prices in SOL per million tokens. Unpriced incoming transfers add to holdings only.
* Rank the ten largest tracked wallets with a known cost basis by balance. Give each of the ten prices equal weight. Until ten qualify the worker waits. Blacklisting prevents rewards but does not remove a holder from the benchmark. Sales reduce tracked basis proportionally.
* The highest percentage above this benchmark goes first, including top-ten members if eligible. Target additional units equal floor(cost / target price) minus tracked units. Limit that to floor(current supply × 0.035) minus **all** wallet holdings. Ignore negative results. Any detected outgoing transfer, sale, burn or change of token account owner permanently disqualifies the sending wallet for this mint.
* Available funding constrains purchases. A partial boost lowers the effective entry. The next cycle recomputes rankings. No price, delivery time or full adjustment is guaranteed.

## Limits before enabling real funds

This is an unaudited off-chain worker. The cap is checked before submission. It cannot prevent simultaneous purchases, transfers, supply changes, multiple-wallet behavior or later buys. A strict atomic total-holdings invariant would need additional on-chain controls. Blacklisting records detected activity, without freezing tokens.

The index follows finalized signatures referencing the mint, starting with the automatically verified Pump.fun creation transaction. It recognizes matching net buys with standard Anchor CPI events. Unsupported venues, routed swaps, missing metadata and legacy unchecked transfers can produce incomplete rankings. A recipient must have just one token account, the standard ATA, whose history is checked again before sending. Other accounts and closed accounts can leave gaps. A mismatch can stall the queue. The worker prioritizes review over skipping a blocked recipient. It can fall behind high-volume launches. Benchmark archive RPC rate limits before deploying. Production use needs reconciliation against an independent index and testing with actual launch data.

By default only net confirmed claim proceeds fund buys. USE_DEV_WALLET=true additionally allocates the spendable balance once per mint when payouts are enabled, excluding prior fee credit and a 0.02 SOL reserve. The read-only dashboard previews that allocation. Later deposits do not increase it. Confirmed purchases debit fee credit first, then wallet allocation at the maximum quote. Keep the database intact across deployments. Residual SOL, account rent and network fees need operator reconciliation. Claims and purchases are separate transactions. Buy and delivery are instructions in the same transaction. The application stores pending signatures before broadcast, blocks automatic replacement of failed or ambiguous submissions, and uses a Postgres advisory lock to coordinate updates. PostgreSQL stores one snapshot per mint, including distribution history. Back it up before updates.
The Docker image sets USE_DEV_WALLET_FOR_MINT for the Reboost mint only. Set USE_DEV_WALLET=false to disable that allocation. PAYOUTS_ENABLED defaults to false independently.
