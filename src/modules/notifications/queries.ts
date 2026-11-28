import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { pushSubscriptions, users } from "@/server/db/schema";

/** Phones of active owners (spec 027: only the owner gets the alert); one user's only when `userId` is given. */
export function listPushSubscriptions(userId?: string) {
  return db
    .select({
      userId: users.id,
      role: users.role,
      hiddenMenus: users.hiddenMenus,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
    })
    .from(pushSubscriptions)
    .innerJoin(users, eq(users.id, pushSubscriptions.userId))
    .where(and(eq(users.active, true), eq(users.role, "DUENO"), userId ? eq(users.id, userId) : undefined));
}
