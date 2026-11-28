"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { audit, db } from "@/server/db";
import { orders } from "@/server/db/schema";
import { requireUser } from "@/server/auth";
import type { FormState } from "@/lib/form-state";
import { deliverySchema, orderSchema } from "./schemas";
import { inRoute, OrderError, saveOrderInTx } from "./save-order";
import { DeliveryError, deliverInTx, sheetOf } from "./deliver";

export async function saveOrder(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireUser("DUENO");
  let raw: unknown;
  try {
    raw = JSON.parse(String(form.get("data")));
  } catch {
    return { error: "Datos inválidos" };
  }
  const input = orderSchema.safeParse(raw);
  if (!input.success) return { error: input.error.issues[0].message };
  let saved: Awaited<ReturnType<typeof saveOrderInTx>>;
  try {
    saved = await db.transaction((tx) => saveOrderInTx(tx, input.data, me.id));
  } catch (e) {
    if (e instanceof OrderError) return { error: e.message };
    throw e;
  }
  revalidatePath("/pedidos");
  redirect(`/pedidos?fecha=${saved.deliveryOn}`);
}

export async function cancelOrder(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireUser("DUENO");
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return { error: "Pedido inválido" };
  const done = await db.transaction(async (tx) => {
    const [o] = await tx
      .select({ status: orders.status, deliveryOn: orders.deliveryOn, sheetId: orders.sheetId })
      .from(orders)
      .where(eq(orders.id, id.data))
      .for("update");
    if (o?.status !== "PENDIENTE") return "closed";
    const sheet = await sheetOf(tx, o.sheetId);
    if (sheet?.status === "EN_RUTA") return inRoute(sheet.number);
    await tx.update(orders).set({ status: "ANULADO" }).where(eq(orders.id, id.data));
    await audit(tx, { actorId: me.id, action: "order.cancel", entity: "order", entityId: id.data });
    return o;
  });
  if (done === "closed") return { error: "El pedido ya no está pendiente" };
  if (typeof done === "string") return { error: done };
  revalidatePath("/pedidos");
  redirect(`/pedidos?fecha=${done.deliveryOn}`);
}

/** Form: `orderId`, one `delivered_<packagingId>` per line, `paid` (S/) and `method`. Stock, charge and payment in one transaction. */
export async function deliverOrder(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireUser("DUENO");
  const lines = [...form.entries()]
    .filter(([k]) => k.startsWith("delivered_"))
    .map(([k, v]) => ({ packagingId: k.slice(10), delivered: String(v).trim() || "0" }));
  const input = deliverySchema.safeParse({ orderId: form.get("orderId"), lines, paid: form.get("paid") ?? "", method: form.get("method") });
  if (!input.success) return { error: input.error.issues[0].message };
  const { orderId } = input.data;

  let routeSheetId: string | undefined; // sheet EN_RUTA of the order: the payment belongs to it and we go back to it
  try {
    ({ routeSheetId } = await db.transaction((tx) => deliverInTx(tx, input.data, me.id)));
  } catch (e) {
    if (e instanceof DeliveryError) return { error: e.message };
    throw e;
  }
  revalidatePath("/pedidos");
  revalidatePath("/deudores");
  if (routeSheetId) {
    revalidatePath(`/reparto/${routeSheetId}`);
    redirect(`/reparto/${routeSheetId}`);
  }
  redirect(`/pedidos/${orderId}`);
}
