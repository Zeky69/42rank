"use client";

import { useTexts } from "../../LangProvider";

export default function CompareSkeleton({
  theirLogin,
}: {
  theirLogin: string;
}) {
  const t = useTexts();
  return (
    <div aria-busy="true">
      <section className="faces">
        <div className="tile face me">
          <span className="face-img skel" />
        </div>
        <h1 className="tile gap">
          <span className="big">…</span>
          <span>{t.duel.versus(theirLogin)}</span>
        </h1>
        <div className="tile count" />
        <div className="tile face them">
          <span className="face-img skel" />
        </div>
      </section>
      <section className="plan">
        <h2>{t.duel.comparing}</h2>
        <ol className="plan-list">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="tile">
              <span className="skel" style={{ width: `${62 - i * 6}%`, height: 16 }} />
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
