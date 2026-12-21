import http from "node:http";
import { readFile, mkdir, cp } from "node:fs/promises";
import pg from "pg";
import { rank } from "./lib/rules.mjs";
import { profile } from "./lib/profile.mjs";
import { existsSync } from "node:fs";
if (existsSync(".env")) process.loadEnvFile(".env");
const xUrl = profile(process.env.X_ACCOUNT);
const {
  DATABASE_URL,
  MINT,
  PORT = 3000,
  STATIC_DIR = "dist/assets",
} = process.env;
if ((MINT || process.env.DATABASE_REQUIRED === "true") && !DATABASE_URL)
  throw Error("DATABASE_URL required");
if (STATIC_DIR !== "dist/assets") {
  await mkdir(STATIC_DIR, { recursive: true });
  await cp("dist/assets", STATIC_DIR, { recursive: true });
}
const pool = DATABASE_URL
  ? new pg.Pool({
      connectionString: DATABASE_URL,
      connectionTimeoutMillis: 6000,
    })
  : null;
let stopping = false,
  worker,
  active = false;
if (pool) {
  await pool.query(
    "CREATE TABLE IF NOT EXISTS reboost (mint text primary key, data jsonb not null)",
  );
  if (MINT) {
    const { engine } = await import("./lib/chain.mjs");
    const tick = await engine();
    worker = (async () => {
      while (!stopping) {
        let catchingUp = false;
        const c = await pool.connect();
        try {
          active = (
            await c.query("select pg_try_advisory_lock(hashtext($1)) as ok", [
              MINT,
            ])
          ).rows[0].ok;
          if (active) {
            const state = (
              await c.query("select data from reboost where mint=$1", [MINT])
            ).rows[0]?.data;
            catchingUp = await tick(state, (s) =>
              c.query(
                "insert into reboost values ($1,$2) on conflict(mint) do update set data=excluded.data",
                [MINT, s],
              ),
            );
          }
        } catch (e) {
          console.error(
            "Worker paused:",
            e.name,
            e.code ?? "",
            e.message?.replace(/https?:[^ ]+/g, "[rpc]").slice(0, 140),
          );
        } finally {
          c.release(true);
        }
        if (!stopping)
          await new Promise((r) => setTimeout(r, active && !catchingUp ? 5000 : 500));
      }
    })();
    worker.catch(() => process.exit(1));
  }
}
const mime = {
  html: "text/html; charset=utf-8",
  svg: "image/svg+xml",
  css: "text/css",
  js: "text/javascript",
  woff2: "font/woff2",
};
const server = http.createServer(async (req, res) => {
  const json = (v, status = 200) => {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(v));
  };
  try {
    const path = req.url.split("?")[0];
    if (path === "/api/health") {
      if (pool) await pool.query("select 1");
      return json({
        ok: true,
        mode: MINT ? "tracking" : "preview",
        state: active || !MINT ? "active" : "standby",
        database: pool ? "postgres" : "none",
      });
    }
    if (path === "/api/dashboard") {
      if (!MINT) return json({ preview: true, xUrl });
      const s = (
        await pool.query("select data from reboost where mint=$1", [MINT])
      ).rows[0]?.data;
      if (!s)
        return json({
          mint: MINT,
          xUrl,
          status: "Waiting for sync",
          fees: null,
          target: 0,
          rows: [],
          history: [],
          updated: Date.now(),
        });
      return json({
        mint: MINT,
        xUrl,
        status: Date.now() - s.updated > 90000 ? "Sync delayed" : s.status,
        remaining: s.remaining,
        updated: s.updated,
        fees: s.walletBalance == null ? null : s.fees,
        walletBalance: s.walletBalance,
        buyBudget: s.buyBudget,
        payoutsEnabled: s.payoutsEnabled,
        decimals: s.decimals,
        history: s.history.slice(0, 500),
        ...rank(s),
      });
    }
    const file =
      path === "/"
        ? "dist/index.html"
        : path === "/mark.svg"
          ? "dist" + path
          : /^\/assets\/[a-zA-Z0-9_-]+\.(js|css|woff2)$/.test(path)
            ? STATIC_DIR + path.slice(7)
            : null;
    if (!file) return json({}, 404);
    const bytes = await readFile(file);
    res.writeHead(200, {
      "Cache-Control": file === "dist/index.html" ? "no-store" : "no-cache",
      "Content-Type": mime[file.split(".").at(-1)],
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": `default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'`,
    });
    res.end(bytes);
  } catch (e) {
    json({ error: "Unavailable" }, e.code === "ENOENT" ? 404 : 503);
  }
});
server.listen(Number(PORT), "0.0.0.0");
async function stop() {
  stopping = true;
  server.close();
  await worker;
  await pool?.end();
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
