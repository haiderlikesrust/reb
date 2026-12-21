import React from "react";

// Deterministic capsule badges generated from public wallet addresses.
const colors = [
  ["#223654", "#679cff"],
  ["#4b292d", "#ff756c"],
  ["#534025", "#ffc24a"],
  ["#303947", "#92acc6"],
  ["#283d29", "#aff460"],
  ["#203949", "#56c9fb"],
  ["#392b58", "#ae87ff"],
  ["#193f31", "#60e797"],
  ["#502c22", "#ff8845"],
  ["#183d43", "#45dccc"],
  ["#31305d", "#8796ff"],
  ["#522d46", "#ff85be"],
];
const stamps = [
  "M0 -4L1 -1L4 0L1 1L0 4L-1 1L-4 0L-1 -1Z",
  "M0 3.7L-3.5 0C-6 -3.4 -2 -5 0 -2.4C2 -5 6 -3.4 3.5 0Z",
  "M1 -4.7L-3 0H-.6L-1.5 4.7L3.4 -1H1Z",
  "M0 -4L3.5 0L0 4L-3.5 0Z",
  "M0 -4L1.3 -1.4L4.3 -1L2 1L2.5 4L0 2.5L-2.5 4L-2 1L-4.3 -1L-1.3 -1.4Z",
  "M-4 0L0 -4L4 0H1.4V4H-1.4V0Z",
  "M-1.4 -4H1.4V-1.4H4V1.4H1.4V4H-1.4V1.4H-4V-1.4H-1.4Z",
];
export function WalletArt({ address }) {
  let h = 2166136261;
  for (const c of address) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const [bg, color] = colors[h % colors.length];
  const angle = [-56, -32, 40, -47, -42, 54][(h >>> 19) % 6];
  const stamp = (h >>> 8) % 8;
  return (
    <svg className="avatar" viewBox="-20 -20 40 40" aria-hidden="true">
      <rect x="-20" y="-20" width="40" height="40" fill={bg} />
      <g transform={`rotate(${angle})`}>
        <rect
          x="-16"
          y="-7"
          width="32"
          height="17"
          rx="8.5"
          fill="#090e17"
          opacity=".45"
        />
        <rect x="-16" y="-8.5" width="32" height="17" rx="8.5" fill="#fafcff" />
        <path d="M0 -8.5H-7.5A8.5 8.5 0 0 0 -7.5 8.5H0Z" fill={color} />
        <path
          d="M-15 3Q-13 8.5 -7.5 8.5H7.5Q13 8.5 15 3Q12 5 7 5H-7Q-12 5 -15 3"
          fill="#123143"
          opacity=".16"
        />
        <path
          d="M-12 -3Q-11 -5.5 -7 -5.5H-4"
          fill="none"
          stroke="white"
          strokeWidth="1.6"
          opacity=".85"
          strokeLinecap="round"
        />
        {stamp < 7 && (
          <path
            d={stamps[stamp]}
            fill={color}
            transform={`translate(7 0) rotate(${-angle})`}
          />
        )}
        {(h & 128) !== 0 && (
          <path d="M-3 -8.5V8.5" stroke="#fff" strokeWidth="1" opacity=".6" />
        )}
      </g>
    </svg>
  );
}
export function EntryCurve({ leader, target }) {
  const format = (n) =>
    Number(n.toPrecision(4)).toLocaleString("en-US", {
      maximumFractionDigits: 9,
    });
  return (
    <div className="art">
      <svg
        viewBox="0 0 600 340"
        role="img"
        aria-label="Illustration of entry moving toward the top ten average"
      >
        <defs>
          <linearGradient id="strand">
            <stop stopColor="#68f8af" stopOpacity="0" />
            <stop offset=".29" stopColor="#a6ffca" />
            <stop offset=".7" stopColor="#50ef99" />
            <stop offset="1" stopColor="#38fcbc" stopOpacity=".08" />
          </linearGradient>
          <radialGradient id="aura">
            <stop stopColor="#58ff99" stopOpacity=".24" />
            <stop offset="1" stopColor="#32cd81" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx="335" cy="193" rx="277" ry="147" fill="url(#aura)" />
        <path
          d="M40 244H620"
          stroke="#82efa9"
          strokeOpacity=".5"
          strokeDasharray="4 6"
        />
        {Array.from({ length: 36 }, (_, i) => {
          const t = i / 35;
          return (
            <path
              key={i}
              d={`M0 ${174 + t * 150} C70 ${149 + t * 190},84 ${110 + t * 119},157 ${110 + t * 95} C265 ${110 + t * 52},289 ${244 - 211 * t},452 ${244 - 28 * t} Q525 ${244 + 50 * t},640 ${244 - 135 * t}`}
              stroke="url(#strand)"
              strokeWidth={i === 0 ? 3 : 1.15}
              opacity={1 - t * 0.8}
              fill="none"
            />
          );
        })}
        {[
          [157, 110, "Top blaster", leader?.entry],
          [452, 244, "Top 10 average", target],
        ].map(([x, y, label, value], i) => (
          <g key={label} transform={`translate(${x} ${y})`}>
            <circle r="17" fill="#6df798" opacity=".13" />
            <circle r="8" stroke="#89ffbc" strokeWidth="3" fill="#173126" />
            <circle r="3" fill="#eaffea" />
            <g transform={`translate(${i ? -68 : -42} ${i ? 38 : -56})`}>
              <text fontSize="15" fill="#b9cebf" fontWeight="550">
                {label}
              </text>
              <text
                y="26"
                fontSize="22"
                fill={i ? "#89f9ad" : "white"}
                fontWeight="700"
              >
                {value ? format(value) + " SOL" : "Pending"}
              </text>
            </g>
          </g>
        ))}
      </svg>
    </div>
  );
}
