import "server-only";
import { audit, type Tx } from "@/server/db";
import type { PaymentMethod } from "@/server/db/schema";
import { formatSoles } from "@/lib/money";
import { addPayment, lockedBalance } from "./ledger";

/** Thrown inside the payment transaction so nothing is saved; the message is shown to the user. */
export class PaymentError extends Error {}

export type PaymentInput = { customerId: string; amount: number; method: PaymentMethod; sheetId?: string };

/**
 * Payment of an existing debt inside the caller's transaction: locks the customer, checks it doesn't exceed the current balance, ABONO and audit.
 * Throws PaymentError (caller rolls back). `extra` is added to the audit details.
 */
export async function registerPaymentInTx(
  tx: Tx,
  { customerId, amount, method, sheetId }: PaymentInput,
  actorId: string,
  extra?: Record<string, unknown>,
) {
  const balance = await lockedBalance(tx, customerId);
  if (balance === null) throw new PaymentError("El cliente no existe");
  if (amount > balance) throw new PaymentError(balance > 0 ? `El cliente debe ${formatSoles(balance)}` : "El cliente no tiene deuda");
  await addPayment(tx, { customerId, amount, method, userId: actorId, sheetId });
  await audit(tx, {
    actorId,
    action: "account.payment",
    entity: "customer",
    entityId: customerId,
    details: sheetId ? { amount, method, sheetId, ...extra } : { amount, method, ...extra },
  });
}
