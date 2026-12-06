"use client";

import type { ReactNode } from "react";
import { useReadOnly } from "@/lib/client/store";

/**
 * Shows its children only to accounts that can save changes. A shared demo account sees
 * `fallback` (nothing by default) instead of a control that could only be refused.
 * Presentation only: the server enforces read-only access on its own (lib/server/read-only.ts).
 */
export function Writable({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  return <>{useReadOnly() ? fallback : children}</>;
}
