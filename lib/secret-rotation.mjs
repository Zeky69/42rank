// Rotation automatique du client secret de l'application OAuth 42.
//
// L'API 42 ne renvoie jamais la valeur du secret : elle donne seulement sa
// date d'expiration (`secret_valid_until`). Le prochain secret n'est visible
// que sur https://profile.intra.42.fr/oauth/applications/<id>, derriere la
// connexion intra. Ce module :
//   1. verifie l'expiration du SECRET courant via l'API (client_credentials) ;
//   2. a moins de 48 h de l'expiration (ou si le SECRET est deja refuse),
//      ouvre la page de l'app en reutilisant le cookie de session sauvegarde,
//      et se reconnecte avec FT_INTRA_LOGIN / FT_INTRA_PASSWORD si besoin ;
//   3. lit le "Next secret", le valide aupres de l'API, puis l'ecrit dans le
//      .env et dans process.env (pas besoin de redemarrer PM2).
//
// Sans dependance : fetch natif + mini cookie jar. Fichier .mjs pour pouvoir
// etre importe a la fois par Next (instrumentation.ts) et par le script CLI.

import { promises as fs } from "node:fs";
import path from "node:path";

const API = "https://api.intra.42.fr";
const INTRA = "https://profile.intra.42.fr";
const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const HOUR = 60 * 60 * 1000;
const RETRY_AFTER_FAILURE_MS = HOUR;
const STARTUP_DELAY_MS = 30 * 1000;
const RETRY_DELAYS_MS = [0, 60 * 1000, 5 * 60 * 1000, 15 * 60 * 1000];
const LOCK_STALE_MS = 30 * 60 * 1000;
const SECRET_RE = /^s-[a-z0-9]+-[0-9a-f]{32,}$/i;

function log(...args) {
  console.log("[secret-rotation]", ...args);
}

function mask(secret) {
  if (!secret) return "(vide)";
  return `${secret.slice(0, 12)}…${secret.slice(-4)}`;
}

function iso(ms) {
  return ms ? new Date(ms).toISOString() : "inconnue";
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class LoginRefusedError extends Error {
  constructor(message) {
    super(message);
    this.name = "LoginRefusedError";
  }
}

// ---------------------------------------------------------------------------
// .env
// ---------------------------------------------------------------------------

const ENV_LINE_RE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/;

export function parseEnv(text) {
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(ENV_LINE_RE);
    if (!m) continue;
    let value = m[2].trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    map.set(m[1], value);
  }
  return map;
}

async function readText(file) {
  try {
    return await fs.readFile(file, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return "";
    throw err;
  }
}

async function writeAtomic(file, content, fallbackMode = 0o600) {
  let mode = fallbackMode;
  try {
    mode = (await fs.stat(file)).mode & 0o777;
  } catch {}
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, content, { mode });
  await fs.rename(tmp, file);
}

// updates : { CLE: "valeur" } pour ecrire, { CLE: null } pour supprimer.
export async function updateEnvFile(file, updates) {
  const text = await readText(file);
  const pending = new Map(Object.entries(updates));
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(ENV_LINE_RE);
    if (m && pending.has(m[1])) {
      const value = pending.get(m[1]);
      pending.delete(m[1]);
      if (value !== null && value !== undefined) out.push(`${m[1]}=${value}`);
      continue;
    }
    out.push(line);
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  for (const [key, value] of pending) {
    if (value !== null && value !== undefined) out.push(`${key}=${value}`);
  }
  await writeAtomic(file, out.join("\n") + "\n");
}

function readConfig(fileEnv) {
  const root = process.env.SECRET_ROTATION_ROOT || process.cwd();
  // Le .env fait foi (il peut avoir ete mis a jour depuis le demarrage),
  // process.env sert de repli.
  const get = (k) => fileEnv?.get(k) || process.env[k] || undefined;
  const leadHours = Number(get("SECRET_ROTATION_LEAD_HOURS") ?? 48);
  return {
    root,
    get,
    sessionFile: path.join(root, "data", "42-intra-session.json"),
    lockFile: path.join(root, "data", "42-secret-rotation.lock"),
    appId: get("FT_APP_ID") || "73780",
    login: get("FT_INTRA_LOGIN"),
    password: get("FT_INTRA_PASSWORD"),
    leadMs: (Number.isFinite(leadHours) && leadHours > 0 ? leadHours : 48) * HOUR,
  };
}

