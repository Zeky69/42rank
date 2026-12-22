import Link from "next/link";
import { redirect } from "next/navigation";
import { ftFetch, TTL, TokenExpiredError } from "@/lib/ft-api";
import ClickableAvatar from "./ClickableAvatar";
import MeDock from "./MeDock";
import ProfileLink from "../ProfileLink";
import { splitLevel } from "@/lib/level";
import { isHidden } from "@/lib/hidden-users";

const PAGE_SIZE = 100;

type CursusUserRow = {
  id: number;
  level: number;
  grade: string | null;
  blackholed_at: string | null;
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

function daysUntil(iso: string | null): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  return Math.ceil(ms / (1000 * 60 * 60 * 24));
}

function pickAvatar(cu: CursusUserRow) {
  return cu.user.image?.versions?.medium ?? cu.user.image?.link ?? null;
}
function fullName(cu: CursusUserRow) {
  return cu.user.usual_full_name ?? cu.user.displayname ?? cu.user.login;
}

// Toute la card est cliquable : elle ouvre le duel, ou ton profil
// 42 si c'est toi.
function MainLink({
  cu,
  isMe,
  compareHref,
}: {
  cu: CursusUserRow;
  isMe: boolean;
  compareHref: string;
}) {
  return isMe ? (
    <ProfileLink login={cu.user.login} className="cover-link" />
  ) : (
    <Link
      href={compareHref}
      prefetch={false}
      className="cover-link"
      title={`Te comparer à ${cu.user.login}`}
    >
      {cu.user.login}
    </Link>
  );
}

// Niveau atteint et avancée vers le suivant, comme la barre de l'intra 42.
function LevelBar({ level }: { level: number }) {
  const [int, pct] = splitLevel(level);
  return (
    <div className="xp">
      <span>Niveau {int}</span>
      <span>{Number(pct)} %</span>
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
}: {
  cu: CursusUserRow;
  rank: number;
  top: boolean;
  index: number;
  isMe: boolean;
  compareHref: string;
}) {
  const days = daysUntil(cu.blackholed_at);
  return (
    <li
      id={isMe ? "toi" : undefined}
      className={`card${top ? ` top top-${rank}` : ""}${isMe ? " is-me" : ""}`}
      style={{ "--i": Math.min(index, 16) } as React.CSSProperties}
    >
      <span className="card-rank">{rank}</span>
      <div className="card-photo">
        <ClickableAvatar
          src={
            top ? (cu.user.image?.versions?.large ?? pickAvatar(cu)) : pickAvatar(cu)
          }
          alt={cu.user.login}
          login={cu.user.login}
          className="card-img"
          zoom={false}
        />
      </div>
      <div className="card-who">
        <MainLink cu={cu} isMe={isMe} compareHref={compareHref} />
        <span className="card-name">{fullName(cu)}</span>
      </div>
      <div className="card-meta">
        {cu.user.location ? (
          <span className="online">
            <span className="live-dot" aria-hidden="true" />
            {cu.user.location}
          </span>
        ) : (
          <span>hors ligne</span>
        )}
        <span>{cu.user.correction_point} pts</span>
        <span>{cu.user.wallet} ₳</span>
        {days !== null && days <= 0 && <span className="absorbed">absorbé</span>}
      </div>
      <LevelBar level={cu.level} />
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
        <h2>Le classement n’a pas pu être chargé</h2>
        <p>L’API 42 n’a pas répondu comme prévu. Recharge la page dans un instant.</p>
        <pre>{error}</pre>
      </div>
    );
  }

  return (
    <>
      {rows.length === 0 && (
        <div className="notice">
          <h2>Personne dans ce classement</h2>
          <p>Change de campus, de cursus ou d’année dans le titre ci-dessus.</p>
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
        <nav className="pager" aria-label="Pages du classement">
          {currentPage > 1 && (
            <Link href={buildPageHref(currentPage - 1)} className="quiet">
              ← Rangs précédents
            </Link>
          )}
          {hasNext && (
            <Link href={buildPageHref(currentPage + 1)} className="pager-next">
              Rangs suivants →
            </Link>
          )}
        </nav>
      )}
    </>
  );
}
