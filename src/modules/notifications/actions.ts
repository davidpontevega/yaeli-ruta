"use server";

import { and, eq } from "drizzle-orm";
import { audit, db } from "@/server/db";
import { pushSubscriptions } from "@/server/db/schema";
import { requireUser } from "@/server/auth";
import type { FormState } from "@/lib/form-state";
import { getAlertCounts } from "@/modules/inventory";
import { ALL_GOOD } from "./daily-alert";
import { alertFor, pushConfigured, sendPush } from "./push";
import { listPushSubscriptions } from "./queries";
import { endpointSchema, pushSubscriptionSchema } from "./schemas";

/** Upsert by endpoint: reassigns the phone to the current user and re-creates rows deleted by a 410. Also runs on every Inicio visit. */
export async function savePushSubscription(sub: unknown): Promise<FormState> {
  const me = await requireUser("DUENO");
  const input = pushSubscriptionSchema.safeParse(sub);
  if (!input.success) return { error: "Este celular devolvió datos de aviso inválidos" };
  const { endpoint, keys } = input.data;
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ userId: pushSubscriptions.userId, p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, endpoint));
    // Unchanged (the usual Inicio visit): no write, no audit row.
    if (row && row.userId === me.id && row.p256dh === keys.p256dh && row.auth === keys.auth) return;
    await tx
      .insert(pushSubscriptions)
      .values({ userId: me.id, endpoint, ...keys })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId: me.id, ...keys } });
    // Never the endpoint or keys in the audit log.
    await audit(tx, { actorId: me.id, action: "push.subscribe", entity: "user", entityId: me.id });
  });
  return { ok: "Avisos activados" };
}

/** "Desactivar": deletes this phone's row, only if it belongs to the current user. */
export async function deletePushSubscription(endpoint: unknown): Promise<FormState> {
  const me = await requireUser("DUENO");
  const input = endpointSchema.safeParse(endpoint);
  if (!input.success) return { error: "Datos inválidos" };
  await db.transaction(async (tx) => {
    const gone = await tx
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.endpoint, input.data), eq(pushSubscriptions.userId, me.id)))
      .returning({ id: pushSubscriptions.id });
    if (gone.length) await audit(tx, { actorId: me.id, action: "push.unsubscribe", entity: "user", entityId: me.id });
  });
  return { ok: "Avisos desactivados" };
}

/** "Probar aviso": today's real message (or "Todo en orden hoy") to the current user's phones. */
export async function sendTestPush(): Promise<FormState> {
  const me = await requireUser("DUENO");
  if (!pushConfigured()) return { error: "Los avisos no están configurados en el servidor" };
  const [counts, subs] = await Promise.all([getAlertCounts(), listPushSubscriptions(me.id)]);
  if (!subs.length) return { error: "No hay celulares con avisos activos. Toca Desactivar y vuelve a activarlos." };
  const r = await sendPush(subs, alertFor(counts, me.role, me.hiddenMenus) ?? ALL_GOOD);
  if (!r.sent) return { error: "No se pudo enviar el aviso. Toca Desactivar y vuelve a activarlos." };
  return { ok: "Aviso enviado: debe llegar en unos segundos" };
}
