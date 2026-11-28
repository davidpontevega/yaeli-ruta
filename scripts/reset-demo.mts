// WIPES every business table (all but `usuarios` and `sesiones`) and fills them with a fictional, consistent demo.
// Always writes a JSON backup first. Dry run by default; --apply does the wipe + seed in ONE transaction.
// Usage: npx tsx --env-file=.env.local scripts/reset-demo.mts [--apply]
// Mirrors the app's writes (receiveGoods, saveOrderInTx, createSheet/loadVehicle/deliverInTx/settleSheet, saveInitialDebts,
// registerPayment, addToPurchaseList) in memory with the same pure helpers, then bulk-inserts the result.
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { getTableName, is, sql } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import * as s from "../src/server/db/schema";
import { fefoPick, type StockLot } from "../src/lib/fefo";
import { orderTotal, priceFor } from "../src/lib/order-math";
import { toBaseUnits, weightedAverageCost } from "../src/modules/inventory/stock-math";
import { addDays, daysUntil, todayInLima } from "../src/modules/inventory/expiry";
import { SALES_WINDOW_DAYS, targetStock } from "../src/modules/inventory/coverage";
import { biggestPackaging, missingToOrder } from "../src/modules/purchases/purchase-math";
import { buildPicking } from "../src/modules/delivery/picking";
import { returnPlan } from "../src/modules/delivery/settlement";

const APPLY = process.argv.includes("--apply");
const BACKUP_ROOT = String.raw`C:\Users\AKGDEV025\AppData\Local\Temp\claude\8c8836c66c5381ed\c77b289b-a553-4241-a616-ba1d337a5560\scratchpad`;
const KEEP = ["usuarios", "sesiones"];
// Listed explicitly (checked below against the schema and the live DB, so a new table can't be missed or wiped by surprise).
const WIPE = [
  "auditoria", "ubicaciones", "categorias", "marcas", "productos", "fotos_producto", "presentaciones", "lotes", "stock",
  "movimientos_stock", "proveedores", "recepciones", "recepcion_items", "alias_lectura", "rutas", "clientes", "precios_cliente",
  "hojas_ruta", "pedidos", "pedido_items", "operaciones_offline", "movimientos_cuenta", "compras", "compra_items", "suscripciones_push",
];

// ── Demo content ────────────────────────────────────────────────────────────

type P = [sku: string, name: string, cat: string, brand: string, unit: string, price: number, others: [string, number, number][]];
const PRODUCTS: P[] = [
  ["GAL-001", "Galleta Soda Field 34g", "Galletas", "Field", "paquete", 0.5, [["pack x6", 6, 2.7], ["caja", 60, 25]]],
  ["GAL-002", "Galleta Casino Menta 43g", "Galletas", "Field", "paquete", 0.7, [["pack x6", 6, 3.9], ["caja", 48, 29]]],
  ["GAL-003", "Galleta Vainilla Field 54g", "Galletas", "Field", "paquete", 0.7, [["pack x6", 6, 3.9]]],
  ["GAL-004", "Galleta Oreo 36g", "Galletas", "Mondelez", "paquete", 0.9, [["pack x6", 6, 5], ["caja", 72, 57]]],
  ["GAL-006", "Chocman 30g", "Galletas", "Costa", "unidad", 0.8, [["display", 12, 9], ["caja", 96, 68]]],
  ["GOL-001", "Chocolate Sublime Clásico 30g", "Golosinas", "Nestlé", "unidad", 2, [["display", 24, 44]]],
  ["GOL-002", "Chocolate Princesa 30g", "Golosinas", "Nestlé", "unidad", 1.8, [["display", 24, 40]]],
  ["GOL-003", "Caramelo Halls Mentol x9", "Golosinas", "Mondelez", "barra", 1, [["display", 12, 11]]],
  ["GOL-005", "Caramelos Ambrosoli surtidos 100u", "Golosinas", "Molitalia", "bolsa", 6.5, [["caja", 12, 75]]],
  ["LIM-001", "Detergente Bolívar 850g", "Limpieza", "Alicorp", "bolsa", 9.5, [["fardo", 12, 108]]],
  ["LIM-002", "Detergente Bolívar 160g", "Limpieza", "Alicorp", "bolsa", 1.9, [["tira", 12, 21]]],
  ["LIM-003", "Detergente Opal 900g", "Limpieza", "Alicorp", "bolsa", 7.5, [["fardo", 12, 85]]],
  ["LIM-004", "Detergente Ace 160g", "Limpieza", "P&G", "bolsa", 1.8, [["tira", 12, 20]]],
  ["LIM-005", "Detergente Ariel 750g", "Limpieza", "P&G", "bolsa", 11, [["fardo", 12, 125]]],
  ["LIM-006", "Lavavajilla Sapolio limón 180g", "Limpieza", "Intradevco", "pote", 2.5, [["caja", 24, 56]]],
  ["LIM-007", "Lejía Sapolio 1L", "Limpieza", "Intradevco", "botella", 3.2, [["caja", 15, 45]]],
  ["LIM-008", "Jabón de lavar Bolívar 190g", "Limpieza", "Alicorp", "barra", 3.2, [["caja", 50, 150]]],
  ["BEB-001", "Pañal Huggies Active Sec G x40", "Cuidado del bebé", "Kimberly-Clark", "paquete", 52, [["bulto", 4, 200]]],
  ["BEB-002", "Pañal Huggies Active Sec XG x36", "Cuidado del bebé", "Kimberly-Clark", "paquete", 52, [["bulto", 4, 200]]],
  ["BEB-003", "Pañal Babysec Ultra M x50", "Cuidado del bebé", "Protisa", "paquete", 32, [["bulto", 4, 124]]],
  ["BEB-004", "Pañal Babysec Ultra G x46", "Cuidado del bebé", "Protisa", "paquete", 34, [["bulto", 4, 132]]],
  ["BEB-005", "Toallitas húmedas Huggies x48", "Cuidado del bebé", "Kimberly-Clark", "paquete", 6.5, [["caja", 24, 148]]],
  ["PER-001", "Papel higiénico Elite x4", "Cuidado personal", "Protisa", "paquete", 4.8, [["fardo", 12, 56]]],
  ["PER-002", "Pasta dental Colgate Triple Acción 75ml", "Cuidado personal", "Colgate-Palmolive", "unidad", 3.8, [["display", 12, 44]]],
  ["PER-003", "Jabón Palmolive 120g", "Cuidado personal", "Colgate-Palmolive", "unidad", 2.5, [["display", 12, 29]]],
  ["PER-005", "Papel higiénico Suave x4", "Cuidado personal", "Kimberly-Clark", "paquete", 4.5, [["fardo", 12, 52]]],
  ["ABA-001", "Aceite Primor 900ml", "Abarrotes", "Alicorp", "botella", 9.5, [["caja", 12, 110]]],
  ["ABA-002", "Arroz Costeño 750g", "Abarrotes", "Costeño", "bolsa", 4.2, [["fardo", 12, 49]]],
  ["ABA-003", "Fideo Don Vittorio Spaghetti 450g", "Abarrotes", "Alicorp", "bolsa", 3.8, [["fardo", 20, 74]]],
  ["ABA-004", "Leche Gloria evaporada 400g", "Abarrotes", "Gloria", "lata", 4.1, [["pack x6", 6, 24], ["caja", 48, 190]]],
  ["ABA-005", "Fideo Molitalia Tallarín 500g", "Abarrotes", "Molitalia", "bolsa", 3.5, [["fardo", 20, 66]]],
  ["ABA-006", "Leche Gloria UHT entera 1L", "Abarrotes", "Gloria", "unidad", 5.2, [["paquete x12", 12, 58]]],
  ["ABA-007", "Yogurt Gloria fresa 1L", "Abarrotes", "Gloria", "botella", 6.9, [["paquete x6", 6, 39]]],
  ["BEV-001", "Inca Kola 500ml", "Bebidas", "Lindley", "botella", 2.3, [["paquete", 12, 26]]],
  ["BEV-003", "Big Cola 3L", "Bebidas", "AJE", "botella", 6.5, [["paquete", 6, 37]]],
  ["BEV-004", "Agua San Luis sin gas 625ml", "Bebidas", "Lindley", "botella", 1.2, [["paquete", 15, 16.5]]],
  ["BEV-005", "Cerveza Cristal 650ml", "Bebidas", "Backus", "botella", 5.5, [["caja", 12, 62]]],
  ["BEV-006", "Cerveza Pilsen Callao 630ml", "Bebidas", "Backus", "botella", 5.5, [["caja", 12, 62]]],
  ["BEV-007", "Cerveza Cusqueña Dorada 620ml", "Bebidas", "Backus", "botella", 6.5, [["caja", 12, 74]]],
  ["BEV-008", "Agua San Mateo sin gas 600ml", "Bebidas", "Backus", "botella", 1.3, [["paquete", 15, 17.5]]],
  ["BEV-009", "Guaraná Backus 500ml", "Bebidas", "Backus", "botella", 2, [["paquete", 12, 22]]],
];
const MARGIN: Record<string, number> = { "Cuidado del bebé": 10, Bebidas: 12 };
const FLOOR_OF: Record<string, string> = {
  Bebidas: "Piso 1", Abarrotes: "Piso 1", Limpieza: "Piso 2", "Cuidado personal": "Piso 2",
  Galletas: "Piso 3", Golosinas: "Piso 3", "Cuidado del bebé": "Piso 3",
};
const NO_EXPIRY = (sku: string, cat: string) => cat === "Limpieza" || ["BEB-001", "BEB-002", "BEB-003", "BEB-004", "PER-001", "PER-005"].includes(sku);

