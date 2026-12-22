import { redirect } from "next/navigation";
import { ftFetch, TTL, TokenExpiredError } from "@/lib/ft-api";
import { loadCursusXP, saveCursusXP } from "@/lib/cursus-xp-disk-cache";
import ClickableAvatar from "../../ranking/ClickableAvatar";
import ProfileLink from "../../ProfileLink";
import { splitLevel } from "@/lib/level";

type ProjectsUser = {
  id: number;
  occurrence: number;
  final_mark: number | null;
  status: string;
  "validated?": boolean | null;
  cursus_ids: number[];
  marked_at: string | null;
  xp?: number;
  experience_points?: number;
  project: {
    id: number;
    name: string;
    slug: string;
    parent_id: number | null;
  };
};

function projectXP(p: ProjectsUser): number | null {
  const v = p.xp ?? p.experience_points ?? null;
  return v !== null && v > 0 ? v : null;
}

type ApiUser = {
  id: number;
  login: string;
  displayname: string;
  usual_full_name?: string;
  image?: { link?: string; versions?: { medium?: string; large?: string } };
  cursus_users?: { cursus_id: number; level: number; experience_points?: number }[];
  correction_point: number;
  wallet: number;
};

async function fetchAllProjects(
  userId: number,
  cursusId: number,
  token: string,
): Promise<ProjectsUser[]> {
  const all: ProjectsUser[] = [];
  for (let page = 1; page <= 10; page++) {
    const path = `/v2/users/${userId}/projects_users?page[size]=100&page[number]=${page}`;
    const batch = await ftFetch<ProjectsUser[]>(path, token, { ttl: TTL.projects });
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all.filter((p) => p.cursus_ids.includes(cursusId));
}


async function fetchAllCursusProjectXP(
  cursusId: number,
  token: string,
): Promise<Map<number, number>> {
  const disk = loadCursusXP(cursusId);
  if (disk) return disk;

  const map = new Map<number, number>();
  try {
    for (let page = 1; page <= 5; page++) {
      const batch = await ftFetch<
        Array<{
          id: number;
          difficulty?: number;
          project_sessions?: Array<{ maximum_xp?: number; is_primary?: boolean }>;
        }>
      >(
        `/v2/cursus/${cursusId}/projects?page[size]=100&page[number]=${page}`,
        token,
        { ttl: TTL.longLived },
      );
      for (const proj of batch) {
        const session =
          proj.project_sessions?.find((s) => s.is_primary) ?? proj.project_sessions?.[0];
        const xp = session?.maximum_xp ?? proj.difficulty ?? null;
        if (xp != null && xp > 0) map.set(proj.id, xp);
      }
      if (batch.length < 100) break;
    }
  } catch {
    // silent fail — caller falls back to per-project fetches
  }

  if (map.size > 0) saveCursusXP(cursusId, map);
  return map;
}

async function fetchProjectBaseXP(projectId: number, token: string): Promise<number | null> {
  try {
    const data = await ftFetch<{
      difficulty?: number;
      project_sessions?: Array<{ maximum_xp?: number; is_primary?: boolean }>;
    }>(`/v2/projects/${projectId}`, token, { ttl: TTL.longLived });
    const session =
      data.project_sessions?.find((s) => s.is_primary) ?? data.project_sessions?.[0];
    return session?.maximum_xp ?? data.difficulty ?? null;
  } catch {
    return null;
  }
}

function fmtXP(xp: number): string {
  return xp.toLocaleString("fr-FR");
}

const MAX_MARK = 125;

// Les deux notes d'un projet, face à face. undefined = projet pas rendu.
function Versus({
  mine,
  theirs,
  login,
}: {
  mine?: number | null;
  theirs?: number | null;
  login: string;
}) {
  const row = (side: "me" | "them", who: string, mark?: number | null) => (
    <div className={`vs-row ${side}${mark === undefined ? " none" : ""}`}>
      <span className="vs-who">{who}</span>
      <span
        className="vs-bar"
        style={
          { "--p": Math.min((mark ?? 0) / MAX_MARK, 1) } as React.CSSProperties
        }
        aria-hidden="true"
      />
      <span className="vs-mark">
        {mark === undefined ? "pas rendu" : (mark ?? "–")}
      </span>
    </div>
  );
  return (
    <div className="vs">
      {row("me", "toi", mine)}
      {row("them", login, theirs)}
    </div>
  );
}

function Portrait({
  user,
  level,
  scale,
  side,
  ahead,
}: {
  user: ApiUser;
  level: number;
  scale: number;
  side: "me" | "them";
  ahead: boolean;
}) {
  const [int, pct] = splitLevel(level);
  return (
    <div
      className={`tile face ${side}${ahead ? " ahead" : ""}`}
      style={{ "--p": level / scale } as React.CSSProperties}
    >
      <ClickableAvatar
        src={user.image?.versions?.large ?? user.image?.link ?? null}
        large={user.image?.link ?? user.image?.versions?.large ?? null}
        alt={user.login}
        login={user.login}
        fullName={user.usual_full_name ?? user.displayname}
        className="face-img"
      />
      <div className="face-label">
        <ProfileLink login={user.login} />
        <span className="level">
          {int}
          <small>.{pct}</small>
        </span>
      </div>
      <div className="face-bar" aria-hidden="true" />
    </div>
  );
}

type Props = {
  accessToken: string;
  myUserId: number;
  cursusId: number;
  theirLogin: string;
};

export default async function CompareData({
  accessToken,
  myUserId,
  cursusId,
  theirLogin,
}: Props) {
  let error: string | null = null;
  let me: ApiUser | null = null;
  let them: ApiUser | null = null;
  let myProjects: ProjectsUser[] = [];
  let theirProjects: ProjectsUser[] = [];
  let allCursusXP = new Map<number, number>();

  let tokenExpired = false;
  try {
    [me, them] = await Promise.all([
      ftFetch<ApiUser>(`/v2/users/${myUserId}`, accessToken, { ttl: TTL.ranking }),
      ftFetch<ApiUser>(
        `/v2/users/${encodeURIComponent(theirLogin)}`,
        accessToken,
        { ttl: TTL.ranking },
      ),
    ]);
    [myProjects, theirProjects, allCursusXP] = await Promise.all([
      fetchAllProjects(myUserId, cursusId, accessToken),
      fetchAllProjects(them.id, cursusId, accessToken),
      fetchAllCursusProjectXP(cursusId, accessToken),
    ]);
  } catch (e) {
    if (e instanceof TokenExpiredError) tokenExpired = true;
    else error = e instanceof Error ? e.message : String(e);
  }
  if (tokenExpired) redirect("/api/auth/logout");

  const myLevel =
    me?.cursus_users?.find((c) => c.cursus_id === cursusId)?.level ?? 0;
  const theirLevel =
    them?.cursus_users?.find((c) => c.cursus_id === cursusId)?.level ?? 0;
  const levelDiff = theirLevel - myLevel;
  const youAheadOnLevel = levelDiff < 0;

  const myValidated = myProjects.filter((p) => p["validated?"] === true);
  const theirValidated = theirProjects.filter((p) => p["validated?"] === true);
  const myById = new Map(myValidated.map((p) => [p.project.id, p]));
  const theirById = new Map(theirValidated.map((p) => [p.project.id, p]));
  // Secondary indexes for matching exam variants (same name, different project.id per campus/session)
  const myBySlug = new Map(myValidated.map((p) => [p.project.slug, p]));
  const theirBySlug = new Map(theirValidated.map((p) => [p.project.slug, p]));
  // parent_id lookup: child project → map keyed by parent's ID
  const myByParentId = new Map(
    myValidated.filter((p) => p.project.parent_id != null).map((p) => [p.project.parent_id!, p]),
  );
  const theirByParentId = new Map(
    theirValidated.filter((p) => p.project.parent_id != null).map((p) => [p.project.parent_id!, p]),
  );

  const findMyMatch = (tp: ProjectsUser): ProjectsUser | undefined =>
    myById.get(tp.project.id) ??
    myBySlug.get(tp.project.slug) ??
    myByParentId.get(tp.project.id) ??
    (tp.project.parent_id != null ? myById.get(tp.project.parent_id) : undefined);

  const findTheirMatch = (mp: ProjectsUser): boolean =>
    theirById.has(mp.project.id) ||
    theirBySlug.has(mp.project.slug) ||
    theirByParentId.has(mp.project.id) ||
    (mp.project.parent_id != null ? theirById.has(mp.project.parent_id) : false);

  type Both = {
    projectId: number;
    name: string;
    myMark: number | null;
    theirMark: number | null;
    myXp: number | null;
    theirXp: number | null;
    diff: number;
    xpGain: number; // XP à gagner en améliorant ce projet
  };
  const toDo: ProjectsUser[] = [];
  const toRetry: Both[] = [];
  const youAhead: Both[] = [];
  const onlyYou: ProjectsUser[] = [];
  const even: string[] = [];
  // Un même projet peut exister en plusieurs variantes dans l’API.
  const seen = new Set<string>();

  for (const tp of theirValidated) {
    const mp = findMyMatch(tp);
    if (!mp) {
      toDo.push(tp);
    } else {
      const pair = `${tp.project.name}:${mp.final_mark}:${tp.final_mark}`;
      if (seen.has(pair)) continue;
      seen.add(pair);
      const my = mp.final_mark ?? 0;
      const their = tp.final_mark ?? 0;
      const row: Both = {
        projectId: tp.project.id,
        name: tp.project.name,
        myMark: mp.final_mark,
        theirMark: tp.final_mark,
        myXp: projectXP(mp),
        theirXp: projectXP(tp),
        diff: their - my,
        xpGain: (projectXP(tp) ?? 0) - (projectXP(mp) ?? 0),
      };
      if (their > my) toRetry.push(row);
      else if (my > their) youAhead.push(row);
      else even.push(tp.project.name);
    }
  }
  for (const mp of myValidated) {
    if (!findTheirMatch(mp)) onlyYou.push(mp);
  }

  // Build projectBaseXPMap from batch-fetched cursus XP; fallback for missing IDs
  const projectBaseXPMap = new Map<number, number>(allCursusXP);
  if (!error) {
    const missingIds = [
      ...new Set([
        ...toDo.map((p) => p.project.id),
        ...toRetry.map((p) => p.projectId),
      ]),
    ].filter((id) => !projectBaseXPMap.has(id));
    if (missingIds.length > 0) {
      const xps = await Promise.all(missingIds.map((id) => fetchProjectBaseXP(id, accessToken)));
      missingIds.forEach((id, i) => {
        if (xps[i] !== null) projectBaseXPMap.set(id, xps[i]!);
      });
    }
  }

  type PriorityItem =
    | { kind: "todo"; project: ProjectsUser; impact: number; baseXP: number | null }
    | { kind: "retry"; project: Both; impact: number; baseXP: number | null; calcXpGain: number | null };

  const prioritized: PriorityItem[] = [
    ...toDo.map((p) => {
      const baseXP = projectBaseXPMap.get(p.project.id) ?? null;
      const impact =
        projectXP(p) ??
        (baseXP != null ? Math.round(baseXP * Math.min(p.final_mark ?? 100, 125) / 100) : (p.final_mark ?? 0) * 15);
      return { kind: "todo" as const, project: p, impact, baseXP };
    }),
    ...toRetry.map((p) => {
      const baseXP = projectBaseXPMap.get(p.projectId) ?? null;
      const calcXpGain = baseXP != null ? Math.round(baseXP * p.diff / 100) : null;
      const impact =
        p.xpGain > 0 ? p.xpGain :
        calcXpGain != null && calcXpGain > 0 ? calcXpGain :
        p.diff * 10;
      return { kind: "retry" as const, project: p, impact, baseXP, calcXpGain };
    }),
  ].sort((a, b) => b.impact - a.impact);

  toDo.sort((a, b) => (b.final_mark ?? 0) - (a.final_mark ?? 0));
  toRetry.sort((a, b) => b.diff - a.diff);
  youAhead.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  onlyYou.sort((a, b) => (b.final_mark ?? 0) - (a.final_mark ?? 0));

  if (error) {
    return (
      <div className="notice" role="alert">
        <h2>Le duel n’a pas pu être chargé</h2>
        <p>L’API 42 n’a pas répondu comme prévu. Recharge la page dans un instant.</p>
        <pre>{error}</pre>
      </div>
    );
  }
  if (!me || !them) {
    return (
      <div className="notice">
        <h2>Ce profil est introuvable</h2>
      </div>
    );
  }

  const scale = Math.max(myLevel, theirLevel, 1);
  const gap = Math.abs(levelDiff).toFixed(2);
  const levels = Number(gap) >= 2 ? "niveaux" : "niveau";
  const tied = gap === "0.00";

  // Un carré par projet, du plus « toi » au plus « lui ».
  const pl = (word: string, n: number) => (n > 1 ? `${word}s` : word);
  const board = [
    { key: "only-me", label: `${pl("validé", onlyYou.length)} par toi seul`, names: onlyYou.map((p) => p.project.name) },
    { key: "ahead-me", label: `${pl("mieux noté", youAhead.length)} chez toi`, names: youAhead.map((p) => p.name) },
    { key: "even", label: "à égalité", names: even },
    { key: "ahead-them", label: `${pl("mieux noté", toRetry.length)} chez ${them.login}`, names: toRetry.map((p) => p.name) },
    { key: "only-them", label: `${pl("validé", toDo.length)} par ${them.login} seul`, names: toDo.map((p) => p.project.name) },
  ].filter((g) => g.names.length > 0);
  const myWins = onlyYou.length + youAhead.length;
  const theirWins = toDo.length + toRetry.length;
  const maxValidated = Math.max(myValidated.length, theirValidated.length, 1);
  const maxImpact = Math.max(...prioritized.map((p) => p.impact), 1);

  return (
    <>
      <section className="faces" aria-label="Niveaux comparés">
        <Portrait
          user={me}
          level={myLevel}
          scale={scale}
          side="me"
          ahead={tied || youAheadOnLevel}
        />
        <h1 className="tile gap">
          <span className="big">{tied ? "=" : gap}</span>
          <span>
            {tied
              ? `Toi et ${them.login}, au coude à coude`
              : youAheadOnLevel
                ? `${levels} d’avance sur ${them.login}`
                : `${levels} de retard sur ${them.login}`}
          </span>
        </h1>
        <div className="tile count">
          <p>Projets validés</p>
          <div>
            <span className="big c-me">{myValidated.length}</span>
            <span>toi</span>
            <span
              className="count-bar c-me"
              style={{ "--p": myValidated.length / maxValidated } as React.CSSProperties}
              aria-hidden="true"
            />
          </div>
          <div>
            <span className="big c-them">{theirValidated.length}</span>
            <span>{them.login}</span>
            <span
              className="count-bar c-them"
              style={{ "--p": theirValidated.length / maxValidated } as React.CSSProperties}
              aria-hidden="true"
            />
          </div>
        </div>
        <Portrait
          user={them}
          level={theirLevel}
          scale={scale}
          side="them"
          ahead={tied || !youAheadOnLevel}
        />
      </section>

      {board.length > 0 && (
        <section className="tile board">
          <h2>
            <span className="c-me">Tu mènes sur {myWins}</span>
            <span className="c-them">
              {them.login} sur {theirWins}
            </span>
          </h2>
          <div className="board-cells" aria-hidden="true">
            {board.flatMap((g) =>
              g.names.map((name, i) => (
                <span key={`${g.key}-${i}`} className={g.key} title={`${name}, ${g.label}`} />
              )),
            )}
          </div>
          <ul className="board-key">
            {board.map((g) => (
              <li key={g.key} className={g.key}>
                <strong>{g.names.length}</strong> {g.label}
              </li>
            ))}
          </ul>
        </section>
      )}

      {prioritized.length > 0 ? (
        <section className="plan">
          <h2>
            {prioritized.length}{" "}
            {prioritized.length > 1 ? "projets" : "projet"} à aller chercher
          </h2>
          <p className="muted">
            Plus la card est colorée, plus le projet rapporte d’XP.
          </p>
          <ol className="plan-list">
            {prioritized.map((item, i) => {
              const name = item.kind === "todo" ? item.project.project.name : item.project.name;
              const xpGainVal =
                item.kind === "todo"
                  ? item.baseXP != null
                    ? Math.round(item.baseXP * Math.min(item.project.final_mark ?? 100, 125) / 100)
                    : null
                  : item.baseXP != null
                    ? (item.calcXpGain ?? item.project.xpGain)
                    : item.project.xpGain > 0
                      ? item.project.xpGain
                      : null;
              return (
                <li
                  key={item.kind === "todo" ? item.project.id : item.project.projectId}
                  className="tile"
                  style={
                    {
                      "--i": Math.min(i, 12),
                      "--w": `${Math.round((item.impact / maxImpact) * 100)}%`,
                    } as React.CSSProperties
                  }
                >
                  <span className="plan-how">
                    {item.kind === "todo" ? "à rendre" : "à refaire"}
                  </span>
                  <span className="plan-name">{name}</span>
                  {xpGainVal != null && (
                    <span className="plan-xp">
                      +{fmtXP(xpGainVal)} <small>XP</small>
                    </span>
                  )}
                  <Versus
                    mine={
                      item.kind === "todo" ? undefined : item.project.myMark
                    }
                    theirs={
                      item.kind === "todo"
                        ? item.project.final_mark
                        : item.project.theirMark
                    }
                    login={them.login}
                  />
                </li>
              );
            })}
          </ol>
        </section>
      ) : (
        <section className="plan">
          <h2>Rien à rattraper</h2>
          <p className="muted">
            Tu as validé tous les projets de {them.login}, avec des notes au
            moins aussi bonnes.
          </p>
        </section>
      )}

      {myWins > 0 && (
        <section className="plan lead">
          <h2>
            {myWins} {myWins > 1 ? "projets" : "projet"} où tu es devant
          </h2>
          <ul className="plan-list">
            {youAhead.map((p) => (
              <li key={p.projectId} className="tile">
                <span className="plan-how">+{-p.diff} {pl("point", -p.diff)}</span>
                <span className="plan-name">{p.name}</span>
                <Versus mine={p.myMark} theirs={p.theirMark} login={them.login} />
              </li>
            ))}
            {onlyYou.map((p) => (
              <li key={p.id} className="tile">
                <span className="plan-how">validé par toi seul</span>
                <span className="plan-name">{p.project.name}</span>
                <Versus mine={p.final_mark} login={them.login} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
