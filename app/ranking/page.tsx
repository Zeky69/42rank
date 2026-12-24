import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getDataToken } from "@/lib/app-token";
import { recordActivity } from "@/lib/stats";
import { getTexts } from "@/lib/i18n/server";
import RankingData from "./RankingData";
import RankingSkeleton from "./RankingSkeleton";
import FiltersSkeleton from "./FiltersSkeleton";
import FiltersAsync from "./FiltersAsync";
import GlobalRank from "./GlobalRank";
import PromoStats from "./PromoStats";
import StandingSkeleton from "./StandingSkeleton";
import Topbar from "../Topbar";

export const dynamic = "force-dynamic";

function buildPoolYears(): string[] {
  const current = new Date().getFullYear();
  const years: string[] = [];
  for (let y = current; y >= 2017; y--) years.push(String(y));
  return years;
}

export default async function RankingPage({
  searchParams: searchParamsPromise,
}: {
  searchParams: Promise<{
    campus?: string;
    pool?: string;
    month?: string;
    cursus?: string;
    page?: string;
  }>;
}) {
  const searchParams = await searchParamsPromise;
  const session = await getSession();
  if (!session.accessToken) redirect("/");

  const t = await getTexts();
  const { login, userId, campusId, campusName, poolYear, cursusId } = session;
  // Token de l'app : le token utilisateur ne voit plus que son propre campus.
  const accessToken = await getDataToken(session.accessToken);
  if (userId) void recordActivity(userId, campusName);

  if (!campusId || !poolYear || !cursusId) {
    return (
      <main className="shell">
        <Topbar login={login} />
        <h1 className="sentence">{t.ranking.incomplete}</h1>
        <p className="muted">
          {t.ranking.missing(
            String(campusId ?? t.ranking.unknown),
            poolYear ?? t.ranking.unknown,
            String(cursusId ?? t.ranking.unknown),
          )}
        </p>
      </main>
    );
  }

  const isGlobal = searchParams.campus === "all";
  const selectedCampusId = isGlobal
    ? null
    : searchParams.campus
      ? parseInt(searchParams.campus, 10)
      : campusId;
  const selectedPoolYear = searchParams.pool ?? poolYear;
  const selectedCursusId = searchParams.cursus
    ? parseInt(searchParams.cursus, 10) || cursusId
    : cursusId;
  const selectedPage = Math.max(
    1,
    searchParams.page ? parseInt(searchParams.page, 10) || 1 : 1,
  );

  const poolYears = buildPoolYears();
  // Le menu "periode de piscine" n'est propose par Filters que pour un cursus
  // de piscine ; inutile de connaitre le nom du cursus ici pour ca, ce qui
  // evite de bloquer tout le rendu sur la liste complete des cursus.
  const selectedPoolMonth = searchParams.month ?? "all";

  const dataKey = `${isGlobal ? "all" : selectedCampusId}-${selectedCursusId}-${selectedPoolYear}-${selectedPoolMonth}-${selectedPage}`;

  return (
    <main className="shell">
      <Topbar login={login} />

      <Suspense
        key={`filters-${isGlobal ? "all" : selectedCampusId}`}
        fallback={
          <FiltersSkeleton
            isGlobal={isGlobal}
            campusName={
              selectedCampusId === campusId ? campusName : undefined
            }
            poolYear={selectedPoolYear}
          />
        }
      >
        <FiltersAsync
          accessToken={accessToken!}
          poolYears={poolYears}
          currentCampus={isGlobal ? "all" : String(selectedCampusId)}
          currentCursus={String(selectedCursusId)}
          currentPoolYear={selectedPoolYear}
          currentPoolMonth={selectedPoolMonth}
          myCampusId={campusId}
          selectedCampusId={selectedCampusId}
        />
      </Suspense>

      <section className="standing" aria-label={t.ranking.position}>
        <Suspense
          key={`promo-${isGlobal ? "all" : selectedCampusId}-${selectedCursusId}-${selectedPoolYear}-${selectedPoolMonth}`}
          fallback={<StandingSkeleton />}
        >
          <PromoStats
            accessToken={accessToken!}
            login={login!}
            campusId={selectedCampusId}
            poolYear={selectedPoolYear}
            poolMonth={selectedPoolMonth}
            cursusId={selectedCursusId}
          />
        </Suspense>
        {/* En vue globale, la place affichée par PromoStats est déjà mondiale. */}
        {!isGlobal && (
          <Suspense
            key={`world-${selectedCursusId}-${selectedPoolYear}-${selectedPoolMonth}`}
            fallback={
              <div className="tile fig fig-world is-loading">
                <span className="fig-val">…</span>
                <span className="fig-lbl">{t.ranking.world}</span>
              </div>
            }
          >
            <GlobalRank
              accessToken={accessToken!}
              userId={userId!}
              cursusId={selectedCursusId}
              poolYear={selectedPoolYear}
              poolMonth={selectedPoolMonth}
            />
          </Suspense>
        )}
      </section>

      <Suspense key={dataKey} fallback={<RankingSkeleton />}>
        <RankingData
          accessToken={accessToken!}
          login={login!}
          campusId={selectedCampusId}
          poolYear={selectedPoolYear}
          poolMonth={selectedPoolMonth}
          cursusId={selectedCursusId}
          page={selectedPage}
        />
      </Suspense>
    </main>
  );
}
