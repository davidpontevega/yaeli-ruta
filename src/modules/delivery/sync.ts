import "server-only";
import { eq } from "drizzle-orm";
import { db, isForeignKeyViolation, type Tx } from "@/server/db";
import { customers, deliverySheets, offlineOps, orders } from "@/server/db/schema";
import type { CurrentUser } from "@/server/auth";
import { canSee } from "@/lib/menus";
import { deliverInTx, DeliveryError, OrderError, saveOrderInTx } from "@/modules/orders";
import { PaymentError, registerPaymentInTx } from "@/modules/accounts";
import type { OfflineOpInput } from "./schemas";
import type { SyncResult } from "./offline-queue";

type Me = Pick<CurrentUser, "id" | "role" | "hiddenMenus">;
type DeliverInput = Exclude<OfflineOpInput, { kind: "order" | "payment" }>;
type OrderInput = Extract<OfflineOpInput, { kind: "order" }>;
type PaymentInput = Extract<OfflineOpInput, { kind: "payment" }>;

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
 * Payment of old debt (spec 028): same rule as "Registrar cobro". Tied to a sheet → it must be EN_RUTA, of the customer's route and the user's
 * (the owner's = without driver); its cash goes to that sheet's settlement. Without a sheet only who sees Clientes may collect.
 */
async function payment(tx: Tx, me: Me, op: PaymentInput) {
  await claim(tx, op.id, me, null);
  if (op.sheetId) {
    const [sheet] = await tx
      .select({ status: deliverySheets.status, driverId: deliverySheets.driverId, routeId: deliverySheets.routeId })
      .from(deliverySheets)
      .where(eq(deliverySheets.id, op.sheetId))
      .for("share"); // settling locks the sheet for update: it waits for this payment, or this payment sees LIQUIDADA
    if (sheet?.status !== "EN_RUTA") throw new PaymentError("La hoja ya se liquidó; el dueño debe registrar el cobro desde Clientes");
    const [c] = await tx.select({ routeId: customers.routeId }).from(customers).where(eq(customers.id, op.customerId));
    if (!c) throw new PaymentError("El cliente no existe");
    if (sheet.driverId !== me.id && !(me.role === "DUENO" && sheet.driverId === null)) throw new PaymentError("Esta hoja no es tuya");
    if (c.routeId !== sheet.routeId) throw new PaymentError("El cliente no es de la ruta de esta hoja");
  } else if (!canSee("/clientes", me.role, me.hiddenMenus)) throw new PaymentError("Solo puedes cobrar a clientes de tu hoja en ruta");
  const { customerId, amount, method } = op;
  await registerPaymentInTx(tx, { customerId, amount, method, sheetId: op.sheetId ?? undefined }, me.id, { offline: true, opId: op.id });
}

/** When an op id was stored (a duplicate payment's original upload). */
async function storedAt(id: string) {
  const [row] = await db.select({ at: offlineOps.createdAt }).from(offlineOps).where(eq(offlineOps.id, id));
  return row?.at.toISOString();
}

/**
 * Uploads deliveries, new orders and debt payments made without signal, in order, each one in its own transaction.
 * The op id is stored first: a re-sent op is "duplicate" and changes nothing; a rejected one rolls back, id included, so a retry is evaluated again.
 */
export async function syncOps(me: Me, ops: OfflineOpInput[]): Promise<SyncResult[]> {
  const results: SyncResult[] = [];
  for (const op of ops) {
    try {
      if (op.kind === "payment") {
        await db.transaction((tx) => payment(tx, me, op));
        // Server time after the commit: a download stamped later already has it (spec 028).
        results.push({ id: op.id, result: "ok", at: new Date().toISOString() });
      } else if (op.kind === "order") {
        const { number, total } = await db.transaction((tx) => order(tx, me, op));
        results.push({ id: op.id, result: "ok", number, total });
      } else {
        await db.transaction((tx) => deliver(tx, me, op));
        results.push({ id: op.id, result: "ok" });
      }
    } catch (e) {
      if (e instanceof Duplicate) results.push({ id: op.id, result: "duplicate", ...(op.kind === "payment" && { at: await storedAt(op.id) }) });
      else if (e instanceof DeliveryError || e instanceof OrderError || e instanceof PaymentError)
        results.push({ id: op.id, result: "rejected", reason: e.message });
      // The order id of a delivery doesn't exist (FK of operaciones_offline).
      else if (isForeignKeyViolation(e)) results.push({ id: op.id, result: "rejected", reason: "El pedido no existe" });
      else throw e;
    }
  }
  return results;
}
