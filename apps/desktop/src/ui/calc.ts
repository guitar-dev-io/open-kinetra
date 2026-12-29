/** Tiny arithmetic evaluator for number fields ("120*2", "(10+5)/3"). No eval, so the CSP stays strict. */
export function calc(src: string): number {
  const s = src.replace(/\s+/g, "");
  let i = 0;
  const num = (): number => {
    if (s[i] === "-") return i++, -num();
    if (s[i] === "(") {
      i++;
      const v = expr();
      if (s[i++] !== ")") throw new Error("paren");
      return v;
    }
    const m = /^\d*\.?\d+(e[-+]?\d+)?/i.exec(s.slice(i));
    if (!m) throw new Error("number");
    i += m[0].length;
    return Number(m[0]);
  };
  const term = (): number => {
    let v = num();
    while (s[i] === "*" || s[i] === "/") v = s[i++] === "*" ? v * num() : v / num();
    return v;
  };
  const expr = (): number => {
    let v = term();
    while (s[i] === "+" || s[i] === "-") v = s[i++] === "+" ? v + term() : v - term();
    return v;
  };
  const v = expr();
  if (i !== s.length) throw new Error("trailing");
  return v;
}
