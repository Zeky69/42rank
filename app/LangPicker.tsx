"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { LANGS, LANG_COOKIE, textsOf } from "@/lib/i18n";
import { useLang, useTexts } from "./LangProvider";

// Même principe que les mots du titre-filtre : un <select> natif transparent
// posé sur le code de la langue.
export default function LangPicker() {
  const router = useRouter();
  const lang = useLang();
  const t = useTexts();
  const [pending, startTransition] = useTransition();

  function choose(next: string) {
    document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    startTransition(() => router.refresh());
  }

  return (
    <span className="quiet word-select lang-picker" title={t.language} aria-busy={pending}>
      <span aria-hidden="true">{lang.toUpperCase()}</span>
      <select
        aria-label={t.language}
        value={lang}
        disabled={pending}
        onChange={(e) => choose(e.target.value)}
      >
        {LANGS.map((code) => (
          <option key={code} value={code} lang={code}>
            {textsOf(code).name}
          </option>
        ))}
      </select>
    </span>
  );
}