const SUPPLIERS: { name: string; phone: string; brands: string[]; doc: string; day: number }[] = [
  { name: "Alicorp", phone: "016150800", brands: ["Alicorp"], doc: "F001-0048213", day: -21 },
  { name: "Gloria", phone: "014707170", brands: ["Gloria"], doc: "F002-0119354", day: -14 },
  { name: "Backus", phone: "013113000", brands: ["Backus"], doc: "F003-0275108", day: -10 },
  { name: "Kimberly-Clark", phone: "016184000", brands: ["Kimberly-Clark"], doc: "F001-0093377", day: -7 },
  { name: "Molitalia", phone: "015130300", brands: ["Molitalia", "Costa"], doc: "F004-0031546", day: -4 },
];

// Expiry (days from today) of the opening-inventory lot: 2 expired, 3 within 7 days, 4 within 30. The rest expire later.
const NEAR: Record<string, number> = { "GAL-002": -4, "ABA-007": -2, "ABA-006": 3, "GOL-001": 5, "GAL-004": 6, "GAL-001": 12, "GOL-002": 16, "BEV-001": 22, "ABA-004": 27 };
// Boxes (biggest packaging) in the opening inventory / in the supplier purchase. Low ones end below the minimum on purpose.
const INIT: Record<string, number> = { "BEV-001": 12, "GOL-003": 1, "LIM-003": 2, "BEV-007": 3, "ABA-003": 1, "BEV-005": 8, "BEV-006": 6 };
const INIT_BASE: Record<string, number> = { "BEB-002": 6 }; // 6 loose packs (below the 12 minimum)
const BUY: Record<string, number> = { "LIM-003": 0, "BEV-007": 0, "ABA-003": 0, "BEB-002": 0, "BEV-005": 10, "BEV-006": 8 };
const SHELF_LIFE: Record<string, number> = { "ABA-007": 33, "ABA-006": 120 }; // days from purchase

type RouteDef = { name: string; customers: { name: string; phone: string; address: string; reference?: string; limit?: number }[] };
const ROUTES: RouteDef[] = [
  {
    name: "Quiches",
    customers: [
      { name: "Bodega Doña Rosa", phone: "943215870", address: "Jr. Bolognesi 120, Quiches", reference: "Frente a la plaza de armas", limit: 500 },
      { name: "Minimarket El Cruce", phone: "951384620", address: "Av. Sihuas 305, Quiches", reference: "Cruce a Chingalpo" },
      { name: "Bodega San Martín", phone: "962507314", address: "Jr. San Martín 48, Quiches", limit: 400 },
      { name: "Comercial Yupanqui", phone: "938741256", address: "Jr. Libertad 210, Quiches", reference: "Al costado del colegio" },
      { name: "Bodega Los Andes", phone: "975126480", address: "Barrio Alto s/n, Quiches", limit: 300 },
    ],
  },
  {
    name: "Huacrachuco",
    customers: [
      { name: "Minimarket Marañón", phone: "942883105", address: "Jr. Comercio 214, Huacrachuco", reference: "Esquina con Jr. Lima", limit: 2000 },
      { name: "Bodega La Esperanza", phone: "967410523", address: "Jr. Huánuco 87, Huacrachuco", limit: 300 },
      { name: "Comercial Huamán e Hijos", phone: "954620718", address: "Av. Marañón 450, Huacrachuco", reference: "Cerca al mercado" },
      { name: "Bodega Santa Rosa", phone: "981057346", address: "Jr. Santa Rosa 132, Huacrachuco", limit: 600 },
      { name: "Tienda El Paisa", phone: "936274981", address: "Jr. Progreso 19, Huacrachuco" },
    ],
  },
  {
    name: "Sihuas",
    customers: [
      { name: "Bodega Señor de Pomallucay", phone: "945318207", address: "Jr. 28 de Julio 301, Sihuas", reference: "A una cuadra de la iglesia" },
      { name: "Minimarket Sihuas Plaza", phone: "958702634", address: "Plaza de Armas 12, Sihuas" },
      { name: "Bodega Doña Julia", phone: "973640159", address: "Jr. Bolívar 77, Sihuas", limit: 400 },
      { name: "Comercial Rosales", phone: "940285613", address: "Av. Progreso 560, Sihuas", reference: "Salida a Huacrachuco", limit: 1500 },
      { name: "Bodega El Chasqui", phone: "968153047", address: "Jr. Ancash 205, Sihuas" },
    ],
  },
];
// [customer, sku, packaging name, special price in soles]
const SPECIAL: [string, string, string, number][] = [
  ["Comercial Yupanqui", "BEV-001", "paquete", 25],
  ["Comercial Yupanqui", "LIM-001", "fardo", 105],
  ["Minimarket Marañón", "BEV-005", "caja", 60],
  ["Minimarket Marañón", "BEV-006", "caja", 60],
  ["Minimarket Marañón", "ABA-001", "caja", 107],
  ["Comercial Rosales", "ABA-004", "caja", 185],
];
const INITIAL_DEBTS: [string, number][] = [
  ["Bodega Doña Rosa", 85.5], ["Bodega Los Andes", 40], ["Bodega La Esperanza", 230], ["Bodega Santa Rosa", 120], ["Bodega El Chasqui", 65],
];

