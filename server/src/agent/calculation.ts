// An explicit arithmetic question, never arbitrary program text or a string extracted from a document.
// Fractions keep decimal inputs exact. Unbounded input, currency conventions and ambiguous dates are excluded.
type Fraction = { n: bigint; d: bigint };
function reduced(n: bigint, d: bigint): Fraction | undefined {
  if (d === 0n) return;
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  let x = n < 0n ? -n : n,
    y = d;
  while (y) [x, y] = [y, x % y];
  return { n: n / x, d: d / x };
}
export function checkedCalculation(input: string): string | undefined {
  if (input.length > 180) return;
  const prefix = /^(?:calcule(?:r)?|combien (?:font|fait)|calculate|compute|what is)\s*:?\s+/i;
  const text = input.trim();
  if (!prefix.test(text)) return;
  const expr = text.replace(prefix, "").replace(/[?=]$/, "").trim().replace(/×/g, "*").replace(/÷/g, "/").replace(/,/g, ".");
  if (!/^[\d \t()+*/.\-]+$/.test(expr) || !/\d/.test(expr)) return;
  const tokens = expr.match(/\d+(?:\.\d+)?|[()+*/-]/g);
  if (!tokens || tokens.length > 64 || tokens.join("") !== expr.replace(/\s/g, "")) return;
  let i = 0,
    ops = 0;
  function atom(): Fraction | undefined {
    const sign = tokens![i] === "-" ? (i++, -1n) : 1n;
    const token = tokens![i++];
    if (token === "(") {
      const inner = parse(1);
      if (inner && tokens![i++] === ")") return { n: inner.n * sign, d: inner.d };
      return;
    }
    if (!token || !/^\d/.test(token) || token.length > 18) return;
    return reduced(sign * BigInt(token.replace(".", "")), 10n ** BigInt(token.split(".")[1]?.length ?? 0));
  }
  function parse(min: number): Fraction | undefined {
    let a = atom();
    while (a && i < tokens!.length) {
      const op = tokens![i];
      const p = op === "*" || op === "/" ? 2 : op === "+" || op === "-" ? 1 : 0;
      if (p < min) break;
      i++;
      ops++;
      const b = parse(p + 1);
      if (!b) return;
      if (op === "*") a = reduced(a.n * b.n, a.d * b.d);
      else if (op === "/") a = reduced(a.n * b.d, a.d * b.n);
      else a = reduced(a.n * b.d + (op === "+" ? 1n : -1n) * b.n * a.d, a.d * b.d);
    }
    return a;
  }
  const value = parse(1);
  if (!value || !ops || i !== tokens.length) return;
  const { n, d } = value;
  if (d === 1n) return String(n);
  const magnitude = n < 0n ? -n : n;
  let digits = "",
    rem = magnitude % d;
  while (rem && digits.length < 16) {
    rem *= 10n;
    digits += String(rem / d);
    rem %= d;
  }
  return rem ? n + "/" + d : (n < 0n ? "-" : "") + String(magnitude / d) + "." + digits;
}
