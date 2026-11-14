import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PATHS = new Set(["/welcome", "/demo", "/login", "/register", "/forgot", "/offline"]);

/**
 * Fast edge check: no session cookie means no app pages. The cookie itself is
 * validated against the database in the app layout and on every API call.
 */
export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next();
  if (req.cookies.has("tf_session")) return NextResponse.next();
  const url = req.nextUrl.clone();
  // Visitors who open the home page see the landing page; deep links go to sign-in and come back.
  if (pathname === "/") {
    url.pathname = "/welcome";
    url.search = "";
    return NextResponse.redirect(url);
  }
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|icons|screens|sw.js|manifest.webmanifest|favicon.ico|icon.svg).*)"],
};
