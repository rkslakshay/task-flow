import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { schema as s, TransientDbError, withDbRetry } from "@/db";
import { commandBatchSchema } from "@/lib/commands";
import { HttpError, writeRoute } from "@/lib/server/api";
import { bumpVersion, executeCommand } from "@/lib/server/commands";

/**
 * Commands run in order, each in its own transaction, and report individually: one
 * rejected command (say, referencing something deleted on another device) must not
 * block the rest of an offline queue.
 *
 * A command that keeps hitting a locked database (another write in progress) is retried
 * briefly. If the lock outlasts the retries, that command and every one after it come back
 * with `retry: true`: nothing of them was written, and the client keeps them queued and sends
 * them again instead of dropping them. Order is preserved because processing stops there.
 *
 * Shared demo accounts are read-only: writeRoute refuses the whole request with 403 `read_only`
 * before any command is parsed or run.
 *
 * The response carries the account's new data version and its latest activity. A client
 * whose copy was at version N, sending k accepted commands, and getting back N + k knows
 * nothing else changed meanwhile and can skip downloading everything again.
 */
export const POST = writeRoute(async (req, db, user) => {
  const { commands } = commandBatchSchema.parse(await req.json());
  const results: { ok: boolean; error?: string; retry?: boolean }[] = [];
  for (const [i, command] of commands.entries()) {
    try {
      await withDbRetry(() =>
        db.transaction(async (tx) => {
          await executeCommand(tx, user.id, command);
          await bumpVersion(tx, user.id);
        }),
      );
      results.push({ ok: true });
    } catch (err) {
      if (err instanceof TransientDbError) {
        console.warn("[commands] database busy; asking the client to resend", commands.length - i, "change(s)");
        for (let j = i; j < commands.length; j++) results.push({ ok: false, retry: true, error: "The server was busy. This change will be sent again." });
        break;
      }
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
