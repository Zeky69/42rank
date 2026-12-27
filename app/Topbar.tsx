"use client";

import Link from "next/link";
import { useTexts } from "./LangProvider";
import LangPicker from "./LangPicker";
import ThemeToggle from "./ThemeToggle";
import UserSearch from "./UserSearch";

export default function Topbar({
  login,
  backHref,
}: {
  login?: string;
  backHref?: string;
}) {
  const t = useTexts();
  return (
    <div className="topbar">
      {backHref ? (
        <Link href={backHref} className="quiet">
          {t.back}
        </Link>
      ) : (
        <span className="wordmark">42 Rank</span>
      )}
      <UserSearch />
      <span className="topbar-me">
        {login && (
          <>
            {login}
            <a href="/api/auth/logout" className="quiet">
              {t.quit}
            </a>
          </>
        )}
        <LangPicker />
        <ThemeToggle />
      </span>
    </div>
  );
}
