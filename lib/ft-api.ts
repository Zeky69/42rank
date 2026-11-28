import { loadDiskCache, saveDiskCache } from "@/lib/ft-disk-cache";
import { invalidateAppToken } from "@/lib/app-token";

export class TokenExpiredError extends Error {
  constructor() {
    super("Access token expired");
    this.name = "TokenExpiredError";
  }
}

type CacheEntry = { data: unknown; expires: number };

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();
const RATE_LIMIT_MS = 550;

// Per-token priority queue ensuring max ~1.8 req/s, safely under the 42 API
// 2 req/s spam limit. Higher priority slots jump ahead of queued (but not yet
// dispatched) lower-priority ones, so a page's main content isn't stuck behind
// a secondary widget's 20-page scan competing for the same rate limit.
export const Priority = { high: 1, low: 0 } as const;

type QueueEntry = { priority: number; resolve: () => void };
type TokenState = { queue: QueueEntry[]; busy: boolean };
const tokenState = new Map<string, TokenState>();

function processQueue(token: string): void {
  const state = tokenState.get(token);
  if (!state || state.busy || state.queue.length === 0) return;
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
      state = { queue: [], busy: false };
      tokenState.set(token, state);
    }
    state.queue.push({ priority, resolve });
    processQueue(token);
  });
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
    await acquireSlot(accessToken, options.priority ?? Priority.high);
    try {
      const res = await fetch(`https://api.intra.42.fr${path}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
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
        throw new Error(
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
  await acquireSlot(accessToken);
  const res = await fetch(`https://api.intra.42.fr${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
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
