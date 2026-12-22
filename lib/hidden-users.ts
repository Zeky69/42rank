// Étudiants à ne montrer nulle part : ni classement, ni stats, ni duel.
// La liste vient du .env (HIDDEN_LOGINS=login1,login2) et non du code, car le
// dépôt est public.
export function isHidden(login: string): boolean {
  return (process.env.HIDDEN_LOGINS ?? "")
    .split(",")
    .some((hidden) => hidden.trim().toLowerCase() === login.trim().toLowerCase());
}
