"use client";

import { useTexts } from "../LangProvider";
import Sentence from "./Sentence";

type Props = {
  isGlobal?: boolean;
  campusName?: string;
  poolYear?: string;
};

// Même phrase que Filters, avec ce qu'on sait déjà : rien ne saute à l'arrivée
// des listes.
export default function FiltersSkeleton({
  isGlobal,
  campusName,
  poolYear,
}: Props) {
  const t = useTexts();
  const word = (text: string | undefined, width: string) =>
    text ? (
      <span className="word">{text}</span>
    ) : (
      <span className="skel skel-word" style={{ width }} />
    );
  return (
    <h1 className="sentence" aria-busy="true">
      <Sentence
        text={isGlobal ? t.filters.sentenceAll : t.filters.sentence}
        parts={{
          cursus: word(undefined, "4.6em"),
          campus: word(isGlobal ? t.filters.allInline : campusName, "4em"),
          year: word(poolYear, "2.4em"),
        }}
      />
    </h1>
  );
}
