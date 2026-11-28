import { z } from "zod";

/** `PushSubscription.toJSON()` from the browser (spec 027). */
export const pushSubscriptionSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(2000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

export const endpointSchema = z.string().min(1).max(2000);
