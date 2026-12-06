import type { Metadata } from "next";
import { RegisterForm } from "@/components/auth-forms";
import { registrationMode } from "@/lib/server/registration";

export const metadata: Metadata = { title: "Create account" };
// Read on every request, so changing the registration settings needs no rebuild.
export const dynamic = "force-dynamic";

export default function Page() {
  // Only the mode reaches the browser; an invite code never does.
  return <RegisterForm mode={registrationMode()} />;
}
