"use client";

import { useEffect, useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import type { LevelPoint } from "@/lib/ft-api";

type Props = {
  myLogin: string;
  theirLogin: string;
  myUserId: number;
  theirUserId: number;
  initialMyPoints: LevelPoint[] | null;
  initialTheirPoints: LevelPoint[] | null;
};

type Progress = { done: number; total: number };

function fmtDate(iso: string): string {
  const d = new Date(iso);
  const months = [
    "jan","fév","mar","avr","mai","jun",
    "jul","aoû","sep","oct","nov","déc",
  ];
  return `${months[d.getMonth()]} ${d.getFullYear()}`;
}

async function streamExperiences(
  userId: number,
  onProgress: (done: number, total: number) => void,
): Promise<LevelPoint[]> {
  const res = await fetch(`/api/experiences/${userId}`);
  if (!res.ok || !res.body) throw new Error(`fetch /api/experiences/${userId} failed`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let points: LevelPoint[] = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line);
      if (event.type === "total") onProgress(0, event.pages);
      else if (event.type === "progress") onProgress(event.done, event.total);
      else if (event.type === "data") points = event.points;
      else if (event.type === "error") throw new Error(event.message);
    }
  }

  return points;
}

function buildChartData(
  myPoints: LevelPoint[],
  theirPoints: LevelPoint[],
): { date: string; me: number; them: number }[] {
  const dates = Array.from(
    new Set([...myPoints.map((p) => p.date), ...theirPoints.map((p) => p.date)]),
  ).sort();

  let myLevel = 0;
  let myIdx = 0;
  let theirLevel = 0;
  let theirIdx = 0;

  return dates.map((date) => {
    while (myIdx < myPoints.length && myPoints[myIdx].date <= date) {
      myLevel = myPoints[myIdx].level;
      myIdx++;
    }
    while (theirIdx < theirPoints.length && theirPoints[theirIdx].date <= date) {
      theirLevel = theirPoints[theirIdx].level;
      theirIdx++;
    }
    return { date, me: parseFloat(myLevel.toFixed(2)), them: parseFloat(theirLevel.toFixed(2)) };
  });
}

export default function ProgressionChart({
  myLogin,
  theirLogin,
  myUserId,
  theirUserId,
  initialMyPoints,
  initialTheirPoints,
}: Props) {
  const [myPoints, setMyPoints] = useState<LevelPoint[] | null>(initialMyPoints);
  const [theirPoints, setTheirPoints] = useState<LevelPoint[] | null>(initialTheirPoints);
  const [myProg, setMyProg] = useState<Progress>({ done: 0, total: 1 });
  const [theirProg, setTheirProg] = useState<Progress>({ done: 0, total: 1 });
  const [animate, setAnimate] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setAnimate(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  useEffect(() => {
    if (initialMyPoints && initialTheirPoints) return;

    let cancelled = false;

    Promise.all([
      initialMyPoints
        ? Promise.resolve(initialMyPoints)
        : streamExperiences(myUserId, (done, total) => {
            if (!cancelled) setMyProg({ done, total: Math.max(total, 1) });
          }),
      initialTheirPoints
        ? Promise.resolve(initialTheirPoints)
        : streamExperiences(theirUserId, (done, total) => {
            if (!cancelled) setTheirProg({ done, total: Math.max(total, 1) });
          }),
    ])
      .then(([mp, tp]) => {
        if (!cancelled) {
          setMyPoints(mp);
          setTheirPoints(tp);
        }
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      });

    return () => {
      cancelled = true;
    };
  }, [myUserId, theirUserId, initialMyPoints, initialTheirPoints]);

  const totalPages = myProg.total + theirProg.total;
  const donePages = myProg.done + theirProg.done;
  const pct = totalPages > 0 ? Math.round((donePages / totalPages) * 100) : 0;

  if (error) {
    return (
      <section className="tile progression">
        <p className="muted">Graphique indisponible : {error}</p>
      </section>
    );
  }

  if (!myPoints || !theirPoints) {
    return (
      <section className="tile progression">
        <h2>Vos deux parcours</h2>
        <div className="chart-loading">
          <div className="chart-progress-bar">
            <div className="chart-progress-fill" style={{ transform: `scaleX(${pct / 100})` }} />
          </div>
          <p className="chart-progress-label">Chargement des parcours, {pct} %</p>
        </div>
      </section>
    );
  }

  if (myPoints.length === 0 && theirPoints.length === 0) {
    return (
      <section className="tile progression">
        <p className="muted">Pas de données de progression disponibles.</p>
      </section>
    );
  }

  const data = buildChartData(myPoints, theirPoints);

  return (
    <section className="tile progression">
      <h2>Vos deux parcours</h2>
      <p className="progression-key">
        <span className="me">{myLogin}</span>
        <span className="them">{theirLogin}</span>
      </p>
      <div className="progression-plot">
        <ResponsiveContainer width="100%" height={340}>
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 8, left: -20 }}>
            <XAxis
              dataKey="date"
              tickFormatter={fmtDate}
              tick={{ fill: "var(--soft)", fontSize: 12 }}
              axisLine={false}
              tickLine={false}
              minTickGap={60}
            />
            <YAxis
              tick={{ fill: "var(--soft)", fontSize: 12 }}
              axisLine={false}
              tickLine={false}
              domain={["auto", "auto"]}
              tickFormatter={(v: number) => v.toFixed(1)}
            />
            <Tooltip
              contentStyle={{
                background: "var(--pop)",
                border: 0,
                boxShadow: "0 8px 30px rgb(21 23 28 / 0.16)",
                borderRadius: 14,
                fontSize: 14,
              }}
              cursor={{ stroke: "var(--soft)", strokeDasharray: "2 6" }}
              labelFormatter={(label: unknown) =>
                typeof label === "string" ? fmtDate(label) : String(label)
              }
              formatter={(value: unknown, name: unknown) => [
                typeof value === "number" ? value.toFixed(2) : String(value),
                name === "me" ? myLogin : theirLogin,
              ] as [string, string]}
            />
            <Line
              type="monotone"
              dataKey="me"
              stroke="var(--me-line)"
              dot={false}
              strokeWidth={2.5}
              strokeLinecap="round"
              isAnimationActive={animate}
              animationDuration={1400}
              connectNulls
            />
            <Line
              type="monotone"
              dataKey="them"
              stroke="var(--them)"
              dot={false}
              strokeWidth={2.5}
              strokeLinecap="round"
              isAnimationActive={animate}
              animationDuration={1400}
              connectNulls
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
