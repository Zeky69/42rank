#!/usr/bin/env node
// Lancement manuel de la rotation du secret 42 (a executer depuis la racine du projet).
//   npm run rotate-secret               -> rotation seulement si expiration < 24 h
//   npm run rotate-secret -- --force    -> va sur l'intra quoi qu'il arrive
//   npm run rotate-secret -- --dry-run  -> teste le login et la lecture, n'ecrit rien
import { runSecretRotation } from "../lib/secret-rotation.mjs";

const args = new Set(process.argv.slice(2));
// --dump : sauve la page intra brute dans data/42-intra-app-page.html (debug).
if (args.has("--dump")) process.env.SECRET_ROTATION_DUMP = "1";

try {
  const result = await runSecretRotation({
    force: args.has("--force") || args.has("--dry-run"),
    dryRun: args.has("--dry-run"),
  });
  console.log(JSON.stringify(result));
  if (result.action === "rotated" && !args.has("--dry-run")) {
    console.log("Le serveur en cours relira le .env tout seul ; pas besoin de pm2 restart.");
  }
} catch (err) {
  console.error(`[secret-rotation] ${err.message}`);
  process.exit(1);
}
