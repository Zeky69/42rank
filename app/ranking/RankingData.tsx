import Link from "next/link";
import { redirect } from "next/navigation";
import { ftFetch, TTL, TokenExpiredError } from "@/lib/ft-api";
import ClickableAvatar from "./ClickableAvatar";
import MeDock from "./MeDock";
import ProfileLink from "../ProfileLink";
import { splitLevel } from "@/lib/level";
import { isHidden } from "@/lib/hidden-users";
import { percent, type Dict } from "@/lib/i18n";
import { getTexts } from "@/lib/i18n/server";

const PAGE_SIZE = 100;

type CursusUserRow = {
  id: number;
  level: number;
  grade: string | null;
  begin_at: string;
  user: {
    id: number;
    login: string;
    displayname: string;
    usual_full_name?: string;
    pool_year?: string | null;
    pool_month?: string | null;
    image?: {
      link?: string;
      versions?: { large?: string; medium?: string; small?: string };
    };
    location: string | null;
    correction_point: number;
    wallet: number;
    "staff?"?: boolean;
  };
};

function poolYearDateRange(poolYear: string): { from: string; to: string } {
  const y = parseInt(poolYear, 10);
  return { from: `${y}-06-01`, to: `${y + 1}-08-31` };
}

async function fetchRankingPage(
  campusId: number | null,
  poolYear: string,
  poolMonth: string,
  cursusId: number,
  pageNum: number,
  token: string,
): Promise<{ rows: CursusUserRow[]; rawCount: number }> {
  const { from, to } = poolYearDateRange(poolYear);
  const path =
    `/v2/cursus_users` +
    `?filter[cursus_id]=${cursusId}` +
    (campusId !== null ? `&filter[campus_id]=${campusId}` : "") +
    `&range[begin_at]=${from},${to}` +
    `&sort=-level` +
    `&page[size]=${PAGE_SIZE}&page[number]=${pageNum}`;
  const batch = await ftFetch<CursusUserRow[]>(path, token, {
    ttl: TTL.ranking,
  });
  // rawCount = taille brute de la page API ; sert à savoir s'il y a une page
  // suivante. Les filtres pool_year/pool_month ne doivent pas influencer cette
  // décision, sinon la pagination disparaît dès qu'une page contient d'autres promos.
  return {
    rows: batch.filter(
      (cu) =>
        !isHidden(cu.user.login) &&
        cu.user.pool_year === poolYear &&
        (poolMonth === "all" || cu.user.pool_month === poolMonth),
    ),
    rawCount: batch.length,
  };
}

// Nombre de personnes (filtrées par promo) classées avant la page courante.
// Sert à numéroter les rangs de façon contiguë (#1, #2, … sans trou), en
// tenant compte du filtrage pool_year. Les pages sont mises en cache, donc
// la navigation séquentielle ne re-télécharge rien.
async function countBefore(
  campusId: number | null,
  poolYear: string,
  poolMonth: string,
  cursusId: number,
  page: number,
  token: string,
): Promise<number> {
  let total = 0;
  for (let p = 1; p < page; p++) {
    const { rows } = await fetchRankingPage(
      campusId,
      poolYear,
      poolMonth,
      cursusId,
      p,
      token,
    );
    total += rows.length;
  }
  return total;
}

function pickAvatar(cu: CursusUserRow) {
  return cu.user.image?.versions?.medium ?? cu.user.image?.link ?? null;
}
function fullName(cu: CursusUserRow) {
  return cu.user.usual_full_name ?? cu.user.displayname ?? cu.user.login;
}

// Niveau atteint et avancée vers le suivant, comme la barre de l'intra 42.
export function LevelBar({ level, t }: { level: number; t: Dict }) {
  const [int, pct] = splitLevel(level);
  return (
    <div className="xp">
      <span>{t.ranking.level(int)}</span>
      <span>{percent(t, Number(pct) / 100)}</span>
      <div
        className="xp-bar"
        style={{ "--p": Number(pct) / 100 } as React.CSSProperties}
        aria-hidden="true"
      />
    </div>
  );
}

