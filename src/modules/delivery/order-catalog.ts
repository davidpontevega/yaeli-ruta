// What a phone keeps to take orders without signal (spec 026). Pure.
// Built field by field (allowlist): costs and margins never reach the phone even if a row carries them.

export const CATALOG_LIMITS = { customers: 2000, packagings: 3000, special: 10000 };

export type CatalogRows = {
  routes: { id: string; name: string; nextVisit: string }[];
  customers: { id: string; name: string; routeId: string; routeOrder: number; address: string | null }[];
  packagings: { productId: string; productName: string; sku: string; packagingId: string; packagingName: string; factor: number; price: number }[];
  special: { customerId: string; packagingId: string; price: number }[];
};

export type OrderCatalog = {
  routes: { id: string; name: string; nextVisit: string }[];
  customers: { id: string; name: string; routeId: string; routeOrder: number; address: string | null }[];
  products: { id: string; name: string; sku: string; packagings: { id: string; name: string; factor: number; price: number }[] }[];
  special: Record<string, Record<string, number>>; // customerId → packagingId → price (céntimos)
};

/** Routes by name, customers by route then visit order, products by name (packagings by factor). Null when too big to keep on a phone. */
export function buildOrderCatalog(rows: CatalogRows): OrderCatalog | null {
  if (
    rows.customers.length > CATALOG_LIMITS.customers ||
    rows.packagings.length > CATALOG_LIMITS.packagings ||
    rows.special.length > CATALOG_LIMITS.special
  )
    return null;
  const routes = rows.routes.map((r) => ({ id: r.id, name: r.name, nextVisit: r.nextVisit })).sort((a, b) => a.name.localeCompare(b.name, "es"));
  const routeAt = new Map(routes.map((r, i) => [r.id, i]));
  const customers = rows.customers
    .filter((c) => routeAt.has(c.routeId))
    .map((c) => ({ id: c.id, name: c.name, routeId: c.routeId, routeOrder: c.routeOrder, address: c.address }))
    .sort((a, b) => routeAt.get(a.routeId)! - routeAt.get(b.routeId)! || a.routeOrder - b.routeOrder || a.name.localeCompare(b.name, "es"));
  const byProduct = new Map<string, OrderCatalog["products"][number]>();
  for (const p of rows.packagings) {
    let x = byProduct.get(p.productId);
    if (!x) byProduct.set(p.productId, (x = { id: p.productId, name: p.productName, sku: p.sku, packagings: [] }));
    x.packagings.push({ id: p.packagingId, name: p.packagingName, factor: p.factor, price: p.price });
  }
  const products = [...byProduct.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
  for (const p of products) p.packagings.sort((a, b) => a.factor - b.factor);
  const known = new Set(rows.packagings.map((p) => p.packagingId));
  const customerIds = new Set(customers.map((c) => c.id));
  const special: OrderCatalog["special"] = {};
  for (const s of rows.special)
    if (customerIds.has(s.customerId) && known.has(s.packagingId)) (special[s.customerId] ??= {})[s.packagingId] = s.price;
  return { routes, customers, products, special };
}
