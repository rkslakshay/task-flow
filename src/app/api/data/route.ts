import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { authedRoute } from "@/lib/server/api";
import { isSecureRequest, SESSION_COOKIE, SESSION_DAYS, setSessionCookie } from "@/lib/server/auth";
import { getSnapshot } from "@/lib/server/commands";

/** Full snapshot, or with ?since=<version> a tiny "unchanged" reply when nothing is new. */
export const GET = authedRoute(async (req, db, user) => {
  // The database session slides forward with use; the browser's copy must too, or an
  // active user would still be signed out 30 days after their last login.
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) await setSessionCookie(token, new Date(Date.now() + SESSION_DAYS * 86400000), isSecureRequest(req));
  const since = new URL(req.url).searchParams.get("since");
  if (since !== null && Number(since) === user.dataVersion) {
    return NextResponse.json({ unchanged: true, version: user.dataVersion });
  }
  return NextResponse.json(await getSnapshot(db, user));
});