type L = [sku: string, pack: string, qty: number];
type Pay = { amount: number | "full"; method: s.PaymentMethod };
type OrderDef = { customer: string; lines: L[]; pay?: Pay; partial?: Record<string, number> };
const SHEETS: { route: string; day: number; vehicle: string; byDriver: boolean; shortCash?: number; orders: OrderDef[] }[] = [
  {
    route: "Huacrachuco", day: -9, vehicle: "Camión", byDriver: false,
    orders: [
      { customer: "Minimarket Marañón", lines: [["BEV-005", "caja", 3], ["BEV-006", "caja", 2], ["ABA-001", "caja", 1], ["LIM-001", "fardo", 1]], pay: { amount: "full", method: "EFECTIVO" } },
      { customer: "Bodega La Esperanza", lines: [["ABA-004", "caja", 1], ["GAL-001", "caja", 1], ["LIM-002", "tira", 2]], pay: { amount: 50, method: "EFECTIVO" } },
      { customer: "Comercial Huamán e Hijos", lines: [["BEB-001", "bulto", 1], ["BEB-005", "caja", 1], ["PER-001", "fardo", 1]], pay: { amount: "full", method: "YAPE" } },
      { customer: "Bodega Santa Rosa", lines: [["BEV-001", "paquete", 2], ["GOL-001", "display", 1], ["ABA-002", "fardo", 1]], partial: { "BEV-001": 1 }, pay: { amount: "full", method: "EFECTIVO" } },
    ],
  },
  {
    route: "Quiches", day: -4, vehicle: "Furgón", byDriver: true, shortCash: 2,
    orders: [
      { customer: "Bodega Doña Rosa", lines: [["ABA-003", "fardo", 1], ["ABA-001", "botella", 6]], pay: { amount: 100, method: "EFECTIVO" } },
      { customer: "Bodega San Martín", lines: [["LIM-001", "bolsa", 6], ["LIM-008", "caja", 1], ["GAL-006", "display", 2]] },
      { customer: "Comercial Yupanqui", lines: [["BEV-001", "paquete", 3], ["LIM-001", "fardo", 1]], pay: { amount: "full", method: "EFECTIVO" } },
    ],
  },
  {
    route: "Sihuas", day: -1, vehicle: "Furgón", byDriver: true,
    orders: [
      { customer: "Bodega Señor de Pomallucay", lines: [["BEV-007", "caja", 2], ["BEV-008", "paquete", 2]], pay: { amount: "full", method: "EFECTIVO" } },
      { customer: "Minimarket Sihuas Plaza", lines: [["BEB-003", "bulto", 1], ["PER-002", "display", 1], ["GOL-002", "display", 1]], pay: { amount: "full", method: "PLIN" } },
      { customer: "Comercial Rosales", lines: [["ABA-004", "caja", 1], ["ABA-006", "paquete x12", 1], ["ABA-005", "fardo", 1]], pay: { amount: 150, method: "EFECTIVO" } },
    ],
  },
];
// Delivered at the office (no sheet).
const OFFICE: (OrderDef & { day: number })[] = [
  { day: -18, customer: "Comercial Huamán e Hijos", lines: [["LIM-005", "fardo", 1], ["LIM-003", "fardo", 1]], pay: { amount: "full", method: "EFECTIVO" } },
  { day: -12, customer: "Bodega Doña Julia", lines: [["GAL-004", "caja", 1], ["GOL-005", "caja", 1]] },
  { day: -7, customer: "Minimarket El Cruce", lines: [["BEV-005", "caja", 2], ["BEV-004", "paquete", 2]], pay: { amount: "full", method: "EFECTIVO" } },
];
const OFFICE_PAYMENTS: [day: number, customer: string, soles: number, method: s.PaymentMethod][] = [
  [-8, "Bodega La Esperanza", 100, "YAPE"],
  [-2, "Bodega San Martín", 60, "EFECTIVO"],
];
const CANCELLED: (OrderDef & { day: number })[] = [{ day: -2, customer: "Tienda El Paisa", lines: [["BEV-003", "paquete", 2]] }];
// Today's sheet (PREPARANDO, the owner delivers) and pending orders for the next route days.
const TODAY_SHEET = {
  route: "Quiches", vehicle: "Furgón",
  orders: [
    { customer: "Bodega Doña Rosa", lines: [["GAL-004", "caja", 1], ["BEV-001", "paquete", 2], ["LIM-002", "tira", 1]] },
    { customer: "Minimarket El Cruce", lines: [["BEV-005", "caja", 2], ["BEV-006", "caja", 1], ["ABA-002", "fardo", 1]] },
    { customer: "Bodega San Martín", lines: [["GOL-001", "display", 1], ["ABA-006", "paquete x12", 1], ["PER-003", "display", 1]] },
    { customer: "Comercial Yupanqui", lines: [["BEV-001", "paquete", 2], ["LIM-001", "fardo", 1], ["ABA-001", "caja", 1]] },
  ] as OrderDef[],
};
const PENDING: (OrderDef & { day: number })[] = [
  { day: 2, customer: "Minimarket Marañón", lines: [["BEV-005", "caja", 3], ["BEV-006", "caja", 3], ["BEV-008", "paquete", 2]] },
  { day: 2, customer: "Bodega Santa Rosa", lines: [["ABA-004", "caja", 1], ["GAL-006", "display", 2]] },
  { day: 2, customer: "Bodega La Esperanza", lines: [["LIM-001", "bolsa", 6], ["ABA-002", "bolsa", 6]] },
  { day: 3, customer: "Bodega Los Andes", lines: [["BEB-004", "paquete", 2], ["PER-001", "fardo", 1]] },
  { day: 4, customer: "Bodega Doña Julia", lines: [["GAL-003", "pack x6", 4], ["GOL-005", "bolsa", 3]] },
  { day: 4, customer: "Bodega El Chasqui", lines: [["BEV-003", "paquete", 1], ["BEV-004", "paquete", 1]] },
];

