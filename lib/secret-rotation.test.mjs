// Tests de la rotation du secret 42, avec l'API et l'intra simulees.
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { parseEnv, runSecretRotation, triggerSecretRotation } from "./secret-rotation.mjs";

const OLD = `s-test-${"a".repeat(64)}`;
const NEW = `s-test-${"b".repeat(64)}`;
const HOUR = 3600 * 1000;
const KEYS = ["UID", "SECRET", "SECRET_NEXT", "NODE_ENV", "SECRET_ROTATION", "SECRET_ROTATION_ROOT"];

const realFetch = globalThis.fetch;
let savedEnv;
let root;
let intra; // { secret, next, labels }
let valid; // secret -> date d'expiration (ms)
let intraVisits;

function appPage() {
  const block = (title, value) => (value ? `<h4>${title}</h4><span>${value}</span>` : "");
  const [a, b] = intra.labels === false ? ["Cle A", "Cle B"] : ["Secret", "Next secret"];
  return `<div class="client-credentials">${block(a, intra.secret)}${block(b, intra.next)}</div>`;
}

const setEnv = (vars) =>
  fs.writeFile(
    path.join(root, ".env"),
    Object.entries({ UID: "u-test", ...vars }).map(([k, v]) => `${k}=${v}\n`).join(""),
  );
const readEnv = async () => parseEnv(await fs.readFile(path.join(root, ".env"), "utf8"));

beforeEach(async () => {
  savedEnv = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) delete process.env[k];
  root = await fs.mkdtemp(path.join(os.tmpdir(), "42rank-rotation-"));
  process.env.SECRET_ROTATION_ROOT = root;
  intraVisits = 0;
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith("/oauth/token")) {
      const validUntil = valid.get(init.body.get("client_secret"));
      return validUntil
        ? Response.json({ access_token: "t", secret_valid_until: validUntil / 1000 })
        : Response.json({ error: "invalid_client" }, { status: 401 });
    }
    intraVisits++;
    return new Response(appPage());
  };
});

afterEach(async () => {
  globalThis.fetch = realFetch;
  for (const k of KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  await fs.rm(root, { recursive: true, force: true });
});

// Avant l'expiration, 42 accepte les deux secrets avec la meme date.
function overlap(labels = true) {
  const until = Date.now() + 10 * HOUR;
  intra = { secret: OLD, next: NEW, labels };
  valid = new Map([[OLD, until], [NEW, until]]);
}

test("passe au next secret puis n'en bouge plus aux passages suivants", async () => {
  overlap();
  await setEnv({ SECRET: OLD });
  assert.equal((await runSecretRotation()).action, "rotated");
  assert.equal((await readEnv()).get("SECRET"), NEW);

  for (let i = 0; i < 3; i++) {
    assert.equal((await runSecretRotation()).action, "none");
    const env = await readEnv();
    assert.equal(env.get("SECRET"), NEW);
    assert.equal(env.get("SECRET_NEXT"), undefined);
  }
});

test("roles illisibles sur l'intra : garde les deux secrets", async () => {
  overlap(false);
  await setEnv({ SECRET: NEW });
  assert.equal((await runSecretRotation()).action, "staged");
  const env = await readEnv();
  assert.equal(env.get("SECRET"), NEW);
  assert.equal(env.get("SECRET_NEXT"), OLD);
});

test("un refus pendant une requete lance une seule rotation par heure", async () => {
  intra = { secret: NEW, next: null };
  valid = new Map([[NEW, Date.now() + 28 * 24 * HOUR]]);
  await setEnv({ SECRET: OLD });

  triggerSecretRotation(); // hors production : ignore
  process.env.NODE_ENV = "production";
  process.env.SECRET_ROTATION = "off";
  triggerSecretRotation(); // desactivee : ignore
  assert.equal((await readEnv()).get("SECRET"), OLD);

  delete process.env.SECRET_ROTATION;
  triggerSecretRotation();
  for (let i = 0; i < 100 && (await readEnv()).get("SECRET") !== NEW; i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.equal((await readEnv()).get("SECRET"), NEW);

  await new Promise((r) => setTimeout(r, 50));
  triggerSecretRotation();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(intraVisits, 1);
});
