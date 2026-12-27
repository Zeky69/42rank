import { withClientSecret } from "@/lib/client-secrets.mjs";

// Token "application" (grant client_credentials, scope public).
//
// Depuis fin 2026, l'API 42 limite les tokens *utilisateur* a leur propre
// campus : /v2/cursus_users sans filtre ne renvoie que les etudiants du campus
// de la personne connectee, ce qui cassait le classement global et le rang
// mondial. Le token de l'app, lui, voit tous les campus. On l'utilise donc
// pour toutes les donnees publiques ; la session utilisateur sert seulement a
// savoir qui est connecte.
//
// Un seul token pour tout le serveur, renouvele 10 min avant son expiration.
// Le secret est demande a 42-secrets, qui le renouvelle chaque mois.

const REFRESH_MARGIN_MS = 10 * 60 * 1000;

type TokenResponse = { access_token?: string; expires_in?: number; error?: string };

// Dans globalThis, comme le cache de lib/ft-api.ts : pages et routes API
// partagent le même token, donc la même file de requêtes.
type Shared = {
  cached: { token: string; expires: number } | null;
  inflight: Promise<string> | null;
};
const state: Shared = ((globalThis as typeof globalThis & { ftAppToken?: Shared }).ftAppToken ??= {
  cached: null,
  inflight: null,
});

async function requestAppToken(): Promise<string> {
  const body: TokenResponse = await withClientSecret(async (secret) => {
    const res = await fetch("https://api.intra.42.fr/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: process.env.UID as string,
        client_secret: secret,
      }),
      cache: "no-store",
    });
    const answer = (await res.json().catch(() => ({}))) as TokenResponse;
    return answer.access_token || answer.error ? answer : { error: `HTTP ${res.status}` };
  });
  if (!body.access_token) throw new Error(`42 app token: ${body.error}`);
  state.cached = {
    token: body.access_token,
    expires: Date.now() + (body.expires_in ?? 7200) * 1000,
  };
  return body.access_token;
}

export async function getAppToken(): Promise<string> {
  const { cached } = state;
  if (cached && cached.expires - Date.now() > REFRESH_MARGIN_MS) return cached.token;
  state.inflight ??= requestAppToken().finally(() => {
    state.inflight = null;
  });
  return state.inflight;
}

// Token a utiliser pour lire les donnees publiques : celui de l'app, ou en
// repli celui de l'utilisateur (limite a son campus, mais mieux que rien).
export async function getDataToken(userToken: string): Promise<string> {
  try {
    return await getAppToken();
  } catch (err) {
    console.error(`[app-token] repli sur le token utilisateur : ${(err as Error).message}`);
    return userToken;
  }
}

// Appele quand l'API repond 401 : si c'etait le token de l'app, on l'oublie
// pour en redemander un au prochain appel.
export function invalidateAppToken(token: string): void {
  if (state.cached?.token === token) state.cached = null;
}
