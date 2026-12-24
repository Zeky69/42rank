// Demande à 42-secrets le secret valide de l'application 42. Fichier copié tel quel dans chaque projet,
// l'original est dans le dépôt 42-secrets (client/client-secrets.mjs).
//
// SECRETS_42_URL et SECRETS_42_KEY viennent du .env (écrits par « npm run add »). Sans eux, par exemple
// en local, on utilise SECRET ou CLIENT_SECRET. Si 42-secrets ne répond pas, on garde le dernier secret reçu.
import { promises as fs } from "node:fs";
import path from "node:path";

const cacheFile = () => path.join(process.cwd(), "data", "42-client-secrets.json");

async function ask(route, body, ms) {
  const { SECRETS_42_URL: url, SECRETS_42_KEY: key } = process.env;
  if (!url || !key) return null;
  try {
    const answer = await fetch(url + route, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Bearer ${key}` },
      body: body && JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(ms),
    });
    if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
    const { secrets } = await answer.json();
    await remember(secrets);
    return secrets;
  } catch (error) {
    console.error(`[42-secrets] pas de réponse (${error.message}), dernier secret connu utilisé`);
    return null;
  }
}

async function remembered() {
  try { return JSON.parse(await fs.readFile(cacheFile(), "utf8")); } catch { return []; }
}
async function remember(secrets) {
  try {
    if (JSON.stringify(await remembered()) === JSON.stringify(secrets)) return;
    const temp = `${cacheFile()}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await fs.mkdir(path.dirname(temp), { recursive: true });
    await fs.writeFile(temp, JSON.stringify(secrets), { mode: 0o600 });
    await fs.rename(temp, cacheFile());
  } catch (error) { console.error(`[42-secrets] copie locale impossible : ${error.message}`); }
}

/** @returns {Promise<string[]>} */
async function known() {
  const saved = process.env.SECRETS_42_URL ? await remembered() : [];
  return [...new Set([...saved, process.env.SECRET, process.env.CLIENT_SECRET])].filter(Boolean);
}

/**
 * Lance une demande de token à 42 avec le secret valide. Si 42 le refuse, prévient 42-secrets,
 * qui le renouvelle, puis réessaie : un refus ne consomme pas le code de connexion.
 * @template {{ error?: string }} T
 * @param {(secret: string) => Promise<T>} attempt rend la réponse JSON de /oauth/token
 * @returns {Promise<T | { error: string }>}
 */
export async function withClientSecret(attempt) {
  /** @type {Set<string>} */
  const tried = new Set();
  /** @type {T | { error: string }} */
  let result = { error: "no_client_secret" };
  let secrets = (await ask("/secret", null, 3000)) ?? (await known());
  for (let round = 0; round < 2; round++) {
    for (const secret of secrets) {
      if (tried.has(secret)) continue;
      tried.add(secret);
      result = await attempt(secret);
      if (result.error !== "invalid_client") return result;
    }
    if (round === 0) secrets = (await ask("/refused", { secrets: [...tried] }, 14000)) ?? [];
  }
  return result;
}
