import { rank, fresh, account, move } from "../lib/rules.mjs";
export function demo() {
  const s = fresh(10n ** 15n);
  s.fees = 18.42;
  const prices = [
    0.421, 0.409, 0.388, 0.371, 0.356, 0.333, 0.32, 0.311, 0.297, 0.287, 0.279,
    0.265, 0.261, 0.259, 0.252, 0.248, 0.241, 0.237, 0.222, 0.216, 0.208, 0.192,
    0.186, 0.177, 0.171, 0.168, 0.163, 0.155, 0.151, 0.14,
  ];
  prices.forEach((price, i) => {
    let seed = i + 72;
    const pick = () => {
      seed = (seed * 16807) % 2147483647;
      return "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"[
        seed % 58
      ];
    };
    const address = Array.from({ length: 44 }, pick).join("");
    const a = account(s, address);
    const amount =
      i < 20 ? 13580000 - i * 561353 : 32100000 - (i - 20) * 1540000;
    const bonus = i < 14 ? Math.floor((14 - i) * 18420 + 20000) : 0;
    move(
      a,
      BigInt(amount - bonus) * 1000000n,
      BigInt(Math.round(amount * price * 1000)),
    );
    if (bonus) {
      move(a, BigInt(bonus) * 1000000n, 0n, true);
      s.history.push({
        address,
        amount: bonus,
        at: Date.now() - (i + 1) * 345000,
      });
    }
  });
  return { ...s, ...rank(s), preview: true };
}
