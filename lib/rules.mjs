// Token units are raw integers. Entry prices use lamports per raw unit.
export function rank(state) {
  const cap = (BigInt(state.supply) * 35n) / 1000n;
  const holders = Object.entries(state.accounts)
    .map(([address, a]) => {
      const balance = BigInt(a.balance),
        cost = BigInt(a.cost),
        units = BigInt(a.units);
      const price = units > 0n ? (cost * 1000000000000000000n) / units : 0n;
      return {
        address,
        balance,
        cost,
        units,
        price,
        banned: a.banned,
        reward: BigInt(a.reward),
      };
    })
    .sort(
      (a, b) =>
        Number(b.balance - a.balance) || a.address.localeCompare(b.address),
    );
  const top = holders
    .filter((a) => a.balance > 0n && a.price > 0n)
    .slice(0, 10);
  const avg =
    top.length === 10 ? top.reduce((s, a) => s + a.price, 0n) / 10n : 0n;
  const rows = holders
    .map((a) => {
      const room = cap - a.balance;
      const gap = avg ? (a.cost * 1000000000000000000n) / avg - a.units : 0n;
      const status = a.banned
        ? "Blacklisted"
        : room <= 0n
          ? "At cap"
          : !a.cost
            ? "No buy"
            : !avg
              ? "Waiting"
              : gap <= 0n
                ? "On target"
                : "Eligible";
      return {
        address: a.address,
        entry: (Number(a.price) / 1e18) * 10 ** (state.decimals - 3),
        balance: Number(a.balance) / 10 ** state.decimals,
        share: (Number(a.balance) / Number(state.supply)) * 100,
        reward: Number(a.reward) / 10 ** state.decimals,
        status,
        top: top.includes(a),
        needed: status === "Eligible" ? String(gap < room ? gap : room) : "0",
      };
    })
    .sort((a, b) => b.entry - a.entry);
  return { target: (Number(avg) / 1e18) * 10 ** (state.decimals - 3), rows };
}
export function fresh(supply, decimals = 6) {
  return {
    supply: String(supply),
    decimals,
    accounts: {},
    history: [],
    fees: 0,
    cursor: null,
  };
}
export function account(state, address) {
  return (state.accounts[address] ??= {
    balance: "0",
    cost: "0",
    units: "0",
    reward: "0",
    banned: false,
  });
}
export function move(a, delta, spent = 0n, reward = false) {
  const prev = BigInt(a.balance);
  if (delta < 0n) {
    a.banned = true;
    if (prev + delta < 0n) throw Error("Incomplete balance history");
    a.cost = String((BigInt(a.cost) * (prev + delta)) / prev);
    a.units = String((BigInt(a.units) * (prev + delta)) / prev);
  } else if (spent || reward) {
    a.cost = String(BigInt(a.cost) + spent);
    a.units = String(BigInt(a.units) + delta);
    if (reward) a.reward = String(BigInt(a.reward) + delta);
  }
  a.balance = String(prev + delta);
}
