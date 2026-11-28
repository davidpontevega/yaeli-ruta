// Deliveries (spec 025) and new orders (spec 026) saved on the phone without signal, waiting to be uploaded. Pure: no IndexedDB, no fetch.
import { formatSoles } from "@/lib/money";
import type { PAYMENT_METHOD_IDS } from "@/lib/payment";
import { MAX_QTY, type Line } from "@/lib/order-math";
import type { RouteOrder, RouteSheet } from "./route-snapshot";

type BaseOp = {
  id: string;
  userId: string;
  at: string; // ISO, when it was saved
  state: "pending" | "sent" | "rejected";
  reason?: string;
  customerName: string; // only for the cards: the order or customer may be gone by then
};

/** Delivery of an order of a sheet (spec 025). Queues saved before spec 026 have no `kind`. */
export type DeliverOp = BaseOp & {
  kind?: "deliver";
  sheetId: string;
  orderId: string;
  lines: { packagingId: string; delivered: number }[];
  paid: number; // céntimos
  method: (typeof PAYMENT_METHOD_IDS)[number];
  orderNumber: number;
};

/** New order taken without signal (spec 026). `total` = at the downloaded prices; `number`/`serverTotal` come back when uploaded. */
export type OrderOp = BaseOp & {
  kind: "order";
  customerId: string;
  deliveryOn: string;
  lines: Line[];
  total: number;
  number?: number;
  serverTotal?: number;
};

export type OfflineOp = DeliverOp | OrderOp;

export const isDeliver = (o: OfflineOp): o is DeliverOp => o.kind !== "order";

export type SyncResult = { id: string; result: "ok" | "duplicate" | "rejected"; reason?: string; number?: number; total?: number };

/** YYYY-MM-DD in Lima. */
export const limaDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Lima" });

/** Total of what is delivered, at the order's prices (céntimos). */
export function deliveredTotal(order: RouteOrder, lines: DeliverOp["lines"]) {
  const qty = new Map(lines.map((l) => [l.packagingId, l.delivered]));
  return order.lines.reduce((s, l) => s + (qty.get(l.packagingId) ?? 0) * l.price, 0);
}

/** Same checks (and texts) as the server's delivery; null when it is valid. `debt` = what the customer owed before. */
export function validateOp(order: RouteOrder, debt: number, op: Pick<DeliverOp, "lines" | "paid">): string | null {
  const qty = new Map(op.lines.map((l) => [l.packagingId, l.delivered]));
  if (order.lines.length !== qty.size || order.lines.some((l) => !qty.has(l.packagingId))) return "El pedido cambió; recarga la página";
  const over = order.lines.find((l) => qty.get(l.packagingId)! > l.quantity);
  if (over) return `No puedes entregar más de lo pedido en ${over.product}`;
  if (order.lines.some((l) => qty.get(l.packagingId)! < 0)) return "Cantidad inválida";
  if (!order.lines.some((l) => qty.get(l.packagingId)! > 0)) return "No hay nada que entregar; anula el pedido";
  const maxPaid = Math.max(0, debt + deliveredTotal(order, op.lines));
  if (op.paid > maxPaid) return `Lo pagado no puede pasar de ${formatSoles(maxPaid)}`;
  return null;
}

/**
 * The sheets as they will be once the queue is uploaded: each op marks its order ENTREGADO and moves the customer's debt.
 * Only orders still PENDIENTE in the snapshot are touched, so a sheet downloaded after the upload is not counted twice. Rejected ops and new orders don't apply.
 */
export function applyQueue(sheets: RouteSheet[], ops: OfflineOp[]): RouteSheet[] {
  const byOrder = new Map(
    ops
      .filter(isDeliver)
      .filter((o) => o.state !== "rejected")
      .map((o) => [o.orderId, o]),
  );
  return sheets.map((s) => ({
    ...s,
    customers: s.customers.map((c) => {
      let debt = c.debt;
      const orders = c.orders.map((o) => {
        const op = byOrder.get(o.id);
        if (!op || o.status !== "PENDIENTE") return o;
        const total = deliveredTotal(o, op.lines);
        debt += total - op.paid;
        return {
          ...o,
          status: "ENTREGADO" as const,
          total,
          lines: o.lines.map((l) => ({ ...l, quantity: op.lines.find((x) => x.packagingId === l.packagingId)?.delivered ?? 0 })),
        };
      });
      return { ...c, debt, orders };
    }),
  }));
}

/** Server answers → ops (an uploaded new order keeps its number and server total): ok/duplicate are uploaded, rejected keep the reason. Ops without an answer stay as they were. */
export function applyResults(ops: OfflineOp[], results: SyncResult[]): OfflineOp[] {
  const of = new Map(results.map((r) => [r.id, r]));
  return ops.map((o) => {
    const r = of.get(o.id);
    if (!r) return o;
    if (r.result === "rejected") return { ...o, state: "rejected", reason: r.reason };
    if (isDeliver(o)) return { ...o, state: "sent", reason: undefined };
    return { ...o, state: "sent", reason: undefined, number: r.number ?? o.number, serverTotal: r.total ?? o.serverTotal };
  });
}

export const ownOps = (ops: OfflineOp[], userId: string) => ops.filter((o) => o.userId === userId);

/** Uploaded ops saved before `today` (YYYY-MM-DD, Lima): nothing left to show, can be deleted. */
export const staleSent = (ops: OfflineOp[], today: string) => ops.filter((o) => o.state === "sent" && limaDay(new Date(o.at)) < today);

/** Same rules (and texts) as orderSchema and saveOrder's date check; null when it is valid. `today` = YYYY-MM-DD, Lima. */
export function validateOrderOp(op: Pick<OrderOp, "lines" | "deliveryOn">, today: string): string | null {
  if (!op.lines.length) return "Agrega al menos un producto";
  if (op.lines.length > 80) return "Máximo 80 líneas";
  if (op.lines.some((l) => !Number.isInteger(l.quantity) || l.quantity < 1)) return "Cantidad mínima 1";
  if (op.lines.some((l) => l.quantity > MAX_QTY)) return `Cantidad máxima ${MAX_QTY}`;
  if (new Set(op.lines.map((l) => l.packagingId)).size !== op.lines.length) return "Producto repetido";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(op.deliveryOn)) return "Fecha de entrega inválida";
  if (op.deliveryOn < today) return "La fecha de entrega no puede ser pasada";
  return null;
}