export function envFilePath() {
  return (
    process.env.SECRET_ROTATION_ENV_FILE ||
    path.join(process.env.SECRET_ROTATION_ROOT || process.cwd(), ".env")
  );
}

async function loadFileEnv() {
  return parseEnv(await readText(envFilePath()));
}

// Secrets a essayer pour l'echange OAuth, lus a chaud depuis le .env : si la
// rotation a eu lieu entre-temps, on utilise tout de suite le nouveau.
export async function getClientSecrets() {
  let fileEnv;
  try {
    fileEnv = await loadFileEnv();
  } catch {}
  const pick = (k) => fileEnv?.get(k) || process.env[k];
  const secrets = [pick("SECRET"), pick("SECRET_NEXT")].filter(Boolean);
  return [...new Set(secrets)];
}

// ---------------------------------------------------------------------------
// API 42
// ---------------------------------------------------------------------------

// { ok: true, validUntil } si le secret est accepte,
// { ok: false } si 42 le refuse (invalid_client). Leve sur erreur reseau / 5xx.
export async function checkSecret(uid, secret) {
  const res = await fetch(`${API}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: uid,
      client_secret: secret,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok && body.access_token) {
    return {
      ok: true,
      validUntil: body.secret_valid_until ? body.secret_valid_until * 1000 : null,
    };
  }
  if (res.status === 401 || body.error === "invalid_client") return { ok: false };
  throw new Error(`42 /oauth/token ${res.status} ${body.error ?? ""}`.trim());
}

// ---------------------------------------------------------------------------
// Cookie jar minimal (persiste sur disque pour reutiliser la session)
// ---------------------------------------------------------------------------

function domainMatches(host, domain) {
  return host === domain || host.endsWith(`.${domain}`);
}

function pathMatches(reqPath, cookiePath) {
  if (cookiePath === "/" || reqPath === cookiePath) return true;
  const prefix = cookiePath.endsWith("/") ? cookiePath : `${cookiePath}/`;
  return reqPath.startsWith(prefix);
}

class CookieJar {
  constructor(cookies = []) {
    this.cookies = cookies;
  }

  store(setCookies, url) {
    const u = new URL(url);
    for (const header of setCookies) {
      const [pair, ...attrs] = header.split(";");
      const eq = pair.indexOf("=");
      if (eq < 1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      let domain = u.hostname;
      let hostOnly = true;
      let cookiePath = "/";
      let expires = null;
      let maxAge = null;
      for (const attr of attrs) {
        const i = attr.indexOf("=");
        const key = (i === -1 ? attr : attr.slice(0, i)).trim().toLowerCase();
        const val = i === -1 ? "" : attr.slice(i + 1).trim();
        if (key === "domain" && val) {
          domain = val.replace(/^\./, "").toLowerCase();
          hostOnly = false;
        } else if (key === "path" && val.startsWith("/")) {
          cookiePath = val;
        } else if (key === "max-age") {
          const n = Number(val);
          if (Number.isFinite(n)) maxAge = Date.now() + n * 1000;
        } else if (key === "expires") {
          const t = Date.parse(val);
          if (!Number.isNaN(t)) expires = t;
        }
      }
      if (maxAge !== null) expires = maxAge;
      if (!hostOnly && !domainMatches(u.hostname, domain)) continue;
      this.cookies = this.cookies.filter(
        (c) => !(c.name === name && c.domain === domain && c.path === cookiePath),
      );
      if (expires !== null && expires <= Date.now()) continue; // suppression
      this.cookies.push({ name, value, domain, hostOnly, path: cookiePath, expires });
    }
  }

  header(url) {
    const u = new URL(url);
    const now = Date.now();
    this.cookies = this.cookies.filter((c) => c.expires === null || c.expires > now);
    return this.cookies
      .filter((c) =>
        c.hostOnly ? u.hostname === c.domain : domainMatches(u.hostname, c.domain),
      )
      .filter((c) => pathMatches(u.pathname, c.path))
      .map((c) => `${c.name}=${c.value}`)
      .join("; ");
  }
}

async function loadJar(file) {
  try {
    const data = JSON.parse(await readText(file) || "[]");
    return new CookieJar(Array.isArray(data) ? data : []);
  } catch {
    return new CookieJar();
  }
}

async function saveJar(file, jar) {
  await writeAtomic(file, JSON.stringify(jar.cookies, null, 1), 0o600);
}

function getSetCookies(res) {
  if (typeof res.headers.getSetCookie === "function") return res.headers.getSetCookie();
  const raw = res.headers.get("set-cookie");
  return raw ? raw.split(/,(?=\s*[^;,=\s]+=)/) : [];
}

// fetch avec suivi manuel des redirections pour capter les cookies a chaque saut.
async function browse(jar, url, init = {}) {
  let current = url;
  let method = init.method || "GET";
  let body = init.body;
  let extra = init.headers || {};
  for (let hop = 0; hop < 20; hop++) {
    const headers = {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
      ...extra,
    };
    const cookie = jar.header(current);
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(current, { method, body, headers, redirect: "manual" });
    jar.store(getSetCookies(res), current);
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      await res.arrayBuffer().catch(() => {});
      current = new URL(location, current).toString();
      if (res.status !== 307 && res.status !== 308) {
        method = "GET";
        body = undefined;
        extra = {};
      }
      continue;
    }
    return { url: current, status: res.status, html: await res.text() };
  }
  throw new Error(`trop de redirections depuis ${url}`);
}

// ---------------------------------------------------------------------------
// Parsing des pages intra / Keycloak
// ---------------------------------------------------------------------------

function decodeHtml(s) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function stripTags(s) {
  return decodeHtml(s.replace(/<[^>]*>?/g, " ")).replace(/\s+/g, " ").trim();
}

// On ne depend pas de la mise en page exacte : on repere toutes les valeurs
// qui ressemblent a un secret, puis on devine leur role (courant / next) par
// l'attribut data-copy voisin ou le dernier <h4> qui les precede. De toute
// facon chaque candidat est ensuite valide aupres de l'API.
const SECRET_SCAN_RE = /\bs-[a-z0-9]+-[0-9a-f]{32,}\b/gi;

export function parseAppPage(html) {
  if (!html.includes("client-credentials")) return null;
  let secret = null;
  let nextSecret = null;
  const all = [];
  for (const m of html.matchAll(SECRET_SCAN_RE)) {
    const value = m[0];
    if (!SECRET_RE.test(value)) continue;
    if (!all.includes(value)) all.push(value);

    let role = null;
    const after = html.slice(m.index, m.index + 400);
    const copy = after.match(/data-copy="\[data-app-([a-z_-]+?)-\d+\]"/i);
    if (copy && after.indexOf(copy[0]) < after.indexOf(">") + 1) {
      role = /next/i.test(copy[1]) ? "next" : /secret/i.test(copy[1]) ? "secret" : null;
    }
    if (!role) {
      const before = html.slice(Math.max(0, m.index - 4000), m.index);
      const h4 = before.lastIndexOf("<h4");
      const heading = h4 === -1 ? "" : stripTags(before.slice(h4).split(/<\/h4>/i)[0]);
      role = /next/i.test(heading) ? "next" : /secret/i.test(heading) ? "secret" : null;
    }
    if (role === "next" && !nextSecret) nextSecret = value;
    if (role === "secret" && !secret) secret = value;
  }
  const csrf = html.match(/<meta[^>]*name="csrf-token"[^>]*content="([^"]+)"/i);
  const generate = html.match(/href="(\/user_applications\/\d+\/generate_next_secret)"/);
  return {
    secret,
    nextSecret,
    all,
    csrfToken: csrf ? decodeHtml(csrf[1]) : null,
    generatePath: generate ? generate[1] : null,
  };
}

// Resume sans aucun secret, pour comprendre une page qu'on n'arrive pas a lire.
function describePage(page) {
  const html = page.html;
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const headings = [...html.matchAll(/<h4[^>]*>([\s\S]*?)<\/h4>/gi)]
    .map((m) => stripTags(m[1]))
    .slice(0, 10);
  return JSON.stringify({
    url: page.url,
    status: page.status,
    title: title ? stripTags(title[1]) : null,
    h4: headings,
    credentialDivs: (html.match(/class="[^"]*\bcredential\b/g) || []).length,
    clipboard: html.includes("data-clipboard-text"),
    secretLike: (html.match(SECRET_SCAN_RE) || []).length,
    bytes: html.length,
  });
}

async function dumpPage(cfg, page) {
  if (cfg.get("SECRET_ROTATION_DUMP") !== "1") return;
  const file = path.join(cfg.root, "data", "42-intra-app-page.html");
  await writeAtomic(file, page.html, 0o600);
  log(`page brute sauvee dans ${file} (contient les secrets, ne pas partager)`);
}

function parseLoginForm(html) {
  const form = html.match(/<form[^>]*id="kc-form-login"[^>]*>/i);
  if (!form) return null;
  const action = form[0].match(/action="([^"]+)"/i);
  return action ? decodeHtml(action[1]) : null;
}

function parseLoginError(html) {
  const m =
    html.match(/id="input-error"[^>]*>([\s\S]*?)<\//i) ||
    html.match(/class="[^"]*kc-feedback-text[^"]*"[^>]*>([\s\S]*?)<\//i);
  return m ? decodeHtml(m[1]).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() : null;
}

// ---------------------------------------------------------------------------
// Session intra : cookie d'abord, login ensuite
// ---------------------------------------------------------------------------

async function openAppPage(cfg) {
  const appUrl = `${INTRA}/oauth/applications/${cfg.appId}`;
  const jar = await loadJar(cfg.sessionFile);

  let page = await browse(jar, appUrl);
  let parsed = parseAppPage(page.html);
  if (parsed) {
    log("session intra reutilisee (cookie)");
    await saveJar(cfg.sessionFile, jar);
    await dumpPage(cfg, page);
    return { jar, parsed, appUrl, page };
  }

  const action = parseLoginForm(page.html);
  if (!action) {
    throw new Error(`page intra inattendue (${page.status} ${page.url})`);
  }
  if (!cfg.login || !cfg.password) {
    throw new LoginRefusedError(
      "session intra expiree et FT_INTRA_LOGIN / FT_INTRA_PASSWORD absents du .env",
    );
  }

  log("session intra expiree, reconnexion...");
  page = await browse(jar, action, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Origin: new URL(action).origin,
      Referer: page.url,
    },
    body: new URLSearchParams({
      username: cfg.login,
      password: cfg.password,
      rememberMe: "on",
      credentialId: "",
    }).toString(),
  });
  if (parseLoginForm(page.html)) {
    // Identifiants refuses : on ne boucle pas (risque de blocage du compte).
    throw new LoginRefusedError(
      `connexion intra refusee : ${parseLoginError(page.html) ?? "raison inconnue"}`,
    );
  }

  page = await browse(jar, appUrl);
  parsed = parseAppPage(page.html);
  if (!parsed) {
    throw new Error(`connecte, mais page de l'app illisible (${page.status} ${page.url})`);
  }
  log("reconnexion intra reussie, cookie sauvegarde");
  await saveJar(cfg.sessionFile, jar);
  await dumpPage(cfg, page);
  return { jar, parsed, appUrl, page };
}

