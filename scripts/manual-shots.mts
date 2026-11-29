// Screenshots for "Ayuda" (spec 029): opens every `shot` of src/modules/help/guides.ts in the installed Chrome (DevTools Protocol, no
// library) as a 390×844 phone and saves public/manual/<file>.webp. Read-only: every request that is not GET/HEAD is cancelled and the
// script fails. Only writes temporary rows in `sesiones` (first active user of each role), deleted by id in `finally`.
// Usage: npm run build && npx next start, then: npx tsx --env-file=.env.local scripts/manual-shots.mts [--base http://localhost:3000]
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { deliverySheets, orders, sessions, users, type Role } from "../src/server/db/schema";
import { GUIDES, type Shot } from "../src/modules/help/guides";
import { todayInLima } from "../src/modules/inventory/expiry";

const arg = process.argv.indexOf("--base");
const BASE = arg > 0 ? process.argv[arg + 1] : "http://localhost:3000";
const OUT = join(process.cwd(), "public", "manual");
const MAX_FILE = 120 * 1024;
const MAX_TOTAL = 3 * 1024 * 1024;
const CHROME = [
  process.env.CHROME_PATH,
  String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`,
  String.raw`C:\Program Files (x86)\Google\Chrome\Application\chrome.exe`,
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find((p): p is string => !!p && existsSync(p));

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL no está definida");
if (!CHROME) throw new Error("No se encontró Chrome (define CHROME_PATH)");
const pool = new Pool({ connectionString: url });
const db = drizzle(pool);

// ── Minimal CDP client over one browser WebSocket (flat sessions) ───────────

type Msg = {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { message: string };
  sessionId?: string;
};
function cdp(ws: WebSocket) {
  let seq = 0;
  const waiting = new Map<number, { ok: (r: Record<string, unknown>) => void; fail: (e: Error) => void }>();
  const listeners = new Set<(m: Msg) => void>();
  ws.onmessage = (e) => {
    const m: Msg = JSON.parse(String(e.data));
    if (m.id !== undefined) {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) w?.fail(new Error(m.error.message));
      else w?.ok(m.result ?? {});
    } else for (const l of listeners) l(m);
  };
  const send = <T = Record<string, unknown>,>(method: string, params: object = {}, sessionId?: string) =>
    new Promise<T>((ok, fail) => {
      const id = ++seq;
      waiting.set(id, { ok: ok as (r: Record<string, unknown>) => void, fail });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  const once = (method: string, ms: number) =>
    new Promise<void>((ok, fail) => {
      const t = setTimeout(() => (listeners.delete(l), fail(new Error(`Tiempo agotado esperando ${method}`))), ms);
      const l = (m: Msg) => {
        if (m.method !== method) return;
        clearTimeout(t);
        listeners.delete(l);
        ok();
      };
      listeners.add(l);
    });
  return { send, once, on: (l: (m: Msg) => void) => listeners.add(l) };
}

// ── Main ────────────────────────────────────────────────────────────────────

const sessionIds: string[] = [];
const profile = mkdtempSync(join(tmpdir(), "manual-shots-"));
let chrome: ReturnType<typeof spawn> | undefined;
let ws: WebSocket | undefined;

async function main() {
  // Temporary sessions (token never printed or written anywhere but the browser cookie).
  const tokens = new Map<Role, string>();
  const userOf = new Map<Role, string>();
  for (const role of ["DUENO", "REPARTIDOR"] as const) {
    const [u] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, role), eq(users.active, true)))
      .orderBy(users.createdAt)
      .limit(1);
    if (!u) throw new Error(`No hay un usuario ${role} activo`);
    const token = randomBytes(32).toString("base64url");
    const [s] = await db
      .insert(sessions)
      .values({ userId: u.id, tokenHash: sha256(token), device: "__prueba__ manual-shots", expiresAt: new Date(Date.now() + 30 * 60_000) })
      .returning({ id: sessions.id });
    sessionIds.push(s.id);
    tokens.set(role, token);
    userOf.set(role, u.id);
  }

  // Data checks (read-only): the employee's screen, and the ids behind the `{…}` placeholders of the urls.
  const today = todayInLima();
  const driverSheets = await db
    .select({ id: deliverySheets.id })
    .from(deliverySheets)
    .where(
      and(
        eq(deliverySheets.driverId, userOf.get("REPARTIDOR")!),
        or(eq(deliverySheets.status, "EN_RUTA"), and(eq(deliverySheets.status, "PREPARANDO"), eq(deliverySheets.date, today))),
      ),
    );
  if (!driverSheets.length) console.warn("Aviso: el repartidor no tiene hoja EN_RUTA ni PREPARANDO de hoy; «Mi ruta de hoy» saldrá vacía.");
  const lastSheet = async (status: "PREPARANDO" | "LIQUIDADA") =>
    (
      await db
        .select({ id: deliverySheets.id })
        .from(deliverySheets)
        .where(eq(deliverySheets.status, status))
        .orderBy(desc(deliverySheets.date))
        .limit(1)
    )[0]?.id;
  const [pending] = await db.select({ id: orders.id }).from(orders).where(eq(orders.status, "PENDIENTE")).orderBy(orders.deliveryOn).limit(1);
  const ids: Record<string, string | undefined> = {
    hojaPreparando: await lastSheet("PREPARANDO"),
    hojaCerrada: await lastSheet("LIQUIDADA"),
    pedidoPendiente: pending?.id,
  };
  const resolve = (u: string) =>
    u.replace(/\{(\w+)\}/g, (_, k: string) => {
      if (!ids[k]) throw new Error(`No hay datos para {${k}} en ${u}`);
      return ids[k];
    });

  // Chrome with a throwaway profile; port chosen by Chrome and read from DevToolsActivePort.
  chrome = spawn(
    CHROME!,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const portFile = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  const [port, path] = readFileSync(portFile, "utf8").trim().split("\n");
  ws = new WebSocket(`ws://127.0.0.1:${port}${path.trim()}`);
  await new Promise((ok, fail) => ((ws!.onopen = ok), (ws!.onerror = fail)));
  const c = cdp(ws);

  const { targetId } = await c.send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
  const { sessionId: sid } = await c.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
  const page = <T = Record<string, unknown>,>(method: string, params: object = {}) => c.send<T>(method, params, sid);

  // Guard: anything that could write (Server Actions, sync, push subscription) is cancelled and fails the run.
  const blocked: string[] = [];
  const inflight = new Set<string>();
  c.on((m) => {
    if (m.sessionId !== sid) return;
    const p = m.params as Record<string, never>;
    if (m.method === "Fetch.requestPaused") {
      const req = p.request as { method: string; url: string };
      if (req.method === "GET" || req.method === "HEAD") void page("Fetch.continueRequest", { requestId: p.requestId });
      else {
        blocked.push(`${req.method} ${new URL(req.url).pathname}`);
        void page("Fetch.failRequest", { requestId: p.requestId, errorReason: "BlockedByClient" });
      }
    } else if (m.method === "Network.requestWillBeSent") inflight.add(p.requestId);
    else if (m.method === "Network.loadingFinished" || m.method === "Network.loadingFailed") inflight.delete(p.requestId);
  });
  await page("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  await page("Network.enable");
  // The app's service worker would make requests outside this page's guard: bypass it.
  await page("Network.setBypassServiceWorker", { bypass: true });
  await page("Page.enable");
  await page("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await page("Emulation.setTouchEmulationEnabled", { enabled: true });

  const idle = async () => {
    const until = Date.now() + 15_000;
    for (let quiet = 0; quiet < 6 && Date.now() < until; await sleep(100)) quiet = inflight.size ? 0 : quiet + 1;
    await page("Runtime.evaluate", { expression: "document.fonts.ready.then(() => true)", awaitPromise: true });
    await sleep(400);
  };
  const run = async <T,>(expression: string) =>
    (await page<{ result: { value: T } }>("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;
  // `text=Label`: first button/link/summary whose text is exactly Label, else any element without children; otherwise a CSS selector.
  const find = (sel: string) => {
    if (!sel.startsWith("text=")) return `document.querySelector(${JSON.stringify(sel)})`;
    const is = `(e) => e.textContent.trim() === ${JSON.stringify(sel.slice(5))}`;
    return `([...document.querySelectorAll("button, a, summary, [role=button]")].find(${is}) ?? [...document.querySelectorAll("body *")].filter((e) => !e.children.length).find(${is}))`;
  };

  mkdirSync(OUT, { recursive: true });
  const shots = GUIDES.flatMap((g) => g.steps.flatMap((s) => (s.shot ? [s.shot] : [])));
  const warnings: string[] = [];
  for (const shot of shots as Shot[]) {
    await page("Network.deleteCookies", { name: "yr_sesion", url: BASE });
    if (shot.as) await page("Network.setCookie", { name: "yr_sesion", value: tokens.get(shot.as), url: BASE, httpOnly: true, sameSite: "Lax" });
    const loaded = c.once("Page.loadEventFired", 30_000);
    await page("Page.navigate", { url: BASE + resolve(shot.url) });
    await loaded;
    await idle();
    const at = await run<string>("location.pathname");
    if (shot.as && at === "/login") throw new Error(`${shot.file}: la sesión ${shot.as} no funcionó`);
    for (const sel of shot.click ?? []) {
      const ok = await run<boolean>(
        `(() => { const e = ${find(sel)}; if (!e) return false; e.scrollIntoView({ block: "center" }); e.click(); return true; })()`,
      );
      if (!ok) warnings.push(`${shot.file}: no se encontró «${sel}» (captura de lo que hay)`);
      await sleep(800);
      await idle();
    }
    if (
      shot.scroll &&
      !(await run<boolean>(`(() => { const e = ${find(shot.scroll)}; e?.scrollIntoView({ block: "start" }); scrollBy(0, -72); return !!e; })()`))
    )
      warnings.push(`${shot.file}: no se encontró «${shot.scroll}»`);
    if (shot.offline) {
      await page("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      await sleep(800);
    }
    await sleep(300);
    const { data } = await page<{ data: string }>("Page.captureScreenshot", { format: "webp", quality: 60 });
    if (shot.offline) await page("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    if (blocked.length) throw new Error(`Se bloqueó una escritura en ${shot.url}: ${blocked.join(", ")}`);
    writeFileSync(join(OUT, shot.file), Buffer.from(data, "base64"));
    console.log(`${shot.file} ← ${shot.url} (${shot.as ?? "sin sesión"})`);
  }

  // Sizes, and files no guide uses any more.
  const wanted = new Set(shots.map((s) => s.file));
  for (const f of readdirSync(OUT)) if (f.endsWith(".webp") && !wanted.has(f)) unlinkSync(join(OUT, f));
  let total = 0;
  for (const f of wanted) {
    const size = statSync(join(OUT, f)).size;
    total += size;
    if (size > MAX_FILE) warnings.push(`${f} pesa ${Math.round(size / 1024)} KB (máx. 120 KB)`);
  }
  if (total > MAX_TOTAL) warnings.push(`Total ${(total / 1024 / 1024).toFixed(2)} MB (máx. 3 MB)`);
  console.log(`${wanted.size} capturas, ${Math.round(total / 1024)} KB en total`);
  for (const w of warnings) console.warn(`Aviso: ${w}`);
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (sessionIds.length)
      await db
        .delete(sessions)
        .where(inArray(sessions.id, sessionIds))
        .catch((e: unknown) => console.error("No se borraron las sesiones temporales", e));
    ws?.send(JSON.stringify({ id: 0, method: "Browser.close" }));
    ws?.close();
    chrome?.kill();
    await pool.end();
    await sleep(500); // Chrome releases the profile folder
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
