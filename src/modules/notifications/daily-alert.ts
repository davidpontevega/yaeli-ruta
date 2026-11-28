export type Alert = { title: string; body: string; url: string };

/** Sent by "Probar aviso" when nothing needs attention today. */
export const ALL_GOOD: Alert = { title: "Todo en orden hoy", body: "Nada vencido, nada por vencer esta semana y nada por acabarse.", url: "/" };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Morning alert from today's counts (only counts, never costs). Each part shows only if > 0 and the user sees its screen.
 * null = nothing to say: send nothing.
 */
export function dailyAlert(counts: { expired: number; within7: number; lowStock: number }, see: { expiry: boolean; stock: boolean }): Alert | null {
  const expiry = see.expiry
    ? [
        counts.expired > 0 && plural(counts.expired, "lote vencido", "lotes vencidos"),
        counts.within7 > 0 && `${plural(counts.within7, "lote vence", "lotes vencen")} esta semana`,
      ].filter((p) => p !== false)
    : [];
  const stock = see.stock && counts.lowStock > 0 ? [`${plural(counts.lowStock, "producto", "productos")} por acabarse`] : [];
  if (!expiry.length && !stock.length) return null;
  const url = !stock.length ? "/vencimientos" : !expiry.length ? "/stock?falta=1" : "/";
  return { title: "Revisa hoy", body: [...expiry, ...stock].join(" · "), url };
}
