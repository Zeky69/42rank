import fr, { type Dict } from "./fr";
import en from "./en";
import es from "./es";
import pt from "./pt";
import de from "./de";
import it from "./it";
import tr from "./tr";

export type { Dict };

const TEXTS = { fr, en, es, pt, de, it, tr } satisfies Record<string, Dict>;

export type Lang = keyof typeof TEXTS;
export const LANGS = Object.keys(TEXTS) as Lang[];
export const LANG_COOKIE = "lang";

export const textsOf = (lang: Lang): Dict => TEXTS[lang];

export function isLang(value: unknown): value is Lang {
  return typeof value === "string" && Object.hasOwn(TEXTS, value);
}

// Première langue du navigateur que l'on parle ; l'anglais sinon.
export function pickLang(acceptLanguage: string | null): Lang {
  const wanted = (acceptLanguage ?? "")
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().toLowerCase().split(";");
      const q = params.find((p) => p.trim().startsWith("q="));
      return { lang: tag.split("-")[0], q: q ? Number(q.trim().slice(2)) : 1 };
    })
    .filter(({ q }) => q > 0)
    .sort((a, b) => b.q - a.q);
  return wanted.map(({ lang }) => lang).find(isLang) ?? "en";
}

// Le texte français place une espace avant « % », le turc met le signe devant.
export function percent(t: Dict, ratio: number): string {
  return new Intl.NumberFormat(t.locale, {
    style: "percent",
    maximumFractionDigits: 0,
  }).format(ratio);
}
