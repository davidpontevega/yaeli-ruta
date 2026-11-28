import "server-only";
import { eq } from "drizzle-orm";
import { db, isForeignKeyViolation, type Tx } from "@/server/db";
import { deliverySheets, offlineOps, orders } from "@/server/db/schema";
import type { CurrentUser } from "@/server/auth";
import { canSee } from "@/lib/menus";
import { deliverInTx, DeliveryError, OrderError, saveOrderInTx } from "@/modules/orders";
import type { OfflineOpInput } from "./schemas";
import type { SyncResult } from "./offline-queue";

type Me = Pick<CurrentUser, "id" | "role" | "hiddenMenus">;
type DeliverInput = Exclude<OfflineOpInput, { kind: "order" }>;
type OrderInput = Extract<OfflineOpInput, { kind: "order" }>;

/** Thrown when the op id is already stored: the tx did nothing and has nothing to roll back. */
class Duplicate extends Error {}

/** Stores the op id first; a re-sent op finds it. Two concurrent uploads of the same id: the PK makes the second wait and then find the row. */
async function claim(tx: Tx, id: string, me: Me, orderId: string | null) {
  const [row] = await tx.insert(offlineOps).values({ id, userId: me.id, orderId }).onConflictDoNothing().returning({ id: offlineOps.id });
  if (!row) throw new Duplicate();
}

async function deliver(tx: Tx, me: Me, op: DeliverInput) {
  await claim(tx, op.id, me, op.orderId);
  const [o] = await tx.select({ status: orders.status, sheetId: orders.sheetId }).from(orders).where(eq(orders.id, op.orderId)).for("update");
  const [sheet] = await tx
    .select({ status: deliverySheets.status, driverId: deliverySheets.driverId })
    .from(deliverySheets)
    .where(eq(deliverySheets.id, op.sheetId));
  if (o?.sheetId !== op.sheetId || sheet?.status !== "EN_RUTA")
    throw new DeliveryError("La hoja ya se liquidó; el dueño debe entregarlo desde Pedidos");
  if (me.role === "REPARTIDOR" && sheet.driverId !== me.id) throw new DeliveryError("Esta hoja no es tuya");
  if (o.status !== "PENDIENTE") throw new DeliveryError("El pedido ya no está pendiente");
  await deliverInTx(tx, op, me.id, { offline: true, opId: op.id });
}

/** New order (spec 026): same rules and server prices as /pedidos/nuevo; the op row points to the order once it exists. */
async function order(tx: Tx, me: Me, op: OrderInput) {
  await claim(tx, op.id, me, null);
  if (!canSee("/pedidos/nuevo", me.role, me.hiddenMenus)) throw new OrderError("No puedes tomar pedidos");
  const saved = await saveOrderInTx(tx, { customerId: op.customerId, deliveryOn: op.deliveryOn, lines: op.lines }, me.id, {
    offline: true,
    opId: op.id,
  });
  await tx.update(offlineOps).set({ orderId: saved.orderId }).where(eq(offlineOps.id, op.id));
  return saved;
}

/**
 * Uploads deliveries and new orders made without signal, in order, each one in its own transaction.
 * The op id is stored first: a re-sent op is "duplicate" and changes nothing; a rejected one rolls back, id included, so a retry is evaluated again.
 */
export async function syncOps(me: Me, ops: OfflineOpInput[]): Promise<SyncResult[]> {
  const results: SyncResult[] = [];
  for (const op of ops) {
    try {
      if (op.kind === "order") {
        const { number, total } = await db.transaction((tx) => order(tx, me, op));
        results.push({ id: op.id, result: "ok", number, total });
      } else {
        await db.transaction((tx) => deliver(tx, me, op));
        results.push({ id: op.id, result: "ok" });
      }
    } catch (e) {
      if (e instanceof Duplicate) results.push({ id: op.id, result: "duplicate" });
      else if (e instanceof DeliveryError || e instanceof OrderError) results.push({ id: op.id, result: "rejected", reason: e.message });
      // The order id of a delivery doesn't exist (FK of operaciones_offline).
      else if (isForeignKeyViolation(e)) results.push({ id: op.id, result: "rejected", reason: "El pedido no existe" });
      else throw e;
    }
  }
  return results;
}
