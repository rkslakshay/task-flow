import { redirect } from "next/navigation";
import { databaseUrl, isLocalDatabase } from "@/db";
import { AppShell } from "@/components/shell/app-shell";
import { StorageModeProvider } from "@/lib/client/storage-mode";
import { getSessionUser } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // The page itself contains no user data (that loads client-side), so a cached copy
  // can safely serve as the offline app shell.
  if (!(await getSessionUser())) redirect("/login");
  return (
    <StorageModeProvider hosted={!isLocalDatabase(databaseUrl())}>
      <AppShell>{children}</AppShell>
    </StorageModeProvider>
  );
}
