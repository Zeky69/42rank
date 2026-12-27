import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getDataToken } from "@/lib/app-token";
import { FtApiError, ftFetch, TTL, TokenExpiredError } from "@/lib/ft-api";
import { isHidden } from "@/lib/hidden-users";
import { poolMonths } from "@/lib/pool-months";
import { getTexts } from "@/lib/i18n/server";
import type { Dict } from "@/lib/i18n";
import Topbar from "../../Topbar";
import ProfileLink from "../../ProfileLink";
import ClickableAvatar from "../../ranking/ClickableAvatar";
import GlobalRank from "../../ranking/GlobalRank";
import PromoStats from "../../ranking/PromoStats";
import { LevelBar } from "../../ranking/RankingData";
import StandingSkeleton from "../../ranking/StandingSkeleton";

export const dynamic = "force-dynamic";

type ApiUser = {
  id: number;
  login: string;
  displayname: string;
  usual_full_name?: string | null;
  image?: { link?: string | null; versions?: { large?: string | null } | null } | null;
  pool_month?: string | null;
  pool_year?: string | null;
  location: string | null;
  correction_point: number;
  wallet: number;
  campus?: { id: number; name: string }[];
  campus_users?: { campus_id: number; is_primary: boolean }[];
  cursus_users?: {
    cursus_id: number;
    level: number;
    cursus: { name: string; slug: string };
  }[];
};

// Même règle qu'à la connexion : 42cursus, sinon le premier cursus.
function mainCursus(user: ApiUser) {
  return (
    user.cursus_users?.find((c) => c.cursus.slug === "42cursus") ?? user.cursus_users?.[0]
  );
}

function mainCampus(user: ApiUser) {
  const primary = user.campus_users?.find((c) => c.is_primary)?.campus_id;
  return user.campus?.find((c) => c.id === primary) ?? user.campus?.[0];
}

function poolLabel(user: ApiUser, t: Dict): string | null {
  if (!user.pool_year) return null;
  const month = poolMonths(t.locale).find((m) => m.value === user.pool_month)?.inline;
  return t.profile.pool(month ? `${month} ${user.pool_year}` : user.pool_year);
}

export default async function UserPage({
  params,
}: {
  params: Promise<{ login: string }>;
}) {
  const session = await getSession();
  if (!session.accessToken) redirect("/");

  const t = await getTexts();
  // Token de l'app : le token utilisateur ne voit plus que son propre campus.
  const accessToken = await getDataToken(session.accessToken);
  const login = decodeURIComponent((await params).login).trim().toLowerCase();

  let user: ApiUser | null = null;
  let error: string | null = null;
  // Un id numérique contournerait la liste des étudiants masqués.
  if (login && !isHidden(login) && !/^\d+$/.test(login)) {
    try {
      user = await ftFetch<ApiUser>(`/v2/users/${encodeURIComponent(login)}`, accessToken, {
        ttl: TTL.ranking,
      });
    } catch (e) {
      if (e instanceof TokenExpiredError) redirect("/api/auth/logout");
      if (!(e instanceof FtApiError && e.status === 404)) {
        error = e instanceof Error ? e.message : String(e);
      }
    }
  }

  if (!user) {
    return (
      <main className="shell">
        <Topbar login={session.login} backHref="/ranking" />
        {error ? (
          <div className="notice" role="alert">
            <h2>{t.profile.failed}</h2>
            <p>{t.apiDown}</p>
            <pre>{error}</pre>
          </div>
        ) : (
          <>
            <h1 className="sentence">{t.duel.notFound}</h1>
            <p className="muted">{t.profile.notFoundHint}</p>
          </>
        )}
      </main>
    );
  }

  const isMe = user.id === session.userId;
  const name = user.usual_full_name ?? user.displayname ?? user.login;
  const cursus = mainCursus(user);
  const campus = mainCampus(user);
  const pool = poolLabel(user, t);
  const others = (user.cursus_users ?? []).filter((c) => c !== cursus);

  return (
    <main className="shell">
      <Topbar login={session.login} backHref="/ranking" />

      <section className={`tile who${isMe ? " is-me" : ""}`}>
        <div className="who-photo">
          <ClickableAvatar
            src={user.image?.versions?.large ?? user.image?.link ?? null}
            large={user.image?.link ?? null}
            alt={user.login}
            login={user.login}
            fullName={name}
            className="who-img"
          />
        </div>
        <div className="who-info">
          <h1 className="who-name">{name}</h1>
          <p className="who-facts">
            <ProfileLink login={user.login} />
            {campus && <span>{campus.name}</span>}
            {pool && <span>{pool}</span>}
          </p>
          <p className="who-facts">
            {user.location ? (
              <span className="online">
                <span className="live-dot" aria-hidden="true" />
                {user.location}
              </span>
            ) : (
              <span>{t.ranking.offline}</span>
            )}
            <span>{t.ranking.points(user.correction_point)}</span>
            <span>{user.wallet} ₳</span>
          </p>
          <div className="who-level">
            {cursus ? (
              <>
                <p>{cursus.cursus.name}</p>
                <LevelBar level={cursus.level} t={t} />
              </>
            ) : (
              <p>{t.profile.noLevel}</p>
            )}
            {others.length > 0 && (
              <p className="who-facts">
                {others.map((c) => (
                  <span key={c.cursus_id}>
                    {c.cursus.name} {c.level.toFixed(2)}
                  </span>
                ))}
              </p>
            )}
          </div>
          {isMe ? (
            <p>{t.profile.self}</p>
          ) : (
            <Link
              href={`/compare/${encodeURIComponent(user.login)}`}
              prefetch={false}
              className="cta"
            >
              {t.ranking.compare(user.login)}
            </Link>
          )}
        </div>
      </section>

      {cursus && campus && user.pool_year && (
        <section
          className={`standing${isMe ? "" : " them"}`}
          aria-label={isMe ? t.ranking.position : t.profile.position}
        >
          <Suspense fallback={<StandingSkeleton />}>
            <PromoStats
              accessToken={accessToken}
              login={user.login}
              campusId={campus.id}
              poolYear={user.pool_year}
              poolMonth="all"
              cursusId={cursus.cursus_id}
            />
          </Suspense>
          <Suspense
            fallback={
              <div className="tile fig fig-world is-loading">
                <span className="fig-val">…</span>
                <span className="fig-lbl">{t.ranking.world}</span>
              </div>
            }
          >
            <GlobalRank
              accessToken={accessToken}
              userId={user.id}
              cursusId={cursus.cursus_id}
              poolYear={user.pool_year}
              poolMonth="all"
            />
          </Suspense>
        </section>
      )}
    </main>
  );
}