async function withRetries(fn) {
  let lastError;
  for (const delay of RETRY_DELAYS_MS) {
    if (delay) {
      log(`nouvel essai dans ${Math.round(delay / 1000)} s`);
      await sleep(delay);
    }
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      log(`echec : ${err.message}`);
      if (err instanceof LoginRefusedError) break;
    }
  }
  throw lastError;
}

async function generateNextSecret(cfg, jar, parsed, appUrl) {
  if (!parsed.generatePath || !parsed.csrfToken) return false;
  log("aucun next secret sur l'intra, generation demandee");
  await browse(jar, `${INTRA}${parsed.generatePath}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "X-CSRF-Token": parsed.csrfToken,
      Origin: INTRA,
      Referer: appUrl,
    },
    body: new URLSearchParams({
      _method: "patch",
      authenticity_token: parsed.csrfToken,
    }).toString(),
  });
  return true;
}

async function withLock(file, fn) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  let handle;
  try {
    handle = await fs.open(file, "wx");
  } catch (err) {
    if (err.code !== "EEXIST") throw err;
    const age = Date.now() - (await fs.stat(file)).mtimeMs;
    if (age < LOCK_STALE_MS) {
      log("rotation deja en cours ailleurs, on passe");
      return { action: "locked" };
    }
    await fs.rm(file, { force: true });
    handle = await fs.open(file, "wx");
  }
  try {
    await handle.writeFile(String(process.pid));
    return await fn();
  } finally {
    await handle.close().catch(() => {});
    await fs.rm(file, { force: true }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Rotation
// ---------------------------------------------------------------------------

async function saveSecrets(updates, dryRun) {
  if (dryRun) {
    log("[dry-run] .env non modifie");
    return;
  }
  await updateEnvFile(envFilePath(), updates);
  for (const [key, value] of Object.entries(updates)) {
    if (value === null) delete process.env[key];
    else process.env[key] = value;
  }
}

/**
 * @param {{ force?: boolean, dryRun?: boolean }} [options]
 * force  : va sur l'intra meme si l'expiration est lointaine.
 * dryRun : n'ecrit rien et ne genere pas de secret.
 */
export async function runSecretRotation({ force = false, dryRun = false } = {}) {
  const cfg = readConfig(await loadFileEnv());
  const uid = cfg.get("UID");
  if (!uid) throw new Error("UID absent du .env");
  let current = cfg.get("SECRET");
  const staged = cfg.get("SECRET_NEXT");

  let status = current ? await checkSecret(uid, current) : { ok: false };

  // SECRET refuse mais SECRET_NEXT deja en attente et valide : on le promeut.
  if (!status.ok && staged) {
    const s = await checkSecret(uid, staged);
    if (s.ok) {
      log(`SECRET_NEXT ${mask(staged)} accepte, promu en SECRET`);
      await saveSecrets({ SECRET: staged, SECRET_NEXT: null }, dryRun);
      current = staged;
      status = s;
    }
  }

  const remaining = status.ok && status.validUntil ? status.validUntil - Date.now() : null;
  if (status.ok && !force) {
    if (remaining === null) {
      log("42 ne renvoie pas secret_valid_until, rien a faire");
      return { action: "none" };
    }
    if (remaining > cfg.leadMs) {
      return { action: "none", validUntil: iso(status.validUntil) };
    }
    if (staged && staged !== current) {
      // Le next secret est deja sauvegarde, la promotion se fera a l'expiration.
      return { action: "staged", validUntil: iso(status.validUntil) };
    }
  }

  log(
    status.ok
      ? `SECRET ${mask(current)} expire le ${iso(status.validUntil)}, recuperation du suivant`
      : `SECRET ${mask(current)} refuse par 42, recuperation depuis l'intra`,
  );

  return withLock(cfg.lockFile, async () => {
    let { jar, parsed, appUrl, page } = await withRetries(() => openAppPage(cfg));

    const inWindow = !status.ok || (remaining !== null && remaining <= cfg.leadMs);
    const onlyCurrent = parsed.all.length > 0 && parsed.all.every((s) => s === current);
    if (onlyCurrent && inWindow && !dryRun) {
      if (await generateNextSecret(cfg, jar, parsed, appUrl)) {
        ({ jar, parsed, appUrl, page } = await withRetries(() => openAppPage(cfg)));
      }
    }

    log(
      `intra : secret ${mask(parsed.secret)}, next ${mask(parsed.nextSecret)}, ` +
        `${parsed.all.length} valeur(s) trouvee(s)`,
    );
    if (parsed.all.length === 0) {
      throw new Error(
        `page de l'app lue mais aucun secret dedans ; diagnostic : ${describePage(page)}`,
      );
    }

    // Pendant la fenetre de recouvrement, 42 accepte le secret courant ET le
    // suivant, avec le meme secret_valid_until. Si on utilise deja le next, il
    // ne faut surtout pas "tourner" : on reviendrait a celui qui va expirer.
    if (status.ok && parsed.nextSecret === current) {
      log("SECRET est deja le next secret de l'intra, rien a changer");
      return { action: "none", validUntil: iso(status.validUntil) };
    }

    const candidates = [
      ...new Set([parsed.nextSecret, parsed.secret, ...parsed.all]),
    ].filter((s) => s && s !== current);
    let best = null;
    for (const candidate of candidates) {
      const s = await checkSecret(uid, candidate);
      // Tant que le SECRET courant marche, on ne le quitte que pour le next
      // identifie comme tel ou pour un secret valide plus longtemps.
      const better =
        !status.ok ||
        candidate === parsed.nextSecret ||
        (s.validUntil ?? 0) > (status.validUntil ?? 0);
      if (s.ok && better && (!best || (s.validUntil ?? 0) > (best.validUntil ?? 0))) {
        best = { secret: candidate, validUntil: s.validUntil };
      }
    }

    if (best) {
      await saveSecrets({ SECRET: best.secret, SECRET_NEXT: null }, dryRun);
      log(`SECRET remplace par ${mask(best.secret)} (valide jusqu'au ${iso(best.validUntil)})`);
      return { action: dryRun ? "would-rotate" : "rotated", validUntil: iso(best.validUntil) };
    }

    const stageable =
      parsed.nextSecret && parsed.nextSecret !== current
        ? parsed.nextSecret
        : status.ok
          ? candidates[0]
          : null;
    if (stageable) {
      // Pas encore accepte par l'API : on le garde en reserve, l'app
      // l'essaiera en repli et le prochain passage le promouvra.
      await saveSecrets({ SECRET_NEXT: stageable }, dryRun);
      log(`next secret ${mask(stageable)} pas encore actif, sauve en SECRET_NEXT`);
      return { action: "staged" };
    }

    if (status.ok) {
      log("rien de nouveau sur l'intra pour l'instant");
      return { action: "none", validUntil: iso(status.validUntil) };
    }
    throw new Error("aucun secret valide trouve sur l'intra");
  });
}

