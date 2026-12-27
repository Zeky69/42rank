import { cachedResponses, ftFetch, peekCache, TTL } from "@/lib/ft-api";
import { isHidden } from "@/lib/hidden-users";
import { MIN_QUERY, type FoundUser, type SearchMessage } from "@/lib/search-types";

const MAX_QUERY = 60;
const MAX_RESULTS = 8;
const PAGE_SIZE = 100;

type ApiUser = {
  login: string;
  displayname?: string;
  usual_full_name?: string | null;
  pool_year?: string | null;
  image?: { link?: string | null; versions?: { small?: string | null } | null } | null;
};

type Indexed = FoundUser & { words: string[] };

// Sans accents ni majuscules : « Zoë » se trouve en tapant « zoe ».
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function cleanQuery(raw: string | null): string {
  return fold(raw ?? "").trim().replace(/\s+/g, " ").slice(0, MAX_QUERY);
}

function toIndexed(user: ApiUser): Indexed {
  const name = user.usual_full_name ?? user.displayname ?? user.login;
  return {
    login: user.login,
    name,
    poolYear: user.pool_year ?? null,
    image: user.image?.versions?.small ?? user.image?.link ?? null,
    words: fold(name).split(/[\s-]+/),
  };
}

// 0 = meilleur résultat, null = ne correspond pas.
function rankMatch(user: Indexed, query: string): number | null {
  if (user.login === query) return 0;
  if (user.login.startsWith(query)) return 1;
  const parts = query.split(/[\s-]+/).filter(Boolean);
  if (parts.every((part) => user.words.some((word) => word.startsWith(part)))) return 2;
  return user.login.includes(query) ? 3 : null;
}

// Les pages de classement déjà chargées contiennent login et nom. Chaque page
// n'est préparée qu'une fois, puis oubliée avec elle.
const indexedPages = new WeakMap<object, Indexed[]>();

function indexPage(page: unknown): Indexed[] {
  if (!Array.isArray(page)) return [];
  let users = indexedPages.get(page);
  if (!users) {
    users = page
      .map((row: { user?: ApiUser; login?: string }) => row.user ?? (row as ApiUser))
      .filter((user) => user.login)
      .map(toIndexed);
    indexedPages.set(page, users);
  }
  return users;
}

function select(pages: unknown[], query: string): FoundUser[] {
  const matches = new Map<string, { user: Indexed; score: number }>();
  for (const page of pages) {
    for (const user of indexPage(page)) {
      if (matches.has(user.login)) continue;
      const score = rankMatch(user, query);
      if (score !== null && !isHidden(user.login)) matches.set(user.login, { user, score });
    }
  }
  return [...matches.values()]
    .sort((a, b) => a.score - b.score || a.user.login.localeCompare(b.user.login))
    .slice(0, MAX_RESULTS)
    .map(({ user: { words: _words, ...user } }) => user);
}

// L'API sait chercher un début de login. Pour « prénom nom », on essaie le
// login habituel : l'initiale puis le début du nom.
function loginPrefix(query: string): string | null {
  if (/^[a-z0-9_-]+$/.test(query)) return query;
  const [first, ...rest] = query.split(" ");
  const guess = (first[0] + rest.join("")).slice(0, 6);
  return rest.length > 0 && /^[a-z0-9_-]{2,}$/.test(guess) ? guess : null;
}

const prefixPath = (prefix: string) =>
  `/v2/users?range[login]=${prefix},${prefix}zzzz&sort=login&page[size]=${PAGE_SIZE}`;

// Une réponse incomplète (100 lignes) ne dit rien des préfixes plus longs ;
// une réponse complète évite un appel à chaque lettre ajoutée.
function answeredByCache(prefix: string): boolean {
  if (peekCache(prefixPath(prefix))) return true;
  for (let length = prefix.length - 1; length >= MIN_QUERY; length--) {
    const page = peekCache<unknown[]>(prefixPath(prefix.slice(0, length)));
    if (page && page.length < PAGE_SIZE) return true;
  }
  return false;
}

function searchCache(query: string): FoundUser[] {
  return select(
    [...cachedResponses("/v2/users?range[login]"), ...cachedResponses("/v2/cursus_users")],
    query,
  );
}

// Répond d'abord avec les étudiants déjà connus du serveur, puis avec ceux que
// l'API 42 ajoute.
export async function* searchUsers(
  query: string,
  getToken: () => Promise<string>,
): AsyncGenerator<SearchMessage> {
  const prefix = loginPrefix(query);
  const users = searchCache(query);
  if (!prefix || answeredByCache(prefix)) {
    yield { users, done: true };
    return;
  }
  yield { users, done: false };
  try {
    await ftFetch(prefixPath(prefix), await getToken(), { ttl: TTL.longLived });
    yield { users: searchCache(query), done: true };
  } catch (e) {
    console.error(`[search] ${e instanceof Error ? e.message : String(e)}`);
    yield { users, done: true, error: true };
  }
}
