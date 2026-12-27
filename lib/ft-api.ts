import { loadDiskCache, saveDiskCache } from "@/lib/ft-disk-cache";
import { invalidateAppToken } from "@/lib/app-token";

export class TokenExpiredError extends Error {
  constructor() {
    super("Access token expired");
    this.name = "TokenExpiredError";
  }
}

export class FtApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "FtApiError";
  }
}

type CacheEntry = { data: unknown; expires: number };

const RATE_LIMIT_MS = 550;

// Per-token priority queue ensuring max ~1.8 req/s, safely under the 42 API
// 2 req/s spam limit. Higher priority slots jump ahead of queued (but not yet
// dispatched) lower-priority ones, so a page's main content isn't stuck behind
// a secondary widget's 20-page scan competing for the same rate limit.
export const Priority = { high: 1, low: 0 } as const;

type QueueEntry = { priority: number; resolve: () => void };
type TokenState = {
  queue: QueueEntry[];
  busy: boolean;
  // Apres un 429, plus aucune requete ne part avec ce token avant cette date.
  pausedUntil: number;
  pauseTimer: ReturnType<typeof setTimeout> | null;
};

// Next charge ce module une fois pour les pages et une fois pour les routes
// API. Rangé dans globalThis, l'état reste commun : un seul cache, et une seule
// file pour respecter la limite de 42.
type Shared = {
  cache: Map<string, CacheEntry>;
  inflight: Map<string, Promise<unknown>>;
  tokenState: Map<string, TokenState>;
};
const { cache, inflight, tokenState }: Shared = ((
  globalThis as typeof globalThis & { ftApi?: Shared }
).ftApi ??= { cache: new Map(), inflight: new Map(), tokenState: new Map() });

function processQueue(token: string): void {
  const state = tokenState.get(token);
  if (!state || state.busy || state.queue.length === 0) return;
  const wait = state.pausedUntil - Date.now();
  if (wait > 0) {
    if (!state.pauseTimer) {
      state.pauseTimer = setTimeout(() => {
        state.pauseTimer = null;
        processQueue(token);
      }, wait);
    }
    return;
  }
  state.busy = true;
  // Stable-ish: highest priority first; ties keep insertion order.
  state.queue.sort((a, b) => b.priority - a.priority);
  const next = state.queue.shift()!;
  next.resolve();
  setTimeout(() => {
    state.busy = false;
    processQueue(token);
  }, RATE_LIMIT_MS);
}

function acquireSlot(token: string, priority: number = Priority.high): Promise<void> {
  return new Promise((resolve) => {
    let state = tokenState.get(token);
    if (!state) {
      state = { queue: [], busy: false, pausedUntil: 0, pauseTimer: null };
      tokenState.set(token, state);
    }
    state.queue.push({ priority, resolve });
    processQueue(token);
  });
}

// ── 429 (trop de requetes) ───────────────────────────────────────────────────
// Le quota 42 est par application (2 req/s, 1200 req/h pour 42rank). Si on le
// depasse quand meme, on met toute la file en pause le temps indique par 42
// puis on rejoue la requete, au lieu de faire tomber la page en erreur.
const MAX_429_RETRIES = 3;
const MAX_429_WAIT_MS = 10 * 1000;

function pauseQueue(token: string, ms: number): void {
  const state = tokenState.get(token);
  if (state) state.pausedUntil = Math.max(state.pausedUntil, Date.now() + ms);
}

// Delai avant de rejouer, ou null si attendre ne servira a rien a court terme
// (quota horaire epuise, ou 42 demande d'attendre trop longtemps).
function retryDelayFor429(res: Response, attempt: number): number | null {
  if (res.headers.get("x-hourly-ratelimit-remaining") === "0") return null;
  const retryAfter = Number(res.headers.get("retry-after"));
  const ms =
    Number.isFinite(retryAfter) && retryAfter > 0
      ? retryAfter * 1000
      : 1000 * (attempt + 1);
  return ms > MAX_429_WAIT_MS ? null : ms;
}

