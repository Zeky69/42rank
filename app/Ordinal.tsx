import type { Dict } from "@/lib/i18n";

// Un rang et sa marque : 1er, 2nd, 3º. Le point allemand ou turc n'est pas en exposant.
export default function Ordinal({ n, t }: { n: number; t: Dict }) {
  const mark = t.ordinal(n);
  return (
    <>
      {n.toLocaleString(t.locale)}
      {mark === "." ? "." : <sup>{mark}</sup>}
    </>
  );
}
