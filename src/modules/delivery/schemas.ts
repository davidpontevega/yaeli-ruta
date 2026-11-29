import { z } from "zod";
import { MAX_AMOUNT } from "@/lib/money";
import { solesSchema } from "@/lib/money-schema";
import { PAYMENT_METHOD_IDS } from "@/lib/payment";
import { deliverySchema, orderSchema } from "@/modules/orders";

export const createSheetSchema = z.object({
  routeId: z.uuid("Elige una ruta"),
  date: z.iso.date("Fecha inválida"),
  vehicleId: z.uuid("Elige un vehículo"),
  driverId: z.uuid("Repartidor inválido").optional(), // empty = the owner delivers
});

export const sheetIdSchema = z.object({ sheetId: z.uuid("Hoja inválida") });

export const sheetDriverSchema = sheetIdSchema.extend({ driverId: z.uuid("Repartidor inválido").optional() });

export const sheetOrderSchema = sheetIdSchema.extend({ orderId: z.uuid("Pedido inválido") });

export const settleSchema = sheetIdSchema.extend({ declared: solesSchema });

// Delivery saved on the phone without signal (spec 025). `paid` already in céntimos. Queues from before spec 026 have no `kind`.
const deliverOpSchema = z.object({
  kind: z.literal("deliver").optional(),
  id: z.uuid(),
  sheetId: z.uuid(),
  orderId: z.uuid(),
  lines: deliverySchema.shape.lines,
  paid: z.number().int().min(0),
  method: z.enum(PAYMENT_METHOD_IDS),
});
// New order taken without signal (spec 026): the same fields as the online form; `id` is the op's, never an order to edit.
const orderOpSchema = orderSchema.omit({ id: true }).extend({ kind: z.literal("order"), id: z.uuid() });

// Payment of old debt without signal (spec 028). `amount` already in céntimos; `sheetId` null = not tied to a sheet (owner only).
const paymentOpSchema = z.object({
  kind: z.literal("payment"),
  id: z.uuid(),
  customerId: z.uuid(),
  amount: z.number().int().min(1).max(MAX_AMOUNT),
  method: z.enum(PAYMENT_METHOD_IDS),
  sheetId: z.uuid().nullable(),
});

export const offlineOpSchema = z.union([deliverOpSchema, orderOpSchema, paymentOpSchema]);
export type OfflineOpInput = z.infer<typeof offlineOpSchema>;

export const syncSchema = z.object({ ops: z.array(offlineOpSchema).min(1).max(50) });