async function apiGet(
  path: string,
  accessToken: string,
  priority: number = Priority.high,
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    // Les nouveaux essais passent devant les requetes de meme priorite.
    await acquireSlot(accessToken, attempt === 0 ? priority : priority + 0.5);
    const res = await fetch(`https://api.intra.42.fr${path}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.status !== 429 || attempt >= MAX_429_RETRIES) return res;
    const delay = retryDelayFor429(res, attempt);
    if (delay === null) return res;
    await res.arrayBuffer().catch(() => {});
    pauseQueue(accessToken, delay);
    console.warn(`[ft-api] 429 sur ${path}, nouvel essai dans ${delay} ms`);
  }
}

const DEFAULT_TTL = 5 * 60 * 1000;
export const TTL = {
  short: 30 * 1000,
  ranking: 10 * 60 * 1000,
  projects: 30 * 60 * 1000,
  longLived: 60 * 60 * 1000,
  monthly: 30 * 24 * 60 * 60 * 1000,
};

export type FetchOptions = {
  ttl?: number;
  force?: boolean;
  priority?: number;
  // Persiste aussi ce cache sur disque (data/ft-cache), pour survivre aux
  // redemarrages du serveur. A reserver aux donnees a tres longue duree de
  // vie (TTL.monthly) : campus, cursus, etc.
  persist?: boolean;
};

export async function ftFetch<T = unknown>(
  path: string,
  accessToken: string,
  options: FetchOptions = {},
): Promise<T> {
  const ttl = options.ttl ?? DEFAULT_TTL;
  const key = path;
  const now = Date.now();

  if (!options.force) {
    const hit = cache.get(key);
    if (hit && hit.expires > now) return hit.data as T;
    if (options.persist) {
      const disk = loadDiskCache<T>(key);
      if (disk) {
        cache.set(key, disk);
        return disk.data;
      }
    }
  }

  const flying = inflight.get(key);
  if (flying) return flying as Promise<T>;

  const promise = (async () => {
    try {
      const res = await apiGet(path, accessToken, options.priority ?? Priority.high);
      if (!res.ok) {
        if (res.status === 401) {
          invalidateAppToken(accessToken);
          throw new TokenExpiredError();
        }
        const body = await res.text();
        const stale = cache.get(key);
        if (stale) {
          return stale.data as T;
        }
        throw new FtApiError(
          res.status,
          `42 API ${res.status} ${path} — ${body.slice(0, 200)}`,
        );
      }
      const data = (await res.json()) as T;
      const expires = Date.now() + ttl;
      cache.set(key, { data, expires });
      if (options.persist) saveDiskCache(key, data, expires);
      return data;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, promise);
  return promise as Promise<T>;
}

// Lit le cache sans jamais appeler l'API : la recherche s'en sert pour répondre
// tout de suite avec ce que le serveur connaît déjà.
export function peekCache<T>(path: string): T | null {
  const hit = cache.get(path);
  return hit && hit.expires > Date.now() ? (hit.data as T) : null;
}

// Même expirées, ces réponses restent utiles : un login et un nom ne changent pas.
export function cachedResponses(prefix: string): unknown[] {
  const found: unknown[] = [];
  for (const [key, entry] of cache) {
    if (key.startsWith(prefix)) found.push(entry.data);
  }
  return found;
}

export function cacheStats() {
  let live = 0;
  const now = Date.now();
  for (const entry of cache.values()) {
    if (entry.expires > now) live++;
  }
  return { total: cache.size, live, inflight: inflight.size };
}

export function cacheInvalidate(prefix?: string) {
  if (!prefix) {
    cache.clear();
    return;
  }
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
}

// ── XP / Progression ─────────────────────────────────────────────────────────

export type XpEvent = { created_at: string; experience: number };
export type LevelPoint = { date: string; level: number };

export function xpToLevel(xp: number): number {
  return (Math.sqrt(84 * xp + 3025) - 55) / 42;
}

export function computeLevelPoints(events: XpEvent[]): LevelPoint[] {
  let cumXp = 0;
  return events.map((e) => {
    cumXp += e.experience;
    return { date: e.created_at, level: parseFloat(xpToLevel(cumXp).toFixed(4)) };
  });
}

export function getXpCache(userId: number, cursusId: number): XpEvent[] | null {
  const key = `xp:${userId}:${cursusId}`;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.data as XpEvent[];
  return null;
}

export function setXpCache(userId: number, cursusId: number, events: XpEvent[]): void {
  cache.set(`xp:${userId}:${cursusId}`, {
    data: events,
    expires: Date.now() + TTL.projects,
  });
}

export async function fetchExperiencePage(
  userId: number,
  cursusId: number,
  page: number,
  accessToken: string,
): Promise<{ events: XpEvent[]; total: number }> {
  const path = `/v2/users/${userId}/experiences?filter[cursus_id]=${cursusId}&sort=created_at&page[size]=100&page[number]=${page}`;
  const res = await apiGet(path, accessToken);
  if (!res.ok) {
    if (res.status === 401) {
      invalidateAppToken(accessToken);
      throw new TokenExpiredError();
    }
    const body = await res.text();
    throw new Error(`42 API ${res.status} ${path} — ${body.slice(0, 200)}`);
  }
  const total = parseInt(res.headers.get("X-Total") ?? "0", 10);
  const events = (await res.json()) as XpEvent[];
  cache.set(path, { data: events, expires: Date.now() + TTL.projects });
  return { events, total };
}
