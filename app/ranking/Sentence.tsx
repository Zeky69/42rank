import { Fragment } from "react";

// Remplit « Le classement {cursus} à {campus}, piscine {year} » avec des
// éléments. Chaque langue range les mots dans son ordre.
export default function Sentence({
  text,
  parts,
}: {
  text: string;
  parts: Record<string, React.ReactNode>;
}) {
  const pieces = text.split(/(\{\w+\},?)/).filter(Boolean);
  return pieces.map((piece, i) => {
    const slot = piece.match(/^\{(\w+)\}(,?)$/);
    if (!slot) return <Fragment key={i}>{piece}</Fragment>;
    const [, name, comma] = slot;
    // La virgule reste collée au mot qu'elle suit.
    return comma ? (
      <span key={i} className="keep">
        {parts[name]},
      </span>
    ) : (
      <Fragment key={i}>{parts[name]}</Fragment>
    );
  });
}
