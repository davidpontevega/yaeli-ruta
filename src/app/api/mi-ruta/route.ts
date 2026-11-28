import { getCurrentUser } from "@/server/auth";
import { canSee } from "@/lib/menus";
import { todayInLima } from "@/modules/inventory";
import { getMyRoute, getOrderCatalog, type RouteSnapshot } from "@/modules/delivery";

const noStore = { "Cache-Control": "no-store" };
const fail = (status: number, error: string) => Response.json({ error }, { status, headers: noStore });

/** Today's sheets for the phone to keep offline (spec 024), plus the sale catalog when the user can take orders (spec 026). */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return fail(401, "Sesión vencida; vuelve a entrar");
  if (!canSee("/mi-ruta", me.role, me.hiddenMenus)) return fail(403, "No tienes acceso a Mi ruta de hoy");
  const today = todayInLima();
  const canOrder = canSee("/pedidos/nuevo", me.role, me.hiddenMenus);
  const [sheets, catalog] = await Promise.all([getMyRoute(me, today), canOrder ? getOrderCatalog(today) : null]);
  const body: RouteSnapshot = { downloadedAt: new Date().toISOString(), userId: me.id, sheets, canOrder, catalog };
  return Response.json(body, { headers: noStore });
}
