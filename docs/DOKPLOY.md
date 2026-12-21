# Deploy Reboost

The layout follows [Lev's runbook](https://github.com/haiderlikesrust/lev/blob/main/docs/DOKPLOY.md). One Dokploy Application serves React assets, JSON endpoints and the worker on port 3000. Use a separate PostgreSQL 17 service. [Dokploy's advanced settings](https://docs.dokploy.com/docs/core/applications/advanced) cover Swarm update options.

## Preview

1. Push this project to your own Git repository. Create a Dokploy project and PostgreSQL 17 database named reboost-db. Save its internal URL and configure daily backups. Test a restore before funding.
2. Create an Application named reboost from the repository on main. Choose Dockerfile build, path `Dockerfile`, context `.`. Leave secrets out of build arguments.
3. Paste [runtime settings](../deploy/dokploy.env.example) into Environment. Set DATABASE_URL to the internal Postgres URL. Leave MINT empty and PAYOUTS_ENABLED false.
4. Route the domain to port 3000, path /, with HTTPS enabled. Add a named volume reboost-static at /app/static, writable by the node user. New builds add hashed assets alongside earlier ones. Prune old files manually when no longer needed.
5. Under Advanced → Cluster Settings use one replica. Paste [update configuration](../deploy/update.json) and [rollback configuration](../deploy/rollback.json) into the matching Swarm fields. Retain the image health check and allow a 60 second stop grace period. The app copies assets at startup. Each worker cycle obtains a database lock, so overlapping containers can serve reads.
6. Deploy. Verify /api/health reports ok, postgres and preview. Test /api/dashboard, the sample wallet and a rolling update. Health reflects web and database readiness. Monitor dashboard timestamps and worker logs separately.

## Launch and read-only operation

Use a dedicated creator wallet with no other coins or fee-sharing arrangements. Launch Reboost with ticker BOOST through [Pump.fun](https://pump.fun/) using a standard SOL pair with creator fees. Disable cashback and special modes. Record the mint and token creation signature. Review the [Pump program documentation](https://github.com/pump-fun/pump-public-docs) for supported instructions.

Set MINT and RPC_URL (archival Solana mainnet RPC with parsed legacy, v0 and v1 transactions). Keep PAYOUTS_ENABLED false and redeploy. Leave CREATOR and LAUNCH_SIGNATURE blank. The worker reads the creator from the bonding curve, checks any supplied keypair and discovers the finalized Pump create or createV2 instruction for this mint. It saves the signature as data.launchSignature in PostgreSQL. Optional CREATOR and LAUNCH_SIGNATURE values act as checks. An unverified launch or mismatched creator stops processing. Existing indexed mints resume from their stored checkpoints.

Verify the Pump link, top ten balances, prices, blacklist behavior, fee vaults and historical coverage against independent transaction data.

## Optional execution

Review [the accounting and limitations](../README.md) first. Test with a controlled mint and simulated transactions before authorizing any production run. The worker has not been validated against a live coin.

* Keep a separate SOL reserve for transaction fees and account rent. Use a dedicated low-balance signer. The current implementation needs access to the dedicated creator key. Limit server and deployment access accordingly.
* Only at runtime provide CREATOR_SECRET as a base58-encoded 64-byte secret for CREATOR. Never put keys in this repository, the browser, a chat, a build argument or logs. PAYOUTS_ENABLED=true enables automated spending. MAX_BUY_LAMPORTS defaults to 10000000 (0.01 SOL per buy), with 1% quote tolerance included in the ceiling. This is a per-transaction limit. Repeated purchases can use all claimed fees.
* The worker waits for an eligible wallet and at least 0.01 SOL in vault funds to start claiming when credit is low. Submissions are spaced at least a minute apart. Watch finalized claim balances and Solscan receipts. Check /api/dashboard for delayed sync or review states.
* To pause, set PAYOUTS_ENABLED=false and redeploy. Check for pending transactions by inspecting the reboost table's data.pending.signature. Reconcile it with finalized chain history and the original wallet before any manual repair. Never reset the database to retry a transfer. Restore backups and reconcile new signatures before resuming.