function Card({
  cu,
  rank,
  top,
  index,
  isMe,
  compareHref,
  t,
}: {
  cu: CursusUserRow;
  rank: number;
  top: boolean;
  index: number;
  isMe: boolean;
  compareHref: string;
  t: Dict;
}) {
  return (
    <li
      id={isMe ? "toi" : undefined}
      className={`card${top ? ` top top-${rank}` : ""}${isMe ? " is-me" : ""}`}
      style={{ "--i": Math.min(index, 16) } as React.CSSProperties}
    >
      {/* Le fond de la card ouvre le duel ; la photo et le nom passent devant. */}
      {!isMe && (
        <Link
          href={compareHref}
          prefetch={false}
          className="cover-link"
          aria-label={t.ranking.compare(cu.user.login)}
          title={t.ranking.compare(cu.user.login)}
        />
      )}
      <span className="card-rank">{rank}</span>
      <div className="card-photo">
        <ClickableAvatar
          src={
            top ? (cu.user.image?.versions?.large ?? pickAvatar(cu)) : pickAvatar(cu)
          }
          large={cu.user.image?.versions?.large ?? cu.user.image?.link ?? null}
          alt={cu.user.login}
          login={cu.user.login}
          fullName={fullName(cu)}
          className="card-img"
        />
      </div>
      <div className="card-who">
        <ProfileLink login={cu.user.login} className="card-login" />
        <span className="card-name">{fullName(cu)}</span>
      </div>
      <div className="card-meta">
        {cu.user.location ? (
          <span className="online">
            <span className="live-dot" aria-hidden="true" />
            {cu.user.location}
          </span>
        ) : (
          <span>{t.ranking.offline}</span>
        )}
        <span>{t.ranking.points(cu.user.correction_point)}</span>
        <span>{cu.user.wallet} ₳</span>
      </div>
      <LevelBar level={cu.level} t={t} />
    </li>
  );
}

type Props = {
  accessToken: string;
  login: string;
  campusId: number | null;
  poolYear: string;
  poolMonth: string;
  cursusId: number;
  page: number;
};

export default async function RankingData({
  accessToken,
  login,
  campusId,
  poolYear,
  poolMonth,
  cursusId,
  page,
}: Props) {
  const t = await getTexts();
  const currentPage = Math.max(1, page);
  let rows: CursusUserRow[] = [];
  let rawCount = 0;
  let offset = 0;
  let error: string | null = null;
  let tokenExpired = false;
  try {
    const result = await fetchRankingPage(
      campusId,
      poolYear,
      poolMonth,
      cursusId,
      currentPage,
      accessToken,
    );
    rows = result.rows;
    rawCount = result.rawCount;
    offset = await countBefore(
      campusId,
      poolYear,
      poolMonth,
      cursusId,
      currentPage,
      accessToken,
    );
  } catch (e) {
    if (e instanceof TokenExpiredError) tokenExpired = true;
    else error = e instanceof Error ? e.message : String(e);
  }
  if (tokenExpired) redirect("/api/auth/logout");

  const hasNext = rawCount === PAGE_SIZE;

  // Le podium n'a de sens qu'en tête de classement.
  const showTop = currentPage === 1 && rows.length >= 3;
  const myIndex = rows.findIndex((cu) => cu.user.login === login);
  const me = myIndex >= 0 ? rows[myIndex] : null;

  const campusParam = campusId === null ? "all" : String(campusId);

  const buildPageHref = (p: number) => {
    const params = new URLSearchParams();
    params.set("campus", campusParam);
    params.set("cursus", String(cursusId));
    params.set("pool", poolYear);
    if (poolMonth !== "all") params.set("month", poolMonth);
    if (p > 1) params.set("page", String(p));
    return `/ranking?${params.toString()}`;
  };

  const buildCompareHref = (otherLogin: string) => {
    const params = new URLSearchParams();
    params.set("campus", campusParam);
    params.set("cursus", String(cursusId));
    params.set("pool", poolYear);
    if (poolMonth !== "all") params.set("month", poolMonth);
    if (currentPage > 1) params.set("page", String(currentPage));
    return `/compare/${encodeURIComponent(otherLogin)}?${params.toString()}`;
  };

  if (error) {
    return (
      <div className="notice" role="alert">
        <h2>{t.ranking.failed}</h2>
        <p>{t.apiDown}</p>
        <pre>{error}</pre>
      </div>
    );
  }

  return (
    <>
      {rows.length === 0 && (
        <div className="notice">
          <h2>{t.ranking.empty}</h2>
          <p>{t.ranking.emptyHint}</p>
        </div>
      )}

      {rows.length > 0 && (
        <ol className="cards" start={offset + 1}>
          {rows.map((cu, i) => (
            <Card
              key={cu.id}
              cu={cu}
              rank={offset + i + 1}
              top={showTop && i < 3}
              index={i}
              isMe={i === myIndex}
              compareHref={buildCompareHref(cu.user.login)}
              t={t}
            />
          ))}
        </ol>
      )}

      {me && (
        <MeDock
          rank={offset + myIndex + 1}
          login={login}
          level={me.level.toFixed(2)}
          src={pickAvatar(me)}
        />
      )}

      {(currentPage > 1 || hasNext) && (
        <nav className="pager" aria-label={t.ranking.pages}>
          {currentPage > 1 && (
            <Link href={buildPageHref(currentPage - 1)} className="quiet">
              {t.ranking.previous}
            </Link>
          )}
          {hasNext && (
            <Link href={buildPageHref(currentPage + 1)} className="pager-next">
              {t.ranking.next}
            </Link>
          )}
        </nav>
      )}
    </>
  );
}
