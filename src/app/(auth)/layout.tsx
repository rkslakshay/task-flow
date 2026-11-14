import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/server/auth";
import Link from "next/link";
import { Logo } from "@/components/icons";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  if (await getSessionUser()) redirect("/");
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-4 py-10">
      <div className="page-glow" style={{ height: 420, background: "radial-gradient(50% 100% at 50% 0%, var(--glow), transparent 70%)" }} />
      <div className="relative w-full max-w-[380px]">
        <Link href="/welcome" className="mx-auto mb-7 flex w-fit items-center justify-center gap-2.5 rounded-lg">
          <Logo className="size-8" />
          <span className="text-lg font-semibold tracking-tight">TaskFlow</span>
        </Link>
        {children}
      </div>
    </main>
  );
}
