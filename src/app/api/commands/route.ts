import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { schema as s } from "@/db";
import { commandBatchSchema } from "@/lib/commands";
import { authedRoute, HttpError } from "@/lib/server/api";
import { bumpVersion, executeCommand } from "@/lib/server/commands";

/**
 * Commands run in order, each in its own transaction, and report individually: one
 * rejected command (say, referencing something deleted on another device) must not
 * block the rest of an offline queue.
 *
 * The response carries the account's new data version and its latest activity. A client
 * whose copy was at version N, sending k accepted commands, and getting back N + k knows
 * nothing else changed meanwhile and can skip downloading everything again.
 */
export const POST = authedRoute(async (req, db, user) => {
  const { commands } = commandBatchSchema.parse(await req.json());
  const results: { ok: boolean; error?: string }[] = [];
  for (const command of commands) {
    try {
      await db.transaction(async (tx) => {
        await executeCommand(tx, user.id, command);
        await bumpVersion(tx, user.id);
      });
      results.push({ ok: true });
    } catch (err) {
      if (!(err instanceof HttpError)) console.error("[commands]", command.type, err);
      results.push({ ok: false, error: err instanceof HttpError ? err.message : "Could not apply this change" });
    }
  }
  const [row] = await db.select({ version: s.users.dataVersion }).from(s.users).where(eq(s.users.id, user.id));
  const activity = await db.select().from(s.activity).where(eq(s.activity.userId, user.id)).orderBy(desc(s.activity.createdAt)).limit(20);
  return NextResponse.json({
    results,
    version: row?.version ?? 0,
    activity: activity.map(({ userId: _u, ...a }) => (void _u, a)),
  });
});
