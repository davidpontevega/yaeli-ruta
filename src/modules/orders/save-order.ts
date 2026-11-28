import "server-only";
import { eq } from "drizzle-orm";
import { audit, type Tx } from "@/server/db";
import { customers, orderItems, orders } from "@/server/db/schema";
import { orderTotal, priceFor } from "@/lib/order-math";
import { addDays, todayInLima } from "@/modules/inventory";
import { specialPriceMap } from "@/modules/customers";
import { sellablePackagings } from "./queries";
import { sheetOf } from "./deliver";
import type { OrderInput } from "./schemas";

const MAX_DAYS_AHEAD = 365;
const MAX_TOTAL = 2_000_000_000;

export const inRoute = (n: number) => `El pedido está en ruta (hoja #${n})`;

/** Thrown inside the order transaction so nothing is saved; the message is shown to the user. */
export class OrderError extends Error {}

/**
 * Creates (no `id`) or edits a PENDIENTE order inside the caller's transaction, at the DB's current prices, with its audit.
 * Throws OrderError (caller rolls back). `extra` is added to the audit details.
 */
export async function saveOrderInTx(tx: Tx, o: OrderInput, actorId: string, extra?: Record<string, unknown>) {
  const today = todayInLima();
  if (o.deliveryOn < today) throw new OrderError("La fecha de entrega no puede ser pasada");
  if (o.deliveryOn > addDays(today, MAX_DAYS_AHEAD)) throw new OrderError("La fecha de entrega es demasiado lejana");

  // Lock order: order first, then products (same as deliverOrder), so the two never deadlock.
  // Editing: the customer comes from the order in the DB, never from the JSON (or another customer's prices would apply).
  let customerId = o.customerId;
  let movesDate = false;
  let number = 0;
  if (o.id) {
    const [cur] = await tx
      .select({ status: orders.status, customerId: orders.customerId, deliveryOn: orders.deliveryOn, sheetId: orders.sheetId, number: orders.number })
      .from(orders)
      .where(eq(orders.id, o.id))
      .for("update");
    if (!cur) throw new OrderError("El pedido no existe");
    if (cur.status !== "PENDIENTE") throw new OrderError("El pedido ya no está pendiente");
    const sheet = await sheetOf(tx, cur.sheetId);
    if (sheet?.status === "EN_RUTA") throw new OrderError(inRoute(sheet.number));
    customerId = cur.customerId;
    movesDate = cur.deliveryOn !== o.deliveryOn;
    number = cur.number;
  }
  // Prices come from the DB, never from the form.
  const packs = await sellablePackagings(
    tx,
    o.lines.map((l) => l.packagingId),
  );
  if (packs.length !== o.lines.length) throw new OrderError("Hay productos inactivos o eliminados; quítalos del pedido");
  const special = await specialPriceMap(customerId, tx);
  const priceOf = new Map(packs.map((p) => [p.id, priceFor({ id: p.id, salePrice: p.price }, special).price]));
  const items = o.lines.map((l) => ({ ...l, price: priceOf.get(l.packagingId)! }));
  const total = orderTotal(items);
  if (total > MAX_TOTAL) throw new OrderError("El total del pedido es demasiado alto"); // pedidos.total is a 32-bit integer
  let orderId = o.id;
  if (orderId) {
    // Another date leaves its delivery sheet (the sheet is for one date).
    await tx
      .update(orders)
      .set({ deliveryOn: o.deliveryOn, total, ...(movesDate && { sheetId: null }) })
      .where(eq(orders.id, orderId));
    await tx.delete(orderItems).where(eq(orderItems.orderId, orderId));
  } else {
    const [c] = await tx.select({ active: customers.active }).from(customers).where(eq(customers.id, customerId));
    if (!c?.active) throw new OrderError("El cliente no existe o está inactivo");
    [{ id: orderId, number }] = await tx
      .insert(orders)
      .values({ customerId, deliveryOn: o.deliveryOn, total, userId: actorId })
      .returning({ id: orders.id, number: orders.number });
  }
  await tx.insert(orderItems).values(items.map((i) => ({ ...i, orderId: orderId! })));
  await audit(tx, {
    actorId,
    action: o.id ? "order.update" : "order.create",
    entity: "order",
    entityId: orderId,
    details: { total, lines: items.length, ...extra },
  });
  return { orderId, number, total, deliveryOn: o.deliveryOn };
}
