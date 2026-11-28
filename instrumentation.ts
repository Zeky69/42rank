// Appele une fois au demarrage du serveur Next (next start / next dev).
export async function register() {
  // La condition doit rester sous cette forme : webpack la remplace par une
  // constante et retire l'import du build edge (qui n'a pas node:fs).
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Rotation automatique du secret 42 : uniquement en production.
    if (process.env.NODE_ENV !== "production") return;
    if (process.env.NEXT_PHASE === "phase-production-build") return;
    if (process.env.SECRET_ROTATION === "off") return;

    const { startSecretRotationScheduler } = await import("./lib/secret-rotation.mjs");
    startSecretRotationScheduler();
  }
}
