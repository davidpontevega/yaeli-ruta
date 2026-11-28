import { createHash, timingSafeEqual } from "node:crypto";
import { sendDailyAlerts } from "@/modules/notifications";

const noStore = { "Cache-Control": "no-store" };
const fail = (status: number, error: string) => Response.json({ error }, { status, headers: noStore });
// Hashing first gives equal lengths, so timingSafeEqual never throws and the length doesn't leak.
const digest = (s: string) => createHash("sha256").update(s).digest();

/** Vercel Cron, 7:00 Lima (vercel.json): the morning alert to owners' phones (spec 027). */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  if (!secret || !timingSafeEqual(digest(header), digest(`Bearer ${secret}`))) return fail(401, "No autorizado");
  const result = await sendDailyAlerts();
  if (!result) return fail(503, "Avisos no configurados");
  return Response.json(result, { headers: noStore });
}
