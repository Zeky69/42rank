import { getSession } from "@/lib/session";
import { getDataToken } from "@/lib/app-token";
import { MIN_QUERY } from "@/lib/search-types";
import { cleanQuery, searchUsers } from "@/lib/user-search";

// Recherche d'étudiants, en NDJSON : une première ligne immédiate depuis le
// cache, puis une seconde quand l'API 42 a répondu.
export async function GET(req: Request) {
  const session = await getSession();
  const userToken = session.accessToken;
  if (!userToken) return new Response("Unauthorized", { status: 401 });

  const query = cleanQuery(new URL(req.url).searchParams.get("q"));
  if (query.length < MIN_QUERY) return new Response("Bad Request", { status: 400 });

  const encoder = new TextEncoder();
  const messages = searchUsers(query, () => getDataToken(userToken));
  const stream = new ReadableStream({
    async pull(controller) {
      const { value, done } = await messages.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(JSON.stringify(value) + "\n"));
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" },
  });
}
