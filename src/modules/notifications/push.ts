import "server-only";
import { inArray } from "drizzle-orm";
import { WebPushError, sendNotification, setVapidDetails } from "web-push";
import { db } from "@/server/db";
import { pushSubscriptions, type Role } from "@/server/db/schema";
import { canSee } from "@/lib/menus";
import { getAlertCounts } from "@/modules/inventory";
import { dailyAlert, type Alert } from "./daily-alert";
import { listPushSubscriptions } from "./queries";

type Sub = { endpoint: string; p256dh: string; auth: string };
type Counts = Parameters<typeof dailyAlert>[0];

let ready: boolean | undefined;

/** VAPID keys set (env vars, spec 027)? Without them nothing is sent. */
export function pushConfigured(): boolean {
  if (ready !== undefined) return ready;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  ready = false;
  if (pub && priv && subject) {
    try {
      setVapidDetails(subject, pub, priv);
      ready = true;
    } catch {
      // Never log the keys: only that they are malformed.
      console.error("VAPID mal configurado: revisa VAPID_SUBJECT, NEXT_PUBLIC_VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY");
    }
  }
  return ready;
}

/** Today's message for one user: only the parts of screens they see. */
export const alertFor = (counts: Counts, role: Role, hidden: readonly string[]): Alert | null =>
  dailyAlert(counts, { expiry: canSee("/vencimientos", role, hidden), stock: canSee("/stock", role, hidden) });

// 404/410 = the phone dropped the subscription (unsubscribed, app removed): the row is useless.
const isGone = (e: unknown) => e instanceof WebPushError && (e.statusCode === 404 || e.statusCode === 410);
// Only the status or error name: WebPushError carries the endpoint, which must never reach the logs.
const describe = (e: unknown) => (e instanceof WebPushError ? `HTTP ${e.statusCode}` : e instanceof Error ? e.name : "error");

/** Sends one payload to each phone; deletes subscriptions the push service says are gone. */
export async function sendPush(subs: Sub[], payload: Alert) {
  if (!pushConfigured()) throw new Error("Avisos no configurados");
  const body = JSON.stringify(payload);
  const results = await Promise.allSettled(
    subs.map((s) => sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 12 * 3600 })),
  );
  const errors = results.map((r) => (r.status === "rejected" ? (r.reason as unknown) : null));
  const gone = subs.filter((_, i) => isGone(errors[i])).map((s) => s.endpoint);
  if (gone.length) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.endpoint, gone));
  const failures = errors.filter((e) => e !== null && !isGone(e));
  for (const e of failures) console.error("Aviso no enviado:", describe(e));
  return { sent: results.length - gone.length - failures.length, removed: gone.length, failed: failures.length };
}

/** Vercel Cron, every morning: one count query, one message per owner, nothing to owners with nothing to say. null = VAPID not set. */
export async function sendDailyAlerts() {
  if (!pushConfigured()) return null;
  const [counts, subs] = await Promise.all([getAlertCounts(), listPushSubscriptions()]);
  const byUser = new Map<string, typeof subs>();
  for (const s of subs) byUser.set(s.userId, [...(byUser.get(s.userId) ?? []), s]);
  const total = { sent: 0, skipped: 0, removed: 0, failed: 0 };
  for (const userSubs of byUser.values()) {
    const alert = alertFor(counts, userSubs[0].role, userSubs[0].hiddenMenus);
    if (!alert) {
      total.skipped++;
      continue;
    }
    // One owner's failure must not stop the others.
    const r = await sendPush(userSubs, alert).catch((e: unknown) => {
      console.error("Aviso diario falló:", describe(e));
      return { sent: 0, removed: 0, failed: userSubs.length };
    });
    total.sent += r.sent;
    total.removed += r.removed;
    total.failed += r.failed;
  }
  return total;
}