// ── In-memory build (same rules as the app) ─────────────────────────────────

const cent = (soles: number) => Math.round(soles * 100);
const isoWeekday = (date: string) => ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
/** Lima wall-clock time of a date. Today's events never land in the future. */
const at = (date: string, hhmm: string) => new Date(Math.min(Date.parse(`${date}T${hhmm}:00-05:00`), Date.now() - 60_000));

type Ins<T extends PgTable> = T["$inferInsert"];
function buildPlan(ownerId: string, driverId: string | null) {
  const today = todayInLima();
  const D = (n: number) => addDays(today, n);
  const R = {
    locations: [] as Ins<typeof s.locations>[], categories: [] as Ins<typeof s.categories>[], brands: [] as Ins<typeof s.brands>[],
    suppliers: [] as Ins<typeof s.suppliers>[], products: [] as Ins<typeof s.products>[], packagings: [] as Ins<typeof s.packagings>[],
    routes: [] as Ins<typeof s.routes>[], customers: [] as Ins<typeof s.customers>[], customerPrices: [] as Ins<typeof s.customerPrices>[],
    lots: [] as Ins<typeof s.lots>[], receipts: [] as Ins<typeof s.receipts>[], receiptItems: [] as Ins<typeof s.receiptItems>[],
    purchases: [] as Ins<typeof s.purchases>[], purchaseItems: [] as Ins<typeof s.purchaseItems>[],
    deliverySheets: [] as Ins<typeof s.deliverySheets>[], orders: [] as Ins<typeof s.orders>[], orderItems: [] as Ins<typeof s.orderItems>[],
    stockMovements: [] as Ins<typeof s.stockMovements>[], stockLevels: [] as Ins<typeof s.stockLevels>[],
    accountMovements: [] as Ins<typeof s.accountMovements>[], auditLog: [] as Ins<typeof s.auditLog>[],
  };
  const uid = () => randomUUID();

  // Locations: the 3 floors + the 2 vehicles (furgón and camión, PLAN §8).
  const loc = new Map<string, { id: string; name: string; type: s.LocationType }>();
  for (const [name, type, capacityKg] of [["Piso 1", "ALMACEN", null], ["Piso 2", "ALMACEN", null], ["Piso 3", "ALMACEN", null], ["Furgón", "VEHICULO", 1500], ["Camión", "VEHICULO", 4000]] as const) {
    const l = { id: uid(), name, type };
    loc.set(name, l);
    R.locations.push({ ...l, capacityKg: capacityKg ?? null });
  }
  const floorNames = ["Piso 1", "Piso 2", "Piso 3"];
  const catId = new Map([...new Set(PRODUCTS.map((p) => p[2]))].map((n) => [n, uid()]));
  const brandId = new Map([...new Set(PRODUCTS.map((p) => p[3]))].map((n) => [n, uid()]));
  catId.forEach((id, name) => R.categories.push({ id, name }));
  brandId.forEach((id, name) => R.brands.push({ id, name }));
  const supplierId = new Map(SUPPLIERS.map((x) => [x.name, uid()]));
  for (const x of SUPPLIERS) R.suppliers.push({ id: supplierId.get(x.name)!, name: x.name, phone: x.phone, createdAt: at(D(-28), "09:00") });

  type Pack = { id: string; name: string; factor: number; salePrice: number };
  type Prod = { row: Ins<typeof s.products> & { id: string }; i: number; cat: string; brand: string; packs: Pack[]; cost: number; supplier?: string };
  const prod = new Map<string, Prod>();
  const prodById = new Map<string, Prod>();
  PRODUCTS.forEach(([sku, name, cat, brand, unit, price, others], i) => {
    const id = uid();
    const packs: Pack[] = [{ id: uid(), name: unit, factor: 1, salePrice: cent(price) }, ...others.map(([n, factor, pr]) => ({ id: uid(), name: n, factor, salePrice: cent(pr) }))];
    const marginPct = MARGIN[cat] ?? 15;
    // Cost from the cheapest per-unit price (the box), so every packaging covers its margin (same as seed-demo-stock).
    const cost = Math.floor(Math.min(...packs.map((k) => k.salePrice / k.factor)) / (1 + marginPct / 100));
    const big = biggestPackaging(packs)!;
    const row = { id, sku, name, categoryId: catId.get(cat)!, brandId: brandId.get(brand)!, baseUnit: unit, minStock: big.factor * 3, marginPct, averageCost: 0, lastCost: 0, supplierId: null as string | null, createdAt: at(D(-28), "08:00") };
    const p: Prod = { row, i, cat, brand, packs, cost, supplier: SUPPLIERS.find((x) => x.brands.includes(brand))?.name };
    prod.set(sku, p);
    prodById.set(id, p);
    R.products.push(row);
    for (const k of packs) R.packagings.push({ ...k, productId: id });
  });
  const pack = (sku: string, name: string) => {
    const k = prod.get(sku)?.packs.find((x) => x.name === name);
    if (!k) throw new Error(`Presentación desconocida: ${sku} ${name}`);
    return k;
  };

  // Stock engine: balances per location|lot, every change is a movement.
  const stock = new Map<string, number>();
  const lotOf = new Map<string, { id: string; productId: string; expiresOn: string | null }>(); // productId|expiry → lot
  const lotById = new Map<string, { id: string; productId: string; expiresOn: string | null }>();
  const locById = new Map([...loc.values()].map((l) => [l.id, l]));
  const move = (m: { type: "INGRESO" | "SALDO_INICIAL" | "VENTA" | "TRASLADO"; lotId: string; locationId: string; quantity: number; unitCost: number; documentId: string; createdAt: Date }) => {
    const k = `${m.locationId}|${m.lotId}`;
    const v = (stock.get(k) ?? 0) + m.quantity;
    if (v < 0) throw new Error("Stock negativo en el plan");
    stock.set(k, v);
    R.stockMovements.push({ id: uid(), ...m, userId: ownerId });
  };
  const rows = (productId: string, where: (l: { id: string; type: s.LocationType }) => boolean): StockLot[] =>
    [...stock].flatMap(([k, quantity]) => {
      const [locationId, lotId] = k.split("|");
      const lot = lotById.get(lotId)!;
      const l = locById.get(locationId)!;
      return lot.productId === productId && quantity > 0 && where(l) ? [{ lotId, locationId, locationName: l.name, expiresOn: lot.expiresOn, quantity }] : [];
    });
  const onHand = (productId: string) => rows(productId, () => true).reduce((a, r) => a + r.quantity, 0);

  // receiveGoods
  const receive = (when: Date, type: s.ReceiptType, supplier: string | null, document: string, lines: { sku: string; baseQty: number; expiresOn: string | null; floor: string }[]) => {
    const receiptId = uid();
    const sid = supplier ? supplierId.get(supplier)! : null;
    let total = 0;
    const items: { packagingId: string; quantity: number; cost: number }[] = [];
    for (const l of lines) {
      const p = prod.get(l.sku)!;
      const big = biggestPackaging(p.packs)!;
      const k = l.baseQty % big.factor === 0 ? big : p.packs[0];
      const quantity = l.baseQty / k.factor;
      const packCost = p.cost * k.factor;
      const qty = toBaseUnits(quantity, k.factor);
      const unitCost = packCost / k.factor;
      total += quantity * packCost;
      const avg = weightedAverageCost(onHand(p.row.id), p.row.averageCost!, qty, unitCost);
      let lot = lotOf.get(`${p.row.id}|${l.expiresOn}`);
      if (!lot) {
        lot = { id: uid(), productId: p.row.id, expiresOn: l.expiresOn };
        lotOf.set(`${p.row.id}|${l.expiresOn}`, lot);
        lotById.set(lot.id, lot);
        R.lots.push({ ...lot, createdAt: when });
      }
      const locationId = loc.get(l.floor)!.id;
      move({ type: type === "COMPRA" ? "INGRESO" : "SALDO_INICIAL", lotId: lot.id, locationId, quantity: qty, unitCost: Math.round(unitCost), documentId: receiptId, createdAt: when });
      R.receiptItems.push({ id: uid(), receiptId, packagingId: k.id, lotId: lot.id, locationId, quantity, cost: packCost });
      items.push({ packagingId: k.id, quantity, cost: packCost });
      p.row.averageCost = avg;
      p.row.lastCost = Math.round(unitCost);
      if (sid && !p.row.supplierId) p.row.supplierId = sid;
    }
    R.receipts.push({ id: receiptId, type, supplier, supplierId: sid, document, total, userId: ownerId, createdAt: when });
    return { receiptId, items, total };
  };

  // Opening inventory (taken from the notebook four weeks ago), one lot per product on its category's floor.
  const opening = D(-27);
  receive(at(opening, "09:00"), "SALDO_INICIAL", null, "Inventario inicial", PRODUCTS.map(([sku, , cat]) => {
    const p = prod.get(sku)!;
    const big = biggestPackaging(p.packs)!;
    const expiresOn = NO_EXPIRY(sku, cat) ? null : D(NEAR[sku] ?? 45 + ((p.i * 37) % 240));
    return { sku, baseQty: INIT_BASE[sku] ?? big.factor * (INIT[sku] ?? 4 + (p.i % 3)), expiresOn, floor: FLOOR_OF[cat] };
  }));

  // Supplier purchases; Backus came from a purchase list (RECIBIDA). Every 3rd product goes to the next floor.
  let purchaseNo = 0;
  for (const x of SUPPLIERS) {
    const day = D(x.day);
    const lines = PRODUCTS.filter((p) => x.brands.includes(p[3]) && (BUY[p[0]] ?? 1) > 0).map(([sku, , cat]) => {
      const p = prod.get(sku)!;
      const big = biggestPackaging(p.packs)!;
      const floor = p.i % 3 === 0 ? floorNames[(floorNames.indexOf(FLOOR_OF[cat]) + 1) % 3] : FLOOR_OF[cat];
      const expiresOn = NO_EXPIRY(sku, cat) ? null : addDays(day, SHELF_LIFE[sku] ?? 150 + ((p.i * 29) % 180));
      return { sku, baseQty: big.factor * (BUY[sku] ?? 4 + (p.i % 4)), expiresOn, floor };
    });
    const r = receive(at(day, "11:30"), "COMPRA", x.name, x.doc, lines);
    if (x.name === "Backus") {
      const id = uid();
      R.purchases.push({ id, number: ++purchaseNo, type: "ENVIA_PROVEEDOR", supplierId: supplierId.get(x.name)!, status: "RECIBIDA", receiptId: r.receiptId, userId: ownerId, createdAt: at(D(x.day - 2), "17:00") });
      for (const it of r.items) R.purchaseItems.push({ id: uid(), purchaseId: id, ...it, freight: 0 });
    }
    // Products of this supplier not in this purchase: the owner set the main supplier by hand (spec 011).
    for (const p of prod.values()) if (p.supplier === x.name) p.row.supplierId ??= supplierId.get(x.name)!;
  }

  // Routes and customers (days = weekdays of their sheets and pending orders).
  const dayOfRoute = new Map<string, Set<number>>();
  const addDay = (route: string, d: string) => dayOfRoute.set(route, (dayOfRoute.get(route) ?? new Set()).add(isoWeekday(d)));
  SHEETS.forEach((sh) => addDay(sh.route, D(sh.day)));
  addDay(TODAY_SHEET.route, today);
  const routeId = new Map(ROUTES.map((r) => [r.name, uid()]));
  const cust = new Map<string, { id: string; route: string; order: number }>();
  for (const r of ROUTES) r.customers.forEach((c, i) => cust.set(c.name, { id: uid(), route: r.name, order: i + 1 }));
  PENDING.forEach((o) => addDay(cust.get(o.customer)!.route, D(o.day)));
  for (const r of ROUTES) {
    R.routes.push({ id: routeId.get(r.name)!, name: r.name, days: [...dayOfRoute.get(r.name)!].sort(), createdAt: at(D(-28), "08:30") });
    for (const c of r.customers)
      R.customers.push({ id: cust.get(c.name)!.id, name: c.name, phone: c.phone, address: c.address, reference: c.reference ?? null, routeId: routeId.get(r.name)!, routeOrder: cust.get(c.name)!.order, creditLimit: c.limit ? cent(c.limit) : null, createdAt: at(D(-28), "08:45") });
  }
  const special = new Map<string, Record<string, number>>();
  for (const [c, sku, name, price] of SPECIAL) {
    const k = pack(sku, name);
    const customerId = cust.get(c)!.id;
    special.set(customerId, { ...special.get(customerId), [k.id]: cent(price) });
    R.customerPrices.push({ id: uid(), customerId, packagingId: k.id, price: cent(price) });
  }

  // Accounts: balance = sum of movements.
  const balance = new Map<string, number>();
  const account = (m: Omit<Ins<typeof s.accountMovements>, "id" | "userId">) => {
    balance.set(m.customerId, (balance.get(m.customerId) ?? 0) + m.amount);
    R.accountMovements.push({ id: uid(), ...m, userId: ownerId });
  };
  for (const [c, soles] of INITIAL_DEBTS) account({ customerId: cust.get(c)!.id, type: "SALDO_INICIAL", amount: cent(soles), date: opening, createdAt: at(opening, "12:00") });

  // Orders (saveOrderInTx: prices from the packaging or the customer's special price).
  let orderNo = 0;
  type Order = { row: Ins<typeof s.orders> & { id: string }; items: (Ins<typeof s.orderItems> & { id: string; quantity: number; price: number; packagingId: string })[]; def: OrderDef };
  const createOrder = (def: OrderDef, deliveryOn: string, created: Date): Order => {
    const customerId = cust.get(def.customer)!.id;
    const items = def.lines.map(([sku, name, quantity]) => {
      const k = pack(sku, name);
      return { id: uid(), orderId: "", packagingId: k.id, quantity, price: priceFor(k, special.get(customerId) ?? {}).price, delivered: null as number | null };
    });
    const row = { id: uid(), number: ++orderNo, customerId, deliveryOn, status: "PENDIENTE" as s.OrderStatus, total: orderTotal(items), userId: ownerId, sheetId: null as string | null, deliveredAt: null as Date | null, createdAt: created };
    items.forEach((i) => (i.orderId = row.id));
    R.orders.push(row);
    R.orderItems.push(...items);
    return { row, items, def };
  };
  const packById = new Map(R.packagings.map((k) => [k.id!, k]));
  // deliverInTx: stock out FEFO (from the vehicle when the sheet is EN_RUTA), charge, payment.
  const deliver = (o: Order, when: Date, sheetId?: string, vehicleId?: string) => {
    const skuOfPack = new Map(o.def.lines.map(([sku, name]) => [pack(sku, name).id, sku]));
    for (const i of o.items) i.delivered = o.def.partial?.[skuOfPack.get(i.packagingId)!] ?? i.quantity;
    const perProduct = new Map<string, number>();
    for (const i of o.items) {
      const k = packById.get(i.packagingId)!;
      perProduct.set(k.productId, (perProduct.get(k.productId) ?? 0) + toBaseUnits(i.delivered!, k.factor));
    }
    for (const [productId, qty] of [...perProduct].sort(([a], [b]) => a.localeCompare(b))) {
      const pick = fefoPick(rows(productId, (l) => (vehicleId ? l.id === vehicleId : l.type === "ALMACEN")), qty);
      if (!pick) throw new Error(`Falta stock para ${prodById.get(productId)!.row.sku} (pedido ${o.row.number})`);
      for (const p of pick) move({ type: "VENTA", lotId: p.lotId, locationId: p.locationId, quantity: -p.quantity, unitCost: prodById.get(productId)!.row.averageCost!, documentId: o.row.id, createdAt: when });
    }
    const total = o.items.reduce((a, i) => a + i.delivered! * i.price, 0);
    Object.assign(o.row, { status: "ENTREGADO", total, deliveredAt: when });
    const customerId = o.row.customerId;
    const paid = o.def.pay ? (o.def.pay.amount === "full" ? total : cent(o.def.pay.amount)) : 0;
    if (paid > Math.max(0, (balance.get(customerId) ?? 0) + total)) throw new Error(`Pago mayor a la deuda (pedido ${o.row.number})`);
    const date = o.row.deliveryOn;
    account({ customerId, type: "CARGO", amount: total, date, orderId: o.row.id, createdAt: when });
    if (paid > 0) account({ customerId, type: "ABONO", amount: -paid, date, method: o.def.pay!.method, sheetId: sheetId ?? null, createdAt: when });
  };

  let sheetNo = 0;
  const createSheet = (route: string, date: string, vehicle: string, driver: string | null, defs: OrderDef[], created: Date) => {
    const sheet = { id: uid(), number: ++sheetNo, date, routeId: routeId.get(route)!, vehicleId: loc.get(vehicle)!.id, userId: ownerId, driverId: driver, status: "PREPARANDO" as "PREPARANDO" | "EN_RUTA" | "LIQUIDADA", expectedCash: null as number | null, declaredCash: null as number | null, settledAt: null as Date | null, createdAt: created };
    R.deliverySheets.push(sheet);
    const os = defs.map((d, i) => createOrder(d, date, at(addDays(date, -1 - (i % 2)), `1${5 + i}:20`)));
    for (const o of os) o.row.sheetId = sheet.id;
    return { sheet, os };
  };

  // Past events in date order.
  const events: { day: number; run: () => void }[] = [];
  for (const o of OFFICE)
    events.push({ day: o.day, run: () => deliver(createOrder(o, D(o.day), at(D(o.day - 1), "16:10")), at(D(o.day), "10:40")) });
  for (const [day, c, soles, method] of OFFICE_PAYMENTS)
    events.push({
      day,
      run: () => {
        const customerId = cust.get(c)!.id;
        if (cent(soles) > (balance.get(customerId) ?? 0)) throw new Error(`${c} no debe tanto`);
        account({ customerId, type: "ABONO", amount: -cent(soles), date: D(day), method, createdAt: at(D(day), "16:30") });
      },
    });
  for (const o of CANCELLED)
    events.push({
      day: o.day,
      run: () => {
        createOrder(o, D(o.day), at(D(o.day - 3), "15:00")).row.status = "ANULADO";
      },
    });
  for (const sh of SHEETS)
    events.push({
      day: sh.day,
      run: () => {
        const date = D(sh.day);
        const { sheet, os } = createSheet(sh.route, date, sh.vehicle, sh.byDriver ? driverId : null, sh.orders, at(date, "06:30"));
        // loadVehicle: picking FEFO from the floors, TRASLADO floor → vehicle.
        const loadAt = at(date, "07:00");
        const lines = os.flatMap((o) => o.items.map((i) => {
          const k = packById.get(i.packagingId)!;
          return { productId: k.productId, productName: prodById.get(k.productId)!.row.name, quantity: i.quantity, factor: k.factor, weightGrams: null };
        }));
        const ids = [...new Set(lines.map((l) => l.productId))];
        const picking = buildPicking(lines, ids.flatMap((productId) => rows(productId, (l) => l.type === "ALMACEN").map((r) => ({ ...r, productId }))));
        if (picking.short.length) throw new Error(`Falta stock para cargar la hoja ${sheet.number}`);
        for (const f of picking.floors)
          for (const it of f.items) {
            const unitCost = prodById.get(it.productId)!.row.averageCost!;
            move({ type: "TRASLADO", lotId: it.lotId, locationId: f.locationId, quantity: -it.baseQty, unitCost, documentId: sheet.id, createdAt: loadAt });
            move({ type: "TRASLADO", lotId: it.lotId, locationId: sheet.vehicleId, quantity: it.baseQty, unitCost, documentId: sheet.id, createdAt: loadAt });
          }
        sheet.status = "EN_RUTA";
        os.forEach((o, i) => deliver(o, at(date, `${String(9 + i).padStart(2, "0")}:${i % 2 ? "45" : "15"}`), sheet.id, sheet.vehicleId));
        // settleSheet: what is left on the vehicle goes back to the floors it came from.
        const settleAt = at(date, "18:30");
        const net = new Map<string, number>();
        for (const m of R.stockMovements)
          if (m.documentId === sheet.id && m.type === "TRASLADO") net.set(`${m.lotId}|${m.locationId}`, (net.get(`${m.lotId}|${m.locationId}`) ?? 0) + m.quantity);
        const origins = [...net].filter(([, q]) => q < 0).map(([k, q]) => ({ lotId: k.split("|")[0], locationId: k.split("|")[1], quantity: -q }));
        const vehicle = origins.map((o) => ({ lotId: o.lotId, quantity: stock.get(`${sheet.vehicleId}|${o.lotId}`) ?? 0 }));
        const uniqueVehicle = [...new Map(vehicle.map((v) => [v.lotId, v])).values()];
        for (const l of returnPlan(uniqueVehicle, origins)) {
          const unitCost = prodById.get(lotById.get(l.lotId)!.productId)!.row.averageCost!;
          move({ type: "TRASLADO", lotId: l.lotId, locationId: sheet.vehicleId, quantity: -l.quantity, unitCost, documentId: sheet.id, createdAt: settleAt });
          move({ type: "TRASLADO", lotId: l.lotId, locationId: l.locationId, quantity: l.quantity, unitCost, documentId: sheet.id, createdAt: settleAt });
        }
        const expected = R.accountMovements.filter((m) => m.sheetId === sheet.id && m.type === "ABONO" && m.method === "EFECTIVO").reduce((a, m) => a - m.amount, 0);
        Object.assign(sheet, { status: "LIQUIDADA", expectedCash: expected, declaredCash: expected - cent(sh.shortCash ?? 0), settledAt: settleAt });
      },
    });
  events.sort((a, b) => a.day - b.day).forEach((e) => e.run());

  // Pending: today's sheet (PREPARANDO) and the next route days.
  createSheet(TODAY_SHEET.route, today, TODAY_SHEET.vehicle, null, TODAY_SHEET.orders, at(today, "07:30"));
  for (const o of PENDING) createOrder(o, D(o.day), at(D(Math.min(0, o.day - 3)), "17:15"));
  // Every pending order must be coverable by the warehouse (the app only warns; the demo shouldn't).
  const reserved = new Map<string, number>();
  for (const o of R.orders.filter((x) => x.status === "PENDIENTE"))
    for (const i of R.orderItems.filter((x) => x.orderId === o.id)) {
      const k = packById.get(i.packagingId)!;
      reserved.set(k.productId, (reserved.get(k.productId) ?? 0) + i.quantity * k.factor);
    }
  for (const [productId, q] of reserved)
    if (q > onHand(productId)) throw new Error(`Pedidos pendientes superan el stock de ${prodById.get(productId)!.row.sku}`);

  // "Pedir a proveedor": addToPurchaseList for every low/out product with a supplier, into one draft per supplier.
  const sold = new Map<string, number>();
  const since = Date.now() - SALES_WINDOW_DAYS * 86_400_000;
  for (const m of R.stockMovements)
    if (m.type === "VENTA" && m.createdAt!.getTime() >= since) {
      const pid = lotById.get(m.lotId)!.productId;
      sold.set(pid, (sold.get(pid) ?? 0) - m.quantity);
    }
  const draftOf = new Map<string, string>();
  const low: string[] = [];
  for (const p of prod.values()) {
    const total = onHand(p.row.id);
    if (total >= p.row.minStock!) continue;
    low.push(`${p.row.sku} ${total}/${p.row.minStock}${p.row.supplierId ? "" : " (sin proveedor)"}`);
    if (!p.row.supplierId) continue;
    let draft = draftOf.get(p.row.supplierId);
    if (!draft) {
      draft = uid();
      draftOf.set(p.row.supplierId, draft);
      R.purchases.push({ id: draft, number: ++purchaseNo, type: "ENVIA_PROVEEDOR", supplierId: p.row.supplierId, vehicleId: null, status: "BORRADOR", userId: ownerId, createdAt: at(today, "08:00") });
    }
    const big = biggestPackaging(p.packs)!;
    const quantity = Math.max(1, missingToOrder(total, Math.max(p.row.minStock!, targetStock(sold.get(p.row.id) ?? 0)), big.factor));
    const lastReceipt = R.receiptItems.findLast((x) => x.packagingId === big.id);
    R.purchaseItems.push({ id: uid(), purchaseId: draft, packagingId: big.id, quantity, cost: lastReceipt?.cost ?? p.row.lastCost! * big.factor, freight: 0 });
  }

  for (const [k, quantity] of stock) {
    const [locationId, lotId] = k.split("|");
    R.stockLevels.push({ locationId, lotId, quantity });
  }
  const buckets = { vencido: 0, "≤7 días": 0, "8–30 días": 0, "31+ días": 0, "sin vencimiento": 0 };
  for (const lot of lotById.values()) {
    if (!rows(lot.productId, () => true).some((r) => r.lotId === lot.id)) continue;
    const d = lot.expiresOn === null ? null : daysUntil(lot.expiresOn, today);
    buckets[d === null ? "sin vencimiento" : d < 0 ? "vencido" : d <= 7 ? "≤7 días" : d <= 30 ? "8–30 días" : "31+ días"]++;
  }
  const debts = [...balance].filter(([, b]) => b > 0).length;
  R.auditLog.push({ actorId: ownerId, action: "demo.reset", entity: "demo", details: { products: R.products.length, customers: R.customers.length, orders: R.orders.length } });
  return { R, low, buckets, debts, today };
}

