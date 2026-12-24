"use client";

import { useTexts } from "./LangProvider";

type Props = {
  login: string;
  className?: string;
  children?: React.ReactNode;
};

// Lien vers le profil 42 (intra) de l'utilisateur, ouvert dans un nouvel onglet.
export default function ProfileLink({ login, className, children }: Props) {
  const t = useTexts();
  return (
    <a
      href={`https://profile.intra.42.fr/users/${encodeURIComponent(login)}`}
      target="_blank"
      rel="noopener noreferrer"
      className={`profile-link${className ? ` ${className}` : ""}`}
      title={t.profileOf(login)}
    >
      {children ?? login}
    </a>
  );
}
