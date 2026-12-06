import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { BACKUP_FORMAT, BACKUP_VERSION, backupToCommands, isBackup, type Backup } from "@/lib/backup";
import { commandSchema } from "@/lib/commands";
import { withDbRetry } from "@/db";
import { authedRoute, HttpError, writeRoute } from "@/lib/server/api";
import { bumpVersion, executeCommand, getSnapshot, wipeUserData } from "@/lib/server/commands";

/**
 * Hosted on Vercel, a request body above 4.5 MB never reaches the app, so the limit there is
 * 4 MB with a clear message. A local install keeps the original 25 MB.
 */
const MAX_BYTES = process.env.VERCEL ? 4 * 1024 * 1024 : 25 * 1024 * 1024;

export const GET = authedRoute(async (_req, db, user) => {
  const snapshot = await getSnapshot(db, user);
  const backup: Backup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    userId: user.id,
    data: {
      settings: snapshot.user.settings,
      projects: snapshot.projects,
      categories: snapshot.categories,
      labels: snapshot.labels,
      tasks: snapshot.tasks,
      habits: snapshot.habits,
      habitLogs: snapshot.habitLogs,
      focusSessions: snapshot.focusSessions,
      goals: snapshot.goals,
      notifications: [],
    },
  };
  return new NextResponse(JSON.stringify(backup, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="taskflow-backup-${backup.exportedAt.slice(0, 10)}.json"`,
    },
  });
});

/**
 * ?mode=merge keeps existing data; ?mode=replace swaps it atomically (failure leaves data untouched).
 * Shared demo accounts are refused (403 `read_only`) before the file is read. Downloading (GET) stays open to them.
 */
export const POST = writeRoute(async (req, db, user) => {
  const mode = new URL(req.url).searchParams.get("mode") === "replace" ? "replace" : "merge";
  const raw = await req.text();
  if (Buffer.byteLength(raw) > MAX_BYTES) {
    throw new HttpError(413, `That file is too large for this server (limit ${MAX_BYTES / 1024 / 1024} MB). Nothing was changed.`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, "That file is not valid JSON");
  }
  if (!isBackup(parsed)) throw new HttpError(400, "That file is not a TaskFlow backup");

  const commands = backupToCommands(parsed, { remapIds: parsed.userId !== user.id, newId: randomUUID });
  // One transaction: a restore either completes or changes nothing. Retried only if the
  // database was locked before anything was written.
  await withDbRetry(() => db.transaction(async (tx) => {
    if (mode === "replace") await wipeUserData(tx, user.id);
    for (const c of commands) await executeCommand(tx, user.id, c, { silent: true });
    await bumpVersion(tx, user.id);
    if (mode === "replace" && parsed.data.settings) {
      // A file is untrusted input: settings pass the same validation as normal edits or are ignored.
      const settings = commandSchema.safeParse({ type: "settings.update", settings: parsed.data.settings });
      if (settings.success) await executeCommand(tx, user.id, settings.data, { silent: true });
    }
  }));
  return NextResponse.json({ ok: true, mode, imported: commands.length });
});