// ── DB ──────────────────────────────────────────────────────────────────────

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL no está definida");
const pool = new Pool({ connectionString: url });
const db = drizzle(pool);
type Q = Pick<typeof db, "execute">;
const q = async <T,>(x: Q, query: string) => (await x.execute(sql.raw(query))).rows as T[];

async function checkTables() {
  const inSchema = (Object.values(s) as unknown[]).filter((v): v is PgTable => is(v, PgTable)).map((t) => getTableName(t)).sort();
  const inDb = (await q<{ t: string }>(db, `select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`)).map((r) => r.t).sort();
  const expected = [...WIPE, ...KEEP].sort();
  const same = (a: string[], b: string[]) => a.join() === b.join();
  if (!same(inSchema, expected) || !same(inDb, expected))
    throw new Error(`Las tablas cambiaron. Schema: ${inSchema.filter((t) => !expected.includes(t))} · BD: ${inDb.filter((t) => !expected.includes(t))} · faltan: ${expected.filter((t) => !inDb.includes(t))}`);
  // TRUNCATE ... CASCADE also empties every table with a FK to a wiped table: all of them must be wiped tables too.
  const fks = await q<{ src: string; dst: string }>(
    db,
    `select a.relname as src, b.relname as dst from pg_constraint c join pg_class a on a.oid = c.conrelid join pg_class b on b.oid = c.confrelid where c.contype = 'f' and c.connamespace = 'public'::regnamespace`,
  );
  const reach = fks.filter((f) => WIPE.includes(f.dst) && !WIPE.includes(f.src));
  if (reach.length) throw new Error(`CASCADE llegaría a: ${reach.map((f) => f.src).join(", ")}`);
}

