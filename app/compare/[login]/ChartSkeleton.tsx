"use client";

import { useTexts } from "../../LangProvider";

export default function ChartSkeleton() {
  const t = useTexts();
  return (
    <section className="tile progression" aria-busy="true">
      <h2>{t.chart.title}</h2>
      <div className="skel" style={{ width: "100%", height: 320 }} />
    </section>
  );
}
