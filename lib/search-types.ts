// Partagé entre le serveur (lib/user-search.ts) et la barre de recherche.
export const MIN_QUERY = 2;

export type FoundUser = {
  login: string;
  name: string;
  poolYear: string | null;
  image: string | null;
};

// Une ligne de la réponse : `done` quand l'API 42 a répondu (ou qu'elle n'a
// rien à ajouter), `error` si elle n'a pas pu.
export type SearchMessage = { users: FoundUser[]; done: boolean; error?: boolean };
