import { getClientSecrets, triggerSecretRotation } from "@/lib/secret-rotation.mjs";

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
// Les secrets sont relus depuis le .env, donc la rotation auto est suivie.

const REFRESH_MARGIN_MS = 10 * 60 * 1000;

let cached: { token: string; expires: number } | null = null;
let inflight: Promise<string> | null = null;

async function requestAppToken(): Promise<string> {
  const secrets = await getClientSecrets();
  let lastError = "no_client_secret";
  for (const secret of secrets) {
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
    const body = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
    };
    if (body.access_token) {
      cached = {
        token: body.access_token,
        expires: Date.now() + (body.expires_in ?? 7200) * 1000,
      };
      return body.access_token;
    }
    lastError = body.error ?? `HTTP ${res.status}`;
    if (body.error !== "invalid_client") break;
    triggerSecretRotation();
  }
  throw new Error(`42 app token: ${lastError}`);
}

export async function getAppToken(): Promise<string> {
  if (cached && cached.expires - Date.now() > REFRESH_MARGIN_MS) return cached.token;
  if (!inflight) {
    inflight = requestAppToken().finally(() => {
      inflight = null;
    });
  }
  return inflight;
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
  if (cached?.token === token) cached = null;
}
