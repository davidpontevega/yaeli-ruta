import { getCurrentUser } from "@/server/auth";
import { canSee } from "@/lib/menus";
import { todayInLima } from "@/modules/inventory";
import { getDebtors, getMyRoute, getOrderCatalog, type RouteSnapshot } from "@/modules/delivery";

const noStore = { "Cache-Control": "no-store" };
const fail = (status: number, error: string) => Response.json({ error }, { status, headers: noStore });

/** Today's sheets for the phone to keep offline (spec 024), the sale catalog when the user can take orders (spec 026) and who owes (spec 028). */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return fail(401, "Sesión vencida; vuelve a entrar");
  if (!canSee("/mi-ruta", me.role, me.hiddenMenus)) return fail(403, "No tienes acceso a Mi ruta de hoy");
  // Stamped before reading: a payment uploaded before this instant is in the data (the phone stops subtracting it, spec 028).
  const downloadedAt = new Date().toISOString();
  const today = todayInLima();
  const canOrder = canSee("/pedidos/nuevo", me.role, me.hiddenMenus);
  const [sheets, catalog] = await Promise.all([getMyRoute(me, today), canOrder ? getOrderCatalog(today) : null]);
  const { canCollect, debtors } = await getDebtors(me, sheets);
  const body: RouteSnapshot = { downloadedAt, userId: me.id, sheets, canOrder, catalog, canCollect, debtors };
  return Response.json(body, { headers: noStore });
}
