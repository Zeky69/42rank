"use client";

import { createContext, useContext } from "react";
import { textsOf, type Lang } from "@/lib/i18n";

const LangContext = createContext<Lang>("en");

// Donne la langue de la page aux composants client. Les composants serveur
// passent par getTexts() (lib/i18n/server.ts).
export default function LangProvider({
  lang,
  children,
}: {
  lang: Lang;
  children: React.ReactNode;
}) {
  return <LangContext value={lang}>{children}</LangContext>;
}

export const useLang = () => useContext(LangContext);
export const useTexts = () => textsOf(useLang());
