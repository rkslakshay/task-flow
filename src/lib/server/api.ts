import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getDb, type DB } from "@/db";
import { getSessionUser, type SessionUser } from "./auth";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Rejects cross-site state-changing requests (defence in depth on top of SameSite=Lax). */
export function assertSameOrigin(req: Request) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.get("origin");
  if (!origin) return; // non-browser client: it cannot carry the victim's cookie by accident
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let originHost: string | null = null;
  try {
    originHost = new URL(origin).host;
  } catch {
    /* "null" from a sandboxed frame or data: page is not a URL, and is not us */
  }
  if (originHost !== host) throw new HttpError(403, "Cross-origin request blocked");
}

function toResponse(err: unknown) {
  if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof ZodError) {
    return NextResponse.json({ error: err.issues[0]?.message ?? "Invalid input", issues: err.issues.slice(0, 5) }, { status: 400 });
  }
  if (err instanceof SyntaxError) return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  console.error("[api]", err);
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}

const noStore = (res: Response) => {
  res.headers.set("Cache-Control", "no-store");
  return res;
};

export function publicRoute(fn: (req: Request, db: DB) => Promise<Response>) {
  return async (req: Request) => {
    try {
      assertSameOrigin(req);
      return noStore(await fn(req, await getDb()));
    } catch (err) {
      return noStore(toResponse(err));
    }
  };
}

export function authedRoute(fn: (req: Request, db: DB, user: SessionUser) => Promise<Response>) {
  return async (req: Request) => {
    try {
      assertSameOrigin(req);
      const user = await getSessionUser();
      if (!user) throw new HttpError(401, "Not signed in");
      return noStore(await fn(req, await getDb(), user));
    } catch (err) {
      return noStore(toResponse(err));
    }
  };
}
