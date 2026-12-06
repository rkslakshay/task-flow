import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PATHS = new Set(["/welcome", "/demo", "/login", "/register", "/forgot", "/offline"]);

/**
 * Content-Security-Policy for every page, with a fresh nonce per request.
 *
 * Next.js reads the nonce from the request's Content-Security-Policy header and puts it on its
 * own scripts; the one script the app writes itself (the theme script in app/layout.tsx) reads
 * it from x-nonce. With 'strict-dynamic', only those scripts, and what they load, can run: no
 * 'unsafe-inline' or 'unsafe-eval' for scripts.
 *
 * Styles allow 'unsafe-inline': the interface sets inline style attributes throughout (and the
 * toast library adds a <style> element), which nonces cannot cover. Everything else is limited
 * to this site; nothing third-party is loaded.
 *
 * Production builds only: `next dev` needs eval for hot reloading.
 */
function contentSecurityPolicy(nonce: string) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "media-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/**
 * HSTS, only on responses to HTTPS requests (browsers ignore it over plain HTTP anyway, and local
 * development stays HTTP). Two years, the value Vercel itself uses for custom domains; no
 * includeSubDomains or preload, which commit a whole domain and need the owner's decision.
 */
const HSTS = "max-age=63072000";
const isHttps = (req: NextRequest) => req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";

function withHsts<T extends NextResponse>(req: NextRequest, res: T): T {
  if (isHttps(req)) res.headers.set("Strict-Transport-Security", HSTS);
  return res;
}

/** Lets the request through, with the page's CSP (and its nonce) in production. */
function continueWithPolicy(req: NextRequest) {
  if (process.env.NODE_ENV !== "production") return withHsts(req, NextResponse.next());
  const nonce = btoa(crypto.randomUUID());
  const policy = contentSecurityPolicy(nonce);
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("content-security-policy", policy);
  requestHeaders.set("x-nonce", nonce);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("Content-Security-Policy", policy);
  return withHsts(req, res);
}

/**
 * Fast edge check: no session cookie means no app pages. The cookie itself is
 * validated against the database in the app layout and on every API call.
 */
export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (PUBLIC_PATHS.has(pathname)) return continueWithPolicy(req);
  if (req.cookies.has("tf_session")) return continueWithPolicy(req);
  const url = req.nextUrl.clone();
  // Visitors who open the home page see the landing page; deep links go to sign-in and come back.
  if (pathname === "/") {
    url.pathname = "/welcome";
    url.search = "";
    return withHsts(req, NextResponse.redirect(url));
  }
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(pathname + search)}`;
  return withHsts(req, NextResponse.redirect(url));
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|icons|screens|sw.js|manifest.webmanifest|favicon.ico|icon.svg).*)"],
};
