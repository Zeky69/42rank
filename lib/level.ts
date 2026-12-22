// Découpe un niveau en partie entière et centièmes ("7.05" -> ["7", "05"]).
export function splitLevel(level: number): [string, string] {
  const [int, pct] = level.toFixed(2).split(".");
  return [int, pct];
}
