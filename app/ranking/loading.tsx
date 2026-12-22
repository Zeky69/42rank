import Topbar from "../Topbar";
import FiltersSkeleton from "./FiltersSkeleton";
import RankingSkeleton from "./RankingSkeleton";
import StandingSkeleton from "./StandingSkeleton";

// Affiché instantanément à la navigation vers /ranking (avant même que la
// session/les appels API du Server Component ne démarrent), pour éviter
// l'écran blanc pendant que la page se charge.
export default function RankingLoading() {
  return (
    <main className="shell">
      <Topbar />
      <FiltersSkeleton />
      <section className="standing">
        <StandingSkeleton />
      </section>
      <RankingSkeleton />
    </main>
  );
}
