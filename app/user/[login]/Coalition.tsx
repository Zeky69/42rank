import { ftFetch, TTL } from "@/lib/ft-api";
import { getTexts } from "@/lib/i18n/server";

type ApiCoalition = { id: number; name: string; color?: string | null };
type Membership = { coalition_id: number; score: number; created_at: string };

// Coalition actuelle : la plus récente, car celle de la piscine reste listée.
export default async function Coalition({
  userId,
  accessToken,
}: {
  userId: number;
  accessToken: string;
}) {
  try {
    const [coalitions, memberships] = await Promise.all([
      ftFetch<ApiCoalition[]>(`/v2/users/${userId}/coalitions`, accessToken, { ttl: TTL.ranking }),
      ftFetch<Membership[]>(`/v2/users/${userId}/coalitions_users`, accessToken, {
        ttl: TTL.ranking,
      }),
    ]);
    const latest = [...memberships].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    const coalition = coalitions.find((c) => c.id === latest?.coalition_id);
    if (!coalition) return null;
    const t = await getTexts();
    return (
      <span className="who-coalition">
        <i style={{ background: coalition.color ?? undefined }} aria-hidden="true" />
        {t.profile.coalition(coalition.name, latest.score.toLocaleString(t.locale))}
      </span>
    );
  } catch {
    return null; // info annexe : la fiche reste complète sans elle
  }
}
