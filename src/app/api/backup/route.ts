import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { BACKUP_FORMAT, BACKUP_VERSION, backupToCommands, isBackup, type Backup } from "@/lib/backup";
import { commandSchema } from "@/lib/commands";
import { authedRoute, HttpError } from "@/lib/server/api";
import { bumpVersion, executeCommand, getSnapshot, wipeUserData } from "@/lib/server/commands";

const MAX_BYTES = 25 * 1024 * 1024;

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

/** ?mode=merge keeps existing data; ?mode=replace swaps it atomically (failure leaves data untouched). */
export const POST = authedRoute(async (req, db, user) => {
  const mode = new URL(req.url).searchParams.get("mode") === "replace" ? "replace" : "merge";
  const raw = await req.text();
  if (raw.length > MAX_BYTES) throw new HttpError(413, "That file is too large");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, "That file is not valid JSON");
  }
  if (!isBackup(parsed)) throw new HttpError(400, "That file is not a TaskFlow backup");

  const commands = backupToCommands(parsed, { remapIds: parsed.userId !== user.id, newId: randomUUID });
  await db.transaction(async (tx) => {
    if (mode === "replace") await wipeUserData(tx, user.id);
    for (const c of commands) await executeCommand(tx, user.id, c, { silent: true });
    await bumpVersion(tx, user.id);
    if (mode === "replace" && parsed.data.settings) {
      // A file is untrusted input: settings pass the same validation as normal edits or are ignored.
      const settings = commandSchema.safeParse({ type: "settings.update", settings: parsed.data.settings });
      if (settings.success) await executeCommand(tx, user.id, settings.data, { silent: true });
    }
  });
  return NextResponse.json({ ok: true, mode, imported: commands.length });
});
