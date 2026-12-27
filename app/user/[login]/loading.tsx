import StandingSkeleton from "../../ranking/StandingSkeleton";
import Topbar from "../../Topbar";
import UserSkeleton from "./UserSkeleton";

// Affiché dès le choix d'un étudiant, avant toute réponse de l'API.
export default function UserLoading() {
  return (
    <main className="shell">
      <Topbar backHref="/ranking" />
      <UserSkeleton />
      <section className="standing them">
        <StandingSkeleton />
      </section>
    </main>
  );
}
