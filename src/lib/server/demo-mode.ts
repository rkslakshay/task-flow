/**
 * Local demo mode: one-click sign-in to the seeded demo accounts, without typing or showing
 * their shared password.
 *
 *   TASKFLOW_DEMO_MODE=on    always available (e.g. a deliberately public demo server)
 *   TASKFLOW_DEMO_MODE=off   never available; demo accounts still work with their password
 *   unset (default)          available only when the app is opened on this computer
 *                            (localhost, 127.0.0.1 or ::1)
 *
 * The default can only ever reach the five demo accounts, whose password is published in the
 * README anyway, so it grants nothing that the password would not. It never applies to any
 * other account.
 */
export function demoModeEnabled(host: string | null): boolean {
  const setting = process.env.TASKFLOW_DEMO_MODE?.trim().toLowerCase();
  if (setting === "on") return true;
  if (setting === "off") return false;
  return isLoopbackHost(host);
}

export function isLoopbackHost(host: string | null): boolean {
  if (!host) return false;
  // Strip the port: "localhost:3000", "[::1]:3000", "127.0.0.1:3000".
  const name = host.startsWith("[") ? host.slice(1, host.indexOf("]")) : host.split(":")[0];
  const lower = name.toLowerCase();
  return lower === "localhost" || lower.endsWith(".localhost") || lower === "::1" || /^127(\.\d{1,3}){3}$/.test(lower);
}
