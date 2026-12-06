// Starts the production build against the disposable Turso database and drives it over real
// HTTP: pages, sign-up with an invite code, data, commands, sign-out, account deletion.
// The account it creates deletes itself at the end.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { TEST_DOMAIN, loadDisposableTarget } from "./guard";

const t = loadDisposableTarget();
const PORT = 3300;
const BASE = `http://localhost:${PORT}`;
const invite = `smoke-${randomUUID()}`;
const server = spawn("npx", ["next", "start", "-p", String(PORT)], {
  env: { ...process.env, DATABASE_URL: t.url, DATABASE_AUTH_TOKEN: t.token, TASKFLOW_REGISTRATION_INVITE_CODE: invite, NEXT_DIST_DIR: ".next-remote" },
  stdio: ["ignore", "pipe", "pipe"],
  shell: true,
});
let logs = "";
server.stdout.on("data", (d) => (logs += d));
server.stderr.on("data", (d) => (logs += d));
const stop = () => {
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(server.pid), "/T", "/F"]);
  else server.kill();
};

const results: string[] = [];
const check = (label: string, ok: boolean, extra = "") => results.push(`${ok ? "PASS" : "FAIL"} ${label}${extra ? ` (${extra})` : ""}`);
let cookie = "";
async function call(path: string, init: RequestInit = {}) {
  const t0 = performance.now();
  const res = await fetch(BASE + path, { ...init, redirect: "manual", headers: { "content-type": "application/json", origin: BASE, cookie, ...(init.headers ?? {}) } });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return { res, ms: Math.round(performance.now() - t0) };
}

try {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${BASE}/welcome`)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  const welcome = await call("/welcome");
  check("landing page", welcome.res.status === 200, `${welcome.ms} ms`);
  const register = await call("/register");
  const registerHtml = await register.res.text();
  check("sign-up page asks for an invite code and never contains it", registerHtml.includes("Invite code") && !registerHtml.includes(invite));
  const home = await call("/");
  check("signed-out / redirects to the landing page", home.res.status === 307 && (home.res.headers.get("location") ?? "").includes("/welcome"));

  const email = `${randomUUID().slice(0, 10)}@${TEST_DOMAIN}`;
  const password = "smoke-test-password";
  const bad = await call("/api/auth/register", { method: "POST", body: JSON.stringify({ name: "Smoke", email, password, inviteCode: "wrong" }) });
  check("sign-up with a wrong code is refused", bad.res.status === 403);
  const reg = await call("/api/auth/register", { method: "POST", body: JSON.stringify({ name: "Smoke", email, password, inviteCode: invite }) });
  const setCookie = reg.res.headers.get("set-cookie") ?? "";
  check("sign-up with the code", reg.res.status === 201, `${reg.ms} ms`);
  check("session cookie is HttpOnly and SameSite=Lax", /HttpOnly/i.test(setCookie) && /SameSite=lax/i.test(setCookie));
  const data = await call("/api/data");
  const snap = (await data.res.json()) as { user: { email: string } };
  check("data loads for the new account", data.res.status === 200 && snap.user.email === email, `${data.ms} ms`);
  check("data responses are not cached", (data.res.headers.get("cache-control") ?? "").includes("no-store"));
  const taskId = randomUUID();
  const cmd = await call("/api/commands", { method: "POST", body: JSON.stringify({ commands: [{ type: "task.create", data: { id: taskId, title: "smoke task", createdAt: new Date().toISOString() } }] }) });
  const cmdBody = (await cmd.res.json()) as { results: { ok: boolean }[] };
  check("a change is saved", cmd.res.status === 200 && cmdBody.results[0].ok, `${cmd.ms} ms`);
  const app = await call("/tasks");
  check("signed-in app page renders", app.res.status === 200);
  const cross = await call("/api/commands", { method: "POST", headers: { origin: "https://evil.example" }, body: JSON.stringify({ commands: [] }) });
  check("cross-site write is blocked", cross.res.status === 403);
  const del = await call("/api/auth/delete-account", { method: "POST", body: JSON.stringify({ password }) });
  check("account deletes itself", del.res.status === 200, `${del.ms} ms`);
  const after = await call("/api/data");
  check("its session no longer works", after.res.status === 401);
} catch (err) {
  results.push(`ERROR ${(err as Error).message}`);
} finally {
  stop();
}
console.log(results.join("\n"));
const serverErrors = logs.split("\n").filter((l) => /error|unhandled|exception/i.test(l) && !/DeprecationWarning/.test(l));
console.log(`server log errors: ${serverErrors.length}${serverErrors.length ? `\n${serverErrors.slice(0, 5).join("\n")}` : ""}`);
console.log(`token printed in server log: ${logs.includes(t.token) ? "YES" : "no"}`);