// ---------------------------------------------------------------------------
// Planificateur (production uniquement, lance depuis instrumentation.ts)
// ---------------------------------------------------------------------------

// Next peut charger ce module plusieurs fois (instrumentation, pages, routes) :
// l'etat est partage via globalThis pour n'avoir qu'une rotation a la fois.
const state = (globalThis[Symbol.for("42rank.secret-rotation")] ??= {
  started: false,
  running: false,
  lastTrigger: 0,
});

// Delai jusqu'au prochain minuit (heure locale du serveur).
export function msUntilNextMidnight(now = new Date()) {
  const next = new Date(now);
  next.setHours(24, 0, 0, 0);
  return next.getTime() - now.getTime();
}

// Une verification au demarrage, puis une par jour a minuit. En cas d'echec,
// on reessaie toutes les heures jusqu'a ce que ca passe (sans depasser minuit).
export function startSecretRotationScheduler() {
  if (state.started) return;
  state.started = true;
  log("planificateur actif (au demarrage puis chaque jour a minuit)");

  const schedule = (ms) => {
    setTimeout(tick, ms).unref?.();
  };

  let first = true;
  const tick = async () => {
    let ok = false;
    if (!state.running) {
      state.running = true;
      try {
        const result = await runSecretRotation();
        ok = true;
        if (first && result.action === "none" && result.validUntil) {
          log(`SECRET valide jusqu'au ${result.validUntil}`);
        }
        first = false;
      } catch (err) {
        log(`rotation en echec : ${err.message}`);
      } finally {
        state.running = false;
      }
    }
    const untilMidnight = msUntilNextMidnight();
    const delay = ok ? untilMidnight : Math.min(RETRY_AFTER_FAILURE_MS, untilMidnight);
    log(`prochaine verification le ${new Date(Date.now() + delay).toLocaleString("fr-FR")}`);
    schedule(delay);
  };

  schedule(STARTUP_DELAY_MS);
}

// Appele quand 42 refuse SECRET pendant une requete (callback OAuth ou token de
// l'app) : on repare le .env tout de suite, sans attendre minuit. Au plus une
// fois par heure, pour ne pas enchainer les connexions a l'intra si ca echoue.
export function triggerSecretRotation() {
  if (process.env.NODE_ENV !== "production") return;
  if (process.env.SECRET_ROTATION === "off") return;
  if (state.running || Date.now() - state.lastTrigger < RETRY_AFTER_FAILURE_MS) return;
  state.running = true;
  state.lastTrigger = Date.now();
  log("SECRET refuse par 42 pendant une requete, rotation immediate");
  runSecretRotation()
    .catch((err) => log(`rotation en echec : ${err.message}`))
    .finally(() => {
      state.running = false;
    });
}
