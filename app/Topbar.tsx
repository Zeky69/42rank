import Link from "next/link";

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
      {login && (
        <span className="topbar-me">
          {login}
          <a href="/api/auth/logout" className="quiet">
            Quitter
          </a>
        </span>
      )}
    </div>
  );
}
