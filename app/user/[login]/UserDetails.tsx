import type { Dict } from "@/lib/i18n";

export type UserProject = {
  id: number;
  final_mark: number | null;
  status: string;
  "validated?": boolean | null;
  cursus_ids: number[];
  marked_at: string | null;
  project: { id: number; name: string };
};

export type Skill = { id: number; name: string; level: number };

const VISIBLE = 10;
const CURRENT = new Set([
  "waiting_for_correction",
  "in_progress",
  "creating_group",
  "searching_a_group",
]);

// Un projet refait, ou repris de l'ancien cursus, apparaît plusieurs fois : on
// garde la meilleure note. Les projets repris ont le statut « unknown ».
function validatedProjects(projects: UserProject[]): UserProject[] {
  const best = new Map<string, UserProject>();
  for (const p of projects) {
    if (p["validated?"] !== true) continue;
    const known = best.get(p.project.name.toLowerCase());
    if (!known || (p.final_mark ?? 0) > (known.final_mark ?? 0)) best.set(p.project.name.toLowerCase(), p);
  }
  return [...best.values()].sort((a, b) =>
    (b.marked_at ?? "").localeCompare(a.marked_at ?? ""),
  );
}

function ProjectRows({ projects }: { projects: UserProject[] }) {
  return (
    <ul className="rows">
      {projects.map((p) => (
        <li key={p.id}>
          <span>{p.project.name}</span>
          <b>{p.final_mark ?? "–"}</b>
        </li>
      ))}
    </ul>
  );
}

// Projets et compétences : tout vient de la réponse déjà reçue pour la fiche.
export default function UserDetails({
  projects,
  skills,
  cursusIds,
  t,
}: {
  projects: UserProject[];
  skills: Skill[];
  cursusIds: number[];
  t: Dict;
}) {
  const inCursus = projects.filter((p) => p.cursus_ids.some((id) => cursusIds.includes(id)));
  const current = inCursus.filter((p) => CURRENT.has(p.status));
  const done = validatedProjects(inCursus);
  const sorted = skills.filter((s) => s.level > 0).sort((a, b) => b.level - a.level);
  const rest = done.slice(VISIBLE);
  const hasProjects = current.length > 0 || done.length > 0;
  if (!hasProjects && sorted.length === 0) return null;

  return (
    <section className="who-more">
      {hasProjects && (
        <div className="tile">
          <h2>{t.profile.projects(done.length)}</h2>
          {current.length > 0 && (
            <ul className="rows rows-now">
              {current.map((p) => (
                <li key={p.id}>
                  <span>{p.project.name}</span>
                  <em>
                    {p.status === "waiting_for_correction"
                      ? t.profile.inReview
                      : t.profile.inProgress}
                  </em>
                </li>
              ))}
            </ul>
          )}
          <ProjectRows projects={done.slice(0, VISIBLE)} />
          {rest.length > 0 && (
            <details>
              <summary>{t.profile.moreProjects(rest.length)}</summary>
              <ProjectRows projects={rest} />
            </details>
          )}
        </div>
      )}
      {sorted.length > 0 && (
        <div className="tile">
          <h2>{t.profile.skills}</h2>
          <ul className="skills">
            {sorted.map((s) => (
              <li key={s.id}>
                <span>{s.name}</span>
                <b>{s.level.toLocaleString(t.locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 })}</b>
                <div
                  className="xp-bar"
                  style={{ "--p": s.level / sorted[0].level } as React.CSSProperties}
                  aria-hidden="true"
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
