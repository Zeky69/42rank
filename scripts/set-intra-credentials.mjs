#!/usr/bin/env node
// Enregistre FT_INTRA_LOGIN / FT_INTRA_PASSWORD dans le .env, de facon
// interactive (mot de passe masque), puis propose de tester la connexion.
//   npm run set-intra-credentials
import { promises as fs } from "node:fs";
import path from "node:path";
import readline from "node:readline";
import {
  envFilePath,
  parseEnv,
  runSecretRotation,
  updateEnvFile,
} from "../lib/secret-rotation.mjs";

const interactive = Boolean(process.stdin.isTTY);
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: interactive,
});

// Masque la saisie du mot de passe : on coupe l'echo apres l'affichage du prompt.
let muted = false;
if (interactive) {
  rl._writeToOutput = (s) => {
    if (!muted) rl.output.write(s);
  };
}

// File de lignes : marche aussi bien au clavier qu'avec une entree pipee.
const pending = [];
let waiter = null;
rl.on("line", (line) => {
  if (waiter) {
    const w = waiter;
    waiter = null;
    w(line);
  } else pending.push(line);
});
rl.on("close", () => {
  if (waiter) {
    const w = waiter;
    waiter = null;
    w("");
  }
});

async function ask(question, { hidden = false } = {}) {
  muted = false;
  process.stdout.write(question);
  muted = hidden && interactive;
  const answer = pending.length
    ? pending.shift()
    : await new Promise((resolve) => {
        waiter = resolve;
      });
  if (muted) {
    muted = false;
    process.stdout.write("\n");
  }
  return answer.trim();
}

const file = envFilePath();
let current = new Map();
try {
  current = parseEnv(await fs.readFile(file, "utf8"));
} catch {}

console.log(`Fichier : ${file}`);
const oldLogin = current.get("FT_INTRA_LOGIN");
const hasPassword = Boolean(current.get("FT_INTRA_PASSWORD"));

const login =
  (await ask(`Login intra${oldLogin ? ` [${oldLogin}]` : ""} : `)) || oldLogin;
if (!login) {
  console.error("Login vide, rien n'a ete modifie.");
  process.exit(1);
}

let password = await ask(
  `Mot de passe intra${hasPassword ? " (Entree = garder l'actuel)" : ""} : `,
  { hidden: true },
);
if (!password && !hasPassword) {
  console.error("Mot de passe vide, rien n'a ete modifie.");
  process.exit(1);
}
if (password) {
  const confirm = await ask("Confirmer le mot de passe : ", { hidden: true });
  if (confirm !== password) {
    console.error("Les mots de passe ne correspondent pas, rien n'a ete modifie.");
    process.exit(1);
  }
}

const updates = { FT_INTRA_LOGIN: login };
if (password) updates.FT_INTRA_PASSWORD = password;
password = "";
await updateEnvFile(file, updates);
await fs.chmod(file, 0o600);
// Les anciens cookies appartiennent peut-etre a un autre compte.
if (login !== oldLogin) {
  const root = process.env.SECRET_ROTATION_ROOT || process.cwd();
  await fs.rm(path.join(root, "data", "42-intra-session.json"), { force: true });
}
console.log("Identifiants enregistres dans le .env (chmod 600).");

const test = await ask("Tester la connexion a l'intra maintenant ? (O/n) : ");
rl.close();
if (/^n/i.test(test)) process.exit(0);

try {
  const result = await runSecretRotation({ force: true, dryRun: true });
  console.log(`Connexion OK (${JSON.stringify(result)}). Rien n'a ete modifie a part le cookie de session.`);
} catch (err) {
  console.error(`Echec du test : ${err.message}`);
  process.exit(1);
}
