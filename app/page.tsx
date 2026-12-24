import LangPicker from "./LangPicker";
import ThemeToggle from "./ThemeToggle";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getStats } from "@/lib/stats";
import { percent } from "@/lib/i18n";
import { getTexts } from "@/lib/i18n/server";

// Remontée d'exemple, purement décorative : « toi » part dernier et double
// tout le monde sauf le premier de la liste.
const FIRST_RANK = 13;
const RIVALS = ["lparent", "fayache", "mbouabid", "achahbar", "nbenali"];

const EXAMPLE_PLAN = [
  { name: "ft_transcendence", detail: null },
  { name: "webserv", detail: "100 → 125" },
  { name: "cub3d", detail: "105 → 115" },
];

export default async function HomePage() {
  const session = await getSession();
  if (session.accessToken) redirect("/ranking");

  const t = await getTexts();
  const { total, activeNow, peak, daily, topCampus, retention } =
    await getStats();

  const dailyMax = Math.max(1, ...daily.map((d) => d.count));
  const peakHour = peak
    ? new Date(peak.at).toLocaleTimeString(t.locale, {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  // « 2026-12-24 » se lit à minuit, heure du serveur.
  const dayOf = (date: string, options: Intl.DateTimeFormatOptions) =>
    new Date(`${date}T00:00:00`).toLocaleDateString(t.locale, options);

  return (
    <main className="shell landing">
      <section className="tile lp-main">
        <div className="lp-top">
          <span className="wordmark">42 Rank</span>
          <span className="topbar-me">
            <LangPicker />
            <ThemeToggle />
          </span>
        </div>
        <div>
          <h1 className="lp-title">{t.home.title}</h1>
          <p>{t.home.lead}</p>
          <a href="/api/auth/login" className="cta">
            {t.home.cta}
          </a>
        </div>
      </section>

      <div className="tile lp-climb" aria-hidden="true">
        <div className="climb">
          {RIVALS.map((login, i) => (
            <span
              key={login}
              className={`climb-card${i > 0 ? " passed" : ""}`}
              style={{ "--k": i } as React.CSSProperties}
            >
              {login}
            </span>
          ))}
          <span className="climb-card climb-me">{t.you}</span>
          {[...RIVALS, "toi"].map((_, i) => (
            <span
              key={i}
              className={`climb-rank${i === 1 ? " mine" : ""}`}
              style={{ "--k": i } as React.CSSProperties}
            >
              {FIRST_RANK + i}
            </span>
          ))}
        </div>
      </div>

      <section className="tile lp-now">
        <span className="big">{activeNow}</span>
        <h2>{t.home.online(activeNow)}</h2>
        {peak && <p>{t.home.record(String(peak.count), peakHour)}</p>}
      </section>

      <section className="tile lp-plan">
        <h2>{t.home.planTitle}</h2>
        <ol>
          {EXAMPLE_PLAN.map((p) => (
            <li key={p.name}>
              <strong>{p.name}</strong>
              <span>{p.detail ?? t.duel.todo}</span>
            </li>
          ))}
        </ol>
        <p>{t.home.planNote}</p>
      </section>

      <section className="tile lp-members">
        <span className="big">{total}</span>
        <h2>{t.home.members(total)}</h2>
        {daily.some((d) => d.count > 0) && (
          <div className="days">
            {daily.map((d) => (
              <div
                key={d.date}
                className="day"
                title={t.home.activeOn(dayOf(d.date, { day: "numeric", month: "long" }), d.count)}
              >
                <div
                  className="day-bar"
                  style={{ height: `${(d.count / dailyMax) * 100}%` }}
                />
                <span>{dayOf(d.date, { weekday: "narrow" })}</span>
              </div>
            ))}
          </div>
        )}
        <p>
          {[
            topCampus && t.home.topCampus(topCampus.name, topCampus.count),
            retention.returnedD1 > 0 && t.home.nextDay(percent(t, retention.rateD1)),
            retention.returnedD7 > 0 && t.home.weekLater(retention.returnedD7),
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      </section>
    </main>
  );
}