async function backup(x: Q) {
  const dir = join(BACKUP_ROOT, `backup-${new Date().toISOString().replace(/[:.]/g, "-")}`);
  mkdirSync(dir, { recursive: true });
  const bytea = await q<{ t: string; c: string }>(x, `select table_name as t, column_name as c from information_schema.columns where table_schema = 'public' and data_type = 'bytea'`);
  const counts: Record<string, number> = {};
  for (const t of WIPE) {
    const b64 = bytea.filter((b) => b.t === t).map((b) => `|| jsonb_build_object('${b.c}', encode(x."${b.c}", 'base64'))`).join(" ");
    const data = (await q<{ r: unknown }>(x, `select to_jsonb(x) ${b64} as r from "${t}" x`)).map((r) => r.r);
    writeFileSync(join(dir, `${t}.json`), JSON.stringify(data, null, 1));
    counts[t] = data.length;
  }
  return { dir, counts };
}

const keptCounts = async (x: Q) => (await q<{ u: number; s: number }>(x, `select (select count(*) from usuarios)::int as u, (select count(*) from sesiones)::int as s`))[0];

async function main() {
  await checkTables();
  const users = await q<{ id: string; nombre: string; rol: s.Role; activo: boolean }>(db, `select id, nombre, rol, activo from usuarios order by creado_en`);
  const owners = users.filter((u) => u.rol === "DUENO" && u.activo);
  const owner = owners.find((u) => u.nombre.trim().toUpperCase() === "DAVID") ?? owners[0];
  if (!owner) throw new Error("No hay un usuario DUENO activo");
  const driver = users.find((u) => u.rol === "REPARTIDOR" && u.activo) ?? null;
  const plan = buildPlan(owner.id, driver?.id ?? null);
  const seedCounts = Object.fromEntries(Object.entries(plan.R).map(([k, v]) => [k, v.length]));

  console.log(`Usuarios que se conservan: ${users.length} (dueño de la demo: ${owner.nombre}; repartidor: ${driver?.nombre ?? "ninguno, reparte el dueño"})`);
  console.log(`Hoy (Lima): ${plan.today}`);

  if (!APPLY) {
    const { dir, counts } = await backup(db);
    console.log(`\nBackup: ${dir}`);
    console.log("\nSe BORRARÍA (filas):");
    console.table(counts);
    console.log("Se SEMBRARÍA (filas):");
    console.table(seedCounts);
    console.log("Lotes con stock por vencimiento:", plan.buckets);
    console.log(`Bajo el mínimo / agotados: ${plan.low.join(" · ")}`);
    console.log(`Clientes con deuda: ${plan.debts}`);
    console.log("\nDRY RUN: nada cambió. Agrega --apply para borrar y sembrar.");
    return;
  }

  const { R } = plan;
  await db.transaction(async (tx) => {
    const before = await keptCounts(tx);
    await tx.execute(sql.raw(`lock table ${WIPE.map((t) => `"${t}"`).join(", ")} in access exclusive mode`));
    const { dir, counts } = await backup(tx); // inside the lock: the backup is exactly what gets deleted
    console.log(`\nBackup: ${dir}`);
    console.table(counts);
    await tx.execute(sql.raw(`truncate table ${WIPE.map((t) => `"${t}"`).join(", ")} restart identity cascade`));
    const after = await keptCounts(tx);
    if (after.u !== before.u || after.s !== before.s) throw new Error("usuarios/sesiones cambiaron; se revierte todo");

    const ins = async <T extends PgTable>(table: T, rows: T["$inferInsert"][]) => {
      for (let i = 0; i < rows.length; i += 500) await tx.insert(table).values(rows.slice(i, i + 500));
    };
    await ins(s.locations, R.locations);
    await ins(s.categories, R.categories);
    await ins(s.brands, R.brands);
    await ins(s.suppliers, R.suppliers);
    await ins(s.products, R.products);
    await ins(s.packagings, R.packagings);
    await ins(s.routes, R.routes);
    await ins(s.customers, R.customers);
    await ins(s.customerPrices, R.customerPrices);
    await ins(s.lots, R.lots);
    await ins(s.receipts, R.receipts);
    await ins(s.receiptItems, R.receiptItems);
    await ins(s.purchases, R.purchases);
    await ins(s.purchaseItems, R.purchaseItems);
    await ins(s.deliverySheets, R.deliverySheets);
    await ins(s.orders, R.orders);
    await ins(s.orderItems, R.orderItems);
    await ins(s.stockMovements, R.stockMovements);
    await ins(s.stockLevels, R.stockLevels);
    await ins(s.accountMovements, R.accountMovements);
    await ins(s.auditLog, R.auditLog);
    // Numbers were set explicitly: move the serials past them so the app's next insert doesn't collide.
    for (const t of ["pedidos", "hojas_ruta", "compras"])
      await tx.execute(sql.raw(`select setval(pg_get_serial_sequence('"${t}"', 'numero'), (select max(numero) from "${t}"))`));
    // Same check the owner has: stock must equal the sum of movements.
    const [bad] = await q<{ n: number }>(
      tx,
      `select count(*)::int as n from (select ubicacion_id, lote_id, sum(cantidad) q from movimientos_stock group by 1, 2) m full join stock s using (ubicacion_id, lote_id) where coalesce(m.q, 0) <> coalesce(s.cantidad, 0)`,
    );
    if (bad.n) throw new Error("Stock no cuadra con los movimientos; se revierte todo");
  });
  console.log("\nSembrado:");
  console.table(seedCounts);
  console.log("Listo.");
}

main()
  .then(() => pool.end())
  .catch(async (e) => {
    console.error(e instanceof Error ? e.message : "Error");
    await pool.end();
    process.exit(1);
  });
