import { ftFetch, Priority, TTL } from "@/lib/ft-api";
import { isHidden } from "@/lib/hidden-users";
import { percent } from "@/lib/i18n";
import { getTexts } from "@/lib/i18n/server";
import Ordinal from "../Ordinal";

const PAGE_SIZE = 100;
const MAX_PAGES = 25; // garde-fou : 2500 étudiants max scannés pour les stats
const MAX_BARS = 120; // au-delà, les barres du profil deviennent illisibles

type Row = {
  level: number;
  user: { login: string; pool_year?: string | null; pool_month?: string | null };
};

function poolYearDateRange(poolYear: string): { from: string; to: string } {
  const y = parseInt(poolYear, 10);
  return { from: `${y}-06-01`, to: `${y + 1}-08-31` };
}

// Récupère toute la promo (toutes les pages) pour le campus + l'année donnés.
// Les pages partagent le cache du classement (TTL.ranking), donc la navigation
// page par page réchauffe déjà ce que ce composant relit.
async function fetchPromo(
  campusId: number | null,
  poolYear: string,
  poolMonth: string,
  cursusId: number,
  token: string,
): Promise<{ login: string; level: number }[]> {
  const { from, to } = poolYearDateRange(poolYear);
  const out: { login: string; level: number }[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const path =
      `/v2/cursus_users` +
      `?filter[cursus_id]=${cursusId}` +
      (campusId !== null ? `&filter[campus_id]=${campusId}` : "") +
      `&range[begin_at]=${from},${to}` +
      `&sort=-level` +
      `&page[size]=${PAGE_SIZE}&page[number]=${page}`;
    // Priorité basse : widget secondaire, ne doit pas retarder le classement principal.
    const batch = await ftFetch<Row[]>(path, token, {
      ttl: TTL.ranking,
      priority: Priority.low,
    });
    for (const r of batch) {
      if (
        !isHidden(r.user.login) &&
        r.user.pool_year === poolYear &&
        (poolMonth === "all" || r.user.pool_month === poolMonth)
      ) {
        out.push({ login: r.user.login, level: r.level });
      }
    }
    if (batch.length < PAGE_SIZE) break;
  }
  return out;
}

function median(sorted: number[]): number {
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Profil de la promo : une barre par étudiant, du premier au dernier. Les
// grandes promos sont échantillonnées régulièrement.
function profile(levels: number[], myIndex: number) {
  const count = Math.min(MAX_BARS, levels.length);
  const mine =
    myIndex < 0 ? -1 : Math.min(count - 1, Math.floor((myIndex / levels.length) * count));
  const bars = Array.from({ length: count }, (_, i) =>
    i === mine
      ? levels[myIndex]
      : levels[Math.floor((i * levels.length) / count)],
  );
  return { bars, mine };
}

type Props = {
  accessToken: string;
  login: string;
  campusId: number | null;
  poolYear: string;
  poolMonth: string;
  cursusId: number;
};

export default async function PromoStats({
  accessToken,
  login,
  campusId,
  poolYear,
  poolMonth,
  cursusId,
}: Props) {
  const t = await getTexts();
  let promo: { login: string; level: number }[];
  try {
    promo = await fetchPromo(campusId, poolYear, poolMonth, cursusId, accessToken);
  } catch {
    return null; // non bloquant : si l'API échoue, on n'affiche rien
  }
  if (promo.length < 3) return null;

  const asc = promo.map((p) => p.level).sort((a, b) => a - b);
  const n = asc.length;
  const mean = asc.reduce((s, v) => s + v, 0) / n;
  const med = median(asc);
  const variance = asc.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
  const stddev = Math.sqrt(variance);

  // Percentile de l'utilisateur : combien de gens sont au-dessus de lui dans
  // la promo → « top X% ». myLevel vient directement de la promo déjà chargée.
  const myLevel = promo.find((p) => p.login === login)?.level;
  const myRank =
    typeof myLevel === "number"
      ? promo.findIndex((p) => p.login === login) + 1
      : null;
  const myPercentile =
    typeof myLevel === "number"
      ? Math.max(1, Math.ceil(((asc.filter((v) => v > myLevel).length + 1) / n) * 100))
      : null;

  const { bars, mine } = profile(
    promo.map((p) => p.level),
    myRank !== null ? myRank - 1 : -1,
  );
  const topLevel = asc[n - 1] || 1;

  return (
    <>
      {myRank !== null && (
        <div className="tile fig fig-place">
          <span className="fig-val">
            <Ordinal n={myRank} t={t} />
          </span>
          <span className="fig-lbl">
            {(campusId === null ? t.ranking.outOfWorld : t.ranking.outOf)(
              n.toLocaleString(t.locale),
            )}
          </span>
        </div>
      )}
      {myPercentile !== null && (
        <div className="tile fig fig-top">
          <span className="fig-val">{t.ranking.top(percent(t, myPercentile / 100))}</span>
          <span className="fig-lbl">{t.ranking.ofYear}</span>
        </div>
      )}

      <figure className="tile profile">
        <div className="profile-bars" aria-hidden="true">
          {bars.map((level, i) => (
            <span
              key={i}
              className={i === mine ? "is-me" : undefined}
              style={
                {
                  height: `${Math.max(1, (level / topLevel) * 100)}%`,
                  "--i": i,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
        <figcaption>
          {t.ranking.profile(med.toFixed(2), mean.toFixed(2), stddev.toFixed(2))}
        </figcaption>
      </figure>
    </>
  );
}
