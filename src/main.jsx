import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  X,
  Target,
  Coins,
  Users,
  Gift,
  Info,
  Wallet,
  ExternalLink,
  ChartNoAxesColumn,
  LayoutGrid,
  History,
  BookOpen,
  Menu,
} from "lucide-react";
import "@fontsource-variable/manrope/index.css";
import "@fontsource-variable/inter/index.css";
import "./style.css";
import { demo } from "./demo";
import { WalletArt, EntryCurve } from "./graphics.jsx";

const fmt = (x, d = 2) =>
  Number(x).toLocaleString("en-US", { maximumFractionDigits: d });
const short = (a) => a.slice(0, 4) + "…" + a.slice(-4);
const compact = (x) =>
  x >= 1e6 ? fmt(x / 1e6) + "M" : x >= 1000 ? fmt(x / 1000) + "K" : fmt(x, 6);
function Address({ value }) {
  const [copied, set] = useState(false);
  return (
    <button
      className="address"
      title={value}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set(true);
          setTimeout(() => set(false), 1400);
        } catch {
          prompt("Wallet address", value);
        }
      }}
    >
      <WalletArt address={value} />
      {short(value)}
      {copied ? <Check /> : <Copy />}
    </button>
  );
}
const steps = [
  [
    "Find the target",
    "We take the 10 largest tracked holders with a known buy price and average their individual entries equally. Prices are in SOL per million tokens.",
  ],
  [
    "Rank the blasters",
    "Your effective entry is SOL spent divided by tokens bought plus Reboost rewards. The largest percentage above the target goes first.",
  ],
  [
    "Buy back and boost",
    "Creator fees and allocated dev wallet SOL fund market buys of $BOOST. We send the purchased tokens to eligible wallets until their entry reaches the target or total holdings reach 3.5% of supply. Rewards depend on available funds and execution price.",
  ],
  [
    "Keep holding",
    "Any detected sale or outgoing token transfer permanently disqualifies that wallet. Incoming transfers count toward the cap but do not lower your tracked entry.",
  ],
];
function App() {
  const [data, set] = useState(null),
    [error, fail] = useState(false),
    [tab, select] = useState(0),
    [modal, show] = useState(""),
    [q, search] = useState(""),
    [page, go] = useState(0);
  useEffect(() => {
    const refresh = () =>
      fetch("/api/dashboard")
        .then((r) => {
          if (!r.ok) throw Error();
          return r.json();
        })
        .then((d) => {
          set(d.preview ? { ...demo(), xUrl: d.xUrl } : d);
          fail(false);
        })
        .catch(() => fail(true));
    refresh();
    const t = setInterval(refresh, 20000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const close = (e) => {
      if (e.key === "Escape") show("");
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  if (!data)
    return (
      <div className="loading">
        {error ? "Dashboard unavailable. Reconnecting…" : "Loading Reboost…"}
      </div>
    );
  const { rows, history, target, fees, mint, preview, decimals } = data;
  const eligible = rows.filter((r) => r.status === "Eligible"),
    top = rows.filter((r) => r.top).sort((a, b) => b.balance - a.balance);
  const items = [eligible, top, history][tab],
    pages = Math.max(1, Math.ceil(items.length / 8)),
    p = Math.min(pages - 1, page);
  const visible = items.slice(p * 8, p * 8 + 8);
  const found = rows.find((r) => r.address === q.trim());
  const change = (i) => {
    select(i);
    go(0);
  };
  const stats = [
    [
      Coins,
      "Creator fees",
      fees == null ? "?" : fmt(fees, 4),
      "SOL",
      "Unclaimed SOL on the curve and in creator vaults",
    ],
    [
      Target,
      "Top 10 avg. entry",
      fmt(target, 6),
      "SOL",
      "Average entry per 1M tokens",
    ],
    [
      Gift,
      "Tokens distributed",
      compact(rows.reduce((s, r) => s + r.reward, 0)),
      "$BOOST",
      "All confirmed Reboost deliveries",
    ],
    [
      Users,
      "Eligible blasters",
      fmt(eligible.length),
      "",
      "Wallets above target and below the cap",
    ],
  ];
  return (
    <>
      <header>
        <div className="wrap bar">
          <a className="brand" href="/">
            <img src="/mark.svg" />
            Reboost
          </a>
          <nav className={modal === "menu" ? "open" : ""}>
            <button
              className={tab !== 2 ? "active" : ""}
              onClick={() => {
                show("");
                change(0);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              <LayoutGrid />
              Dashboard
            </button>
            <button
              className={tab === 2 ? "active" : ""}
              onClick={() => {
                show("");
                change(2);
                document
                  .querySelector("section")
                  .scrollIntoView({ behavior: "smooth" });
              }}
            >
              <History />
              Distributions
            </button>
            <button onClick={() => show("rules")}>
              <BookOpen />
              How it works
            </button>
          </nav>
          <div className="tools">
            <span className="network">
              <i />
              {preview ? "Preview" : error ? "Offline" : data.status}
            </span>
            {data.xUrl && (
              <a
                className="social"
                href={data.xUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Reboost on X"
                title="Reboost on X"
              >
                <svg
                  viewBox="0 0 24 24"
                  width="17"
                  height="17"
                  fill="currentColor"
                >
                  <path
                    fillRule="evenodd"
                    d="M2 2h6.7l5 6.8L19.6 2H22l-7.2 8.3L22.6 22H16L10.4 14 3.5 22H1l8.3-9.5L2 2Zm3.4 1.8L17 20.2h2.3L7.7 3.8Z"
                  />
                </svg>
              </a>
            )}
            <button
              className="dark"
              onClick={() => {
                search("");
                show("wallet");
              }}
            >
              <Wallet size={17} />
              Check wallet
            </button>
            <button
              className="menu"
              aria-label="Toggle navigation"
              aria-expanded={modal === "menu"}
              onClick={() => show(modal === "menu" ? "" : "menu")}
            >
              {modal === "menu" ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="hero">
          <EntryCurve leader={eligible[0]} target={target} />
          <div className="copy">
            <div className="badge">
              <img src="/mark.svg" /> $BOOST <span />{" "}
              {preview ? "Preview mode" : "Solana"}
            </div>
            <h1>
              High entry?
              <br />
              <em>Get a boost.</em>
            </h1>
            <p>
              Creator fees buy back $BOOST for top blasters, bringing their
              entry closer to the top 10 holder average.
            </p>
            <div className="actions">
              <a
                className="orange"
                target="_blank"
                rel="noreferrer"
                href={
                  mint ? "https://pump.fun/coin/" + mint : "https://pump.fun/"
                }
              >
                {mint ? "Buy on Pump.fun" : "Visit Pump.fun"}
                <ArrowUpRight size={18} />
              </a>
              <button onClick={() => show("rules")}>
                How it works <ArrowRight size={16} />
              </button>
            </div>
          </div>
        </div>
        <TokenBar mint={mint} />
        <div className="stats">
          {stats.map(([Icon, label, n, u, tip], i) => (
            <div className="stat" key={label} title={tip}>
              <span className={"icon c" + i}>
                <Icon size={19} />
              </span>
              <span>{label}</span>
              <strong>
                {n} <small>{u}</small>
              </strong>
            </div>
          ))}
        </div>
        {!preview && data.walletBalance != null && (
          <div className="funding">
            <span>Dev wallet <b>{fmt(data.walletBalance, 4)} SOL</b></span>
            <span>Buyback budget <b>{data.buyBudget == null ? "Pending" : fmt(data.buyBudget, 4) + " SOL"}</b></span>
            <span>{!data.payoutsEnabled ? "Payouts paused" :
              data.status === "Syncing" && data.remaining > 0
                ? `Syncing · ${fmt(data.remaining)} transactions left`
                : data.status}</span>
          </div>
        )}
        <section>
          <div className="head">
            <h2>
              <ChartNoAxesColumn size={23} strokeWidth={3} />{" "}
              {["Top blasters", "Top 10 holders", "Distributions"][tab]}
            </h2>
            <div className="tabs">
              {["Blasters", "Top 10", "History"].map((t, i) => (
                <button
                  className={tab === i ? "chosen" : ""}
                  key={t}
                  onClick={() => change(i)}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {(tab === 2
                    ? ["Wallet", "Tokens sent", "Time", "Transaction"]
                    : [
                        "Rank",
                        "Wallet",
                        "Avg. entry",
                        "Above target",
                        "Supply held",
                        tab ? "Status" : "Boost needed",
                      ]
                  ).map((x) => (
                    <th key={x}>
                      {x}
                      {["Avg. entry", "Boost needed"].includes(x) && (
                        <button
                          aria-label={"Explain " + x}
                          onClick={() => show("rules")}
                        >
                          <Info size={13} />
                        </button>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((r, i) => {
                  const rank = p * 8 + i + 1,
                    delta = target ? (r.entry / target - 1) * 100 : 0;
                  return (
                    <tr key={r.address + rank}>
                      {tab === 2 ? (
                        <>
                          <td>
                            <Address value={r.address} />
                          </td>
                          <td>+{fmt(r.amount, 6)} $BOOST</td>
                          <td>{new Date(r.at).toLocaleString()}</td>
                          <td>
                            {preview ? (
                              "Sample"
                            ) : (
                              <a
                                href={"https://solscan.io/tx/" + r.signature}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Solscan <ExternalLink size={14} />
                              </a>
                            )}
                          </td>
                        </>
                      ) : (
                        <>
                          <td>
                            <b className={"rank r" + rank}>{rank}</b>
                          </td>
                          <td>
                            <Address value={r.address} />
                          </td>
                          <td>
                            {fmt(r.entry, 6)} <small>SOL</small>
                          </td>
                          <td>
                            <span className={delta > 0 ? "diff" : "neutral"}>
                              {delta > 0 ? "+" : ""}
                              {fmt(delta, 1)}%
                            </span>
                          </td>
                          <td>
                            {fmt(r.share)}%{" "}
                            <meter min="0" max="3.5" value={r.share} />
                          </td>
                          <td>
                            {tab ? (
                              r.status
                            ) : (
                              <>
                                <b>
                                  {compact(Number(r.needed) / 10 ** decimals)}
                                </b>{" "}
                                <small>$BOOST</small>
                              </>
                            )}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!items.length && (
            <p className="empty">
              No{" "}
              {["eligible blasters", "tracked holders", "distributions"][tab]}{" "}
              yet.
            </p>
          )}
          <div className="foot">
            {preview
              ? "Sample data"
              : error
                ? "Updates paused"
                : "Last snapshot " +
                  new Date(data.updated).toLocaleTimeString()}{" "}
            · {items.length} records
            <div>
              <button
                aria-label="Previous page"
                disabled={!p}
                onClick={() => go(p - 1)}
              >
                <ChevronLeft />
              </button>
              {p + 1} / {pages}
              <button
                aria-label="Next page"
                disabled={p + 1 >= pages}
                onClick={() => go(p + 1)}
              >
                <ChevronRight />
              </button>
            </div>
          </div>
        </section>
        <footer>
          Reboost on Solana{" "}
          <span>
            Entry shown in SOL per 1M $BOOST · Rewards are not guaranteed.
          </span>
        </footer>
      </main>
      {modal && modal !== "menu" && (
        <div className="overlay" onClick={() => show("")}>
          <article
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              aria-label="Close"
              className="close"
              onClick={() => show("")}
            >
              <X />
            </button>
            {modal === "rules" ? (
              <>
                <h2>How Reboost works</h2>
                {steps.map(([title, desc], i) => (
                  <div key={title}>
                    <h3>
                      {i + 1}. {title}
                    </h3>
                    <p>{desc}</p>
                  </div>
                ))}
              </>
            ) : (
              <>
                <h2>Check wallet</h2>
                <p>
                  Paste a public Solana address to check eligibility.
                  {preview ? " Preview uses sample wallets only." : ""}
                </p>
                <input
                  autoFocus
                  value={q}
                  placeholder="Solana wallet address"
                  onChange={(e) => search(e.target.value)}
                />
                {preview && !q && (
                  <button
                    className="sample"
                    onClick={() => search(eligible[0].address)}
                  >
                    Try a sample wallet <ArrowRight size={15} />
                  </button>
                )}
                {q &&
                  (!found ? (
                    <p>Wallet not found in this snapshot.</p>
                  ) : (
                    <>
                      <h3>{found.status}</h3>
                      <p>
                        Entry of {fmt(found.entry, 6)} SOL per million ·{" "}
                        {fmt(found.share, 4)}% of supply held
                      </p>
                      <p>
                        {fmt(found.reward, 6)} tokens received ·{" "}
                        {fmt(Number(found.needed) / 10 ** decimals, 6)} more
                        eligible
                      </p>
                    </>
                  ))}
              </>
            )}
          </article>
        </div>
      )}
    </>
  );
}
createRoot(document.querySelector("#root")).render(<App />);

function TokenBar({ mint }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="tokenbar">
      <div className="token-name">
        <img src="/mark.svg" alt="" />
        <b>$BOOST</b>
        <span>Platform token</span>
      </div>
      {mint ? (
        <>
          <button
            className="mint"
            title={mint}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(mint);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              } catch {
                prompt("Mint address", mint);
              }
            }}
          >
              {copied ? "Copied!" : mint}
            {copied ? <Check size={15} /> : <Copy size={15} />}
          </button>
          <a
            href={"https://solscan.io/token/" + mint}
            target="_blank"
            rel="noreferrer"
          >
            Solscan <ArrowUpRight size={15} />
          </a>
          <a
            href={"https://pump.fun/coin/" + mint}
            target="_blank"
            rel="noreferrer"
          >
            Pump.fun <ArrowUpRight size={15} />
          </a>
        </>
      ) : (
        <>
          <span className="prelaunch">Pre-launch</span>
          <span className="mint-note">
            The official Solana mint address will appear here at launch.
          </span>
        </>
      )}
    </div>
  );
}
