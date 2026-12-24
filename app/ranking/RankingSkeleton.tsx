"use client";

import { useTexts } from "../LangProvider";

export default function RankingSkeleton() {
  const t = useTexts();
  return (
    <ol className="cards" aria-busy="true" aria-label={t.ranking.loading}>
      {Array.from({ length: 15 }, (_, i) => (
        <li key={i} className={`card${i < 3 ? ` top top-${i + 1}` : ""}`}>
          <span className="card-rank">{i + 1}</span>
          <span className="card-photo skel" />
          <div className="card-who">
            <span className="skel" style={{ width: "60%", height: 18 }} />
          </div>
          <div className="xp">
            <div className="xp-bar" style={{ "--p": 0 } as React.CSSProperties} />
          </div>
        </li>
      ))}
    </ol>
  );
}
