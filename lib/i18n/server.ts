import { cookies, headers } from "next/headers";
import { LANG_COOKIE, isLang, pickLang, textsOf, type Lang } from "./index";

// Le choix fait dans la barre du haut d'abord, la langue du navigateur ensuite.
export async function getLang(): Promise<Lang> {
  const chosen = (await cookies()).get(LANG_COOKIE)?.value;
  if (isLang(chosen)) return chosen;
  return pickLang((await headers()).get("accept-language"));
}

export async function getTexts() {
  return textsOf(await getLang());
}
