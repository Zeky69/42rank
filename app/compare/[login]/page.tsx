import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getDataToken } from "@/lib/app-token";
import { isHidden } from "@/lib/hidden-users";
import { getTexts } from "@/lib/i18n/server";
import Topbar from "../../Topbar";
import CompareData from "./CompareData";
import CompareSkeleton from "./CompareSkeleton";
import ProgressionChartServer from "./ProgressionChartServer";
import ChartSkeleton from "./ChartSkeleton";

export const dynamic = "force-dynamic";

export default async function ComparePage({
  params,
  searchParams: searchParamsPromise,
}: {
  params: Promise<{ login: string }>;
  searchParams: Promise<{
    campus?: string;
    cursus?: string;
    pool?: string;
    month?: string;
    page?: string;
  }>;
}) {
  const searchParams = await searchParamsPromise;
  const session = await getSession();
  if (!session.accessToken) redirect("/");

  const t = await getTexts();
  const { login: myLogin, userId, cursusId } = session;
  // Token de l'app : le token utilisateur ne voit plus que son propre campus.
  const accessToken = await getDataToken(session.accessToken);
  const theirLogin = decodeURIComponent((await params).login);

  const backParams = new URLSearchParams();
  for (const key of ["campus", "cursus", "pool", "month", "page"] as const) {
    const value = searchParams[key];
    if (value) backParams.set(key, value);
  }
  const backHref = backParams.toString()
    ? `/ranking?${backParams.toString()}`
    : "/ranking";

  if (theirLogin === myLogin) {
    return (
      <main className="shell">
        <Topbar login={myLogin} backHref={backHref} />
        <h1 className="sentence">{t.duel.self}</h1>
        <p className="muted">
          {t.duel.selfBefore}
          <Link href={backHref}>{t.duel.pickOther}</Link>
          {t.duel.pickAfter}
        </p>
      </main>
    );
  }

  // L'API accepte aussi un id numérique à la place du login : on le refuse,
  // sinon il contournerait la liste des étudiants masqués.
  if (isHidden(theirLogin) || /^\d+$/.test(theirLogin)) {
    return (
      <main className="shell">
        <Topbar login={myLogin} backHref={backHref} />
        <h1 className="sentence">{t.duel.notFound}</h1>
        <p className="muted">
          <Link href={backHref}>{t.duel.pickOther}</Link>
          {t.duel.pickAfter}
        </p>
      </main>
    );
  }

  return (
    <main className="shell">
      <Topbar login={myLogin} backHref={backHref} />

      <Suspense
        key={theirLogin}
        fallback={<CompareSkeleton theirLogin={theirLogin} />}
      >
        <CompareData
          accessToken={accessToken!}
          myUserId={userId!}
          cursusId={cursusId!}
          theirLogin={theirLogin}
        />
      </Suspense>

      <Suspense key={`chart-${theirLogin}`} fallback={<ChartSkeleton />}>
        <ProgressionChartServer
          accessToken={accessToken!}
          myUserId={userId!}
          myLogin={myLogin!}
          theirLogin={theirLogin}
        />
      </Suspense>
    </main>
  );
}
