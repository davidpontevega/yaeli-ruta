import { test } from "node:test";
import assert from "node:assert/strict";
import { buildOrderCatalog, CATALOG_LIMITS, type CatalogRows } from "./order-catalog";

const rows = (): CatalogRows => ({
  routes: [
    { id: "r2", name: "Sur", nextVisit: "2026-12-01" },
    { id: "r1", name: "Norte", nextVisit: "2026-11-30" },
  ],
  customers: [
    { id: "c3", name: "Bodega Sol", routeId: "r2", routeOrder: 1, address: null },
    { id: "c2", name: "Bodega Luz", routeId: "r1", routeOrder: 2, address: "Av. 2" },
    { id: "c1", name: "Bodega Ana", routeId: "r1", routeOrder: 1, address: "Av. 1" },
  ],
  packagings: [
    { productId: "p2", productName: "Azúcar", sku: "AZ", packagingId: "k3", packagingName: "kilo", factor: 1, price: 400 },
    { productId: "p1", productName: "Arroz", sku: "AR", packagingId: "k2", packagingName: "saco", factor: 50, price: 15000 },
    { productId: "p1", productName: "Arroz", sku: "AR", packagingId: "k1", packagingName: "kilo", factor: 1, price: 350 },
  ],
  special: [
    { customerId: "c1", packagingId: "k2", price: 14000 },
    { customerId: "c1", packagingId: "k3", price: 380 },
    { customerId: "cX", packagingId: "k2", price: 1 }, // customer not in the catalog
    { customerId: "c2", packagingId: "kX", price: 1 }, // packaging not in the catalog
  ],
});

test("orders routes, customers by route and visit, products by name and packagings by factor", () => {
  const c = buildOrderCatalog(rows())!;
  assert.deepEqual(
    c.routes.map((r) => r.id),
    ["r1", "r2"],
  );
  assert.deepEqual(
    c.customers.map((x) => x.id),
    ["c1", "c2", "c3"],
  );
  assert.deepEqual(
    c.products.map((p) => [p.name, p.packagings.map((k) => k.id)]),
    [
      ["Arroz", ["k1", "k2"]],
      ["Azúcar", ["k3"]],
    ],
  );
});

test("special prices are sparse and only for known customers and packagings", () => {
  assert.deepEqual(buildOrderCatalog(rows())!.special, { c1: { k2: 14000, k3: 380 } });
});

test("null when over the limits", () => {
  const many = <T>(x: T, n: number) => Array.from({ length: n }, () => x);
  const r = rows();
  assert.notEqual(buildOrderCatalog({ ...r, customers: many(r.customers[0], CATALOG_LIMITS.customers) }), null);
  assert.equal(buildOrderCatalog({ ...r, customers: many(r.customers[0], CATALOG_LIMITS.customers + 1) }), null);
  assert.equal(buildOrderCatalog({ ...r, packagings: many(r.packagings[0], CATALOG_LIMITS.packagings + 1) }), null);
  assert.equal(buildOrderCatalog({ ...r, special: many(r.special[0], CATALOG_LIMITS.special + 1) }), null);
});

test("no cost or margin field leaks, even if rows carry them", () => {
  const dirty = { costo: 900, averageCost: 900, lastCost: 900, costo_promedio: 900, marginPct: 15, "margen%": 40 };
  const r = rows();
  const c = buildOrderCatalog({
    routes: r.routes.map((x) => ({ ...x, ...dirty })),
    customers: r.customers.map((x) => ({ ...x, ...dirty })),
    packagings: r.packagings.map((x) => ({ ...x, ...dirty })),
    special: r.special.map((x) => ({ ...x, ...dirty })),
  });
  const keys: string[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        keys.push(k);
        walk(x);
      }
  };
  walk(c);
  assert.ok(keys.length > 0);
  for (const k of keys) assert.doesNotMatch(k, /cost|costo|margin|margen|%/i, k);
});
