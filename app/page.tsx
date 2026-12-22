import ThemeToggle from "./ThemeToggle";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getStats } from "@/lib/stats";

const WEEKDAYS = ["D", "L", "M", "M", "J", "V", "S"];

// Remontée d'exemple, purement décorative : « toi » part dernier et double
// tout le monde sauf le premier de la liste.
const FIRST_RANK = 13;
const RIVALS = ["lparent", "fayache", "mbouabid", "achahbar", "nbenali"];

const EXAMPLE_PLAN = [
  { name: "ft_transcendence", detail: "à rendre" },
  { name: "webserv", detail: "100 → 125" },
  { name: "cub3d", detail: "105 → 115" },
];

export default async function HomePage() {
  const session = await getSession();
  if (session.accessToken) redirect("/ranking");

  const { total, activeNow, peak, daily, topCampus, retention } =
    await getStats();

  const dailyMax = Math.max(1, ...daily.map((d) => d.count));
  const peakHour = peak
    ? new Date(peak.at).toLocaleTimeString("fr-FR", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <main className="shell landing">
      <section className="tile lp-main">
        <div className="lp-top">
          <span className="wordmark">42 Rank</span>
          <ThemeToggle />
        </div>
        <div>
          <h1 className="lp-title">Qui est devant toi ?</h1>
          <p>
            Ta place dans ta promo, sur ton campus et dans tout le réseau 42.
            Et les projets à rendre pour doubler le suivant.
          </p>
          <a href="/api/auth/login" className="cta">
            Se connecter avec 42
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
          <span className="climb-card climb-me">toi</span>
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
        <h2>
          {activeNow > 1 ? "étudiants connectés" : "étudiant connecté"} en ce
          moment
        </h2>
        {peak && (
          <p>
            Record : {peak.count}
            {peakHour && ` à ${peakHour}`}
          </p>
        )}
      </section>

      <section className="tile lp-plan">
        <h2>Choisis quelqu’un, vois quoi rendre pour le doubler</h2>
        <ol>
          {EXAMPLE_PLAN.map((p) => (
            <li key={p.name}>
              <strong>{p.name}</strong>
              <span>{p.detail}</span>
            </li>
          ))}
        </ol>
        <p>Exemple de plan</p>
      </section>

      <section className="tile lp-members">
        <span className="big">{total}</span>
        <h2>{total > 1 ? "membres" : "membre"} depuis le lancement</h2>
        {daily.some((d) => d.count > 0) && (
          <div className="days">
            {daily.map((d) => (
              <div key={d.date} className="day" title={`${d.date} : ${d.count} actifs`}>
                <div
                  className="day-bar"
                  style={{ height: `${(d.count / dailyMax) * 100}%` }}
                />
                <span>{WEEKDAYS[new Date(`${d.date}T00:00:00`).getDay()]}</span>
              </div>
            ))}
          </div>
        )}
        <p>
          {topCampus &&
            `Campus le plus présent : ${topCampus.name} (${topCampus.count}).`}
          {retention.returnedD1 > 0 &&
            ` ${Math.round(retention.rateD1 * 100)} % reviennent dès le lendemain.`}
          {retention.returnedD7 > 0 &&
            ` ${retention.returnedD7} sont revenus une semaine après.`}
        </p>
      </section>
    </main>
  );
}
