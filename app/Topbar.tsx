import Link from "next/link";
import ThemeToggle from "./ThemeToggle";

export default function Topbar({
  login,
  backHref,
}: {
  login?: string;
  backHref?: string;
}) {
  return (
    <div className="topbar">
      {backHref ? (
        <Link href={backHref} className="quiet">
          ← Classement
        </Link>
      ) : (
        <span className="wordmark">42 Rank</span>
      )}
      <span className="topbar-me">
        {login && (
          <>
            {login}
            <a href="/api/auth/logout" className="quiet">
              Quitter
            </a>
          </>
        )}
        <ThemeToggle />
      </span>
    </div>
  );
}
