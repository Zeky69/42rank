import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { publicBaseUrl } from "@/lib/base-url";
import { recordActivity } from "@/lib/stats";
import { getClientSecrets, triggerSecretRotation } from "@/lib/secret-rotation.mjs";

type TokenResponse = { access_token?: string; error?: string };
type Cursus = { id: number; slug: string };
type CursusUser = { cursus_id: number; cursus: Cursus; level: number };
type Campus = { id: number; name: string };
type Me = {
  id: number;
  login: string;
  image?: { link?: string };
  campus?: Campus[];
  pool_year?: string;
  cursus_users?: CursusUser[];
};

export async function GET(req: NextRequest) {
  const base = publicBaseUrl();
  const code = req.nextUrl.searchParams.get("code");
  if (!code) return NextResponse.redirect(`${base}/`);

  // SECRET puis SECRET_NEXT, relus depuis le .env : si la rotation vient
  // d'avoir lieu, on n'attend pas un redemarrage pour utiliser le nouveau.
  // Un invalid_client ne consomme pas le code OAuth, on peut donc reessayer.
  const secrets = await getClientSecrets();
  let token: TokenResponse = { error: "no_client_secret" };
  for (const [i, secret] of secrets.entries()) {
    const tokenRes = await fetch("https://api.intra.42.fr/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: process.env.UID as string,
        client_secret: secret,
        code,
        redirect_uri: process.env.REDIRECT_URI as string,
      }),
    });
    token = (await tokenRes.json()) as TokenResponse;
    if (token.error !== "invalid_client") {
      if (i > 0 && token.access_token && process.env.NODE_ENV === "production") {
        triggerSecretRotation();
      }
      break;
    }
  }

  if (!token.access_token) {
    return new NextResponse(
      `OAuth token exchange failed: ${token.error ?? "unknown"}`,
      { status: 500 },
    );
  }

  const meRes = await fetch("https://api.intra.42.fr/v2/me", {
    headers: { Authorization: `Bearer ${token.access_token}` },
  });
  if (!meRes.ok) {
    return new NextResponse(`/v2/me failed: ${meRes.status}`, { status: 500 });
  }
  const me = (await meRes.json()) as Me;

  const main42cursus =
    me.cursus_users?.find((c) => c.cursus.slug === "42cursus") ??
    me.cursus_users?.[0];

  const session = await getSession();
  session.accessToken = token.access_token;
  session.login = me.login;
  session.userId = me.id;
  session.campusId = me.campus?.[0]?.id;
  session.campusName = me.campus?.[0]?.name;
  session.poolYear = me.pool_year;
  session.cursusId = main42cursus?.cursus_id ?? 21;
  session.image = me.image?.link;
  await session.save();
  void recordActivity(me.id, me.campus?.[0]?.name);

  return NextResponse.redirect(`${base}/ranking`);
}
