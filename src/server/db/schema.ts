import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// TS keys in English; SQL names stay in Spanish (already migrated). Renaming a SQL name = new migration.

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("creado_en", { withTimezone: true }).notNull().defaultNow();

export const roleEnum = pgEnum("rol", ["DUENO", "REPARTIDOR"]);
export type Role = (typeof roleEnum.enumValues)[number];

export const users = pgTable("usuarios", {
  id: id(),
  name: text("nombre").notNull().unique(),
  role: roleEnum("rol").notNull(),
  pinHash: text("pin_hash").notNull(),
  failedAttempts: integer("intentos_fallidos").notNull().default(0),
  lockedUntil: timestamp("bloqueado_hasta", { withTimezone: true }),
  active: boolean("activo").notNull().default(true),
  // Admin: decides which menus each user sees (/menus). Set by hand in SQL, not from the app.
  isAdmin: boolean("es_admin").notNull().default(false),
  // Menu keys (src/lib/menus.ts) this user does not see. A deny list, so new screens show up for everyone.
  hiddenMenus: text("menus_ocultos")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  createdAt: createdAt(),
});

// The cookie holds a random token; only its SHA-256 is stored, so a DB dump is useless to log in.
export const sessions = pgTable(
  "sesiones",
  {
    id: id(),
    userId: uuid("usuario_id")
      .notNull()
      .references(() => users.id),
    tokenHash: text("token_hash").notNull().unique(),
    device: text("dispositivo"),
    expiresAt: timestamp("expira_en", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sesiones_usuario_idx").on(t.userId)],
);

// Append-only. Never store PINs, tokens or hashes in `details`.
export const auditLog = pgTable(
  "auditoria",
  {
    id: id(),
    actorId: uuid("actor_id").references(() => users.id),
    action: text("accion").notNull(),
    entity: text("entidad").notNull(),
    entityId: text("entidad_id"),
    details: jsonb("detalles"),
    createdAt: createdAt(),
  },
  (t) => [index("auditoria_entidad_idx").on(t.entity, t.entityId)],
);

// ── Catalog ─────────────────────────────────────────────────────────────────

export const locationTypeEnum = pgEnum("tipo_ubicacion", ["ALMACEN", "VEHICULO"]);
export type LocationType = (typeof locationTypeEnum.enumValues)[number];

export const locations = pgTable("ubicaciones", {
  id: id(),
  name: text("nombre").notNull().unique(),
  type: locationTypeEnum("tipo").notNull(),
  active: boolean("activo").notNull().default(true),
  capacityKg: integer("capacidad_kg"), // vehicles: max load
});

export const categories = pgTable("categorias", {
  id: id(),
  name: text("nombre").notNull().unique(),
});

export const brands = pgTable("marcas", {
  id: id(),
  name: text("nombre").notNull().unique(),
});

// Quantities always in base units (integer). Money in céntimos (integer).
export const products = pgTable(
  "productos",
  {
    id: id(),
    sku: text("sku").notNull().unique(),
    name: text("nombre").notNull(),
    categoryId: uuid("categoria_id")
      .notNull()
      .references(() => categories.id),
    brandId: uuid("marca_id").references(() => brands.id),
    baseUnit: text("unidad_base").notNull(),
    minStock: integer("stock_minimo").notNull().default(0),
    averageCost: integer("costo_promedio").notNull().default(0),
    lastCost: integer("ultimo_costo").notNull().default(0),
    marginPct: integer("margen_pct").notNull().default(15),
    active: boolean("activo").notNull().default(true),
    supplierId: uuid("proveedor_id").references((): AnyPgColumn => suppliers.id), // main supplier; filled by the first purchase
    showInCatalog: boolean("en_catalogo").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("productos_categoria_idx").on(t.categoryId)],
);

// drizzle 0.45 has no bytea column.
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

// One photo per product (≤ 200 KB, reduced in the browser). Never selected in lists: only the photo route reads `bytes`.
export const productPhotos = pgTable("fotos_producto", {
  productId: uuid("producto_id")
    .primaryKey()
    .references(() => products.id),
  mime: text("mime").notNull(),
  bytes: bytea("bytes").notNull(),
  updatedAt: timestamp("actualizado_en", { withTimezone: true }).notNull().defaultNow(),
});

// Every sale/purchase is by packaging. The one with factor 1 is the base unit and always exists.
export const packagings = pgTable(
  "presentaciones",
  {
    id: id(),
    productId: uuid("producto_id")
      .notNull()
      .references(() => products.id),
    name: text("nombre").notNull(),
    factor: integer("factor").notNull(),
    barcode: text("codigo_barras").unique(),
    salePrice: integer("precio_venta").notNull(),
    weightGrams: integer("peso_gramos"), // for truck load in purchase lists
  },
  (t) => [
    uniqueIndex("presentaciones_producto_nombre_uq").on(t.productId, t.name),
    check("factor_positivo", sql`${t.factor} > 0`),
    check("peso_positivo", sql`${t.weightGrams} > 0`),
  ],
);

// ── Inventory ───────────────────────────────────────────────────────────────

export const movementTypeEnum = pgEnum("tipo_movimiento", ["INGRESO", "SALDO_INICIAL", "VENTA", "TRASLADO"]);
export const receiptTypeEnum = pgEnum("tipo_recepcion", ["COMPRA", "SALDO_INICIAL"]);
export type ReceiptType = (typeof receiptTypeEnum.enumValues)[number];

// One lot per product + expiry date (null = no expiry). NULLS NOT DISTINCT so "no expiry" is also a single lot.
export const lots = pgTable(
  "lotes",
  {
    id: id(),
    productId: uuid("producto_id")
      .notNull()
      .references(() => products.id),
    expiresOn: date("vence_el", { mode: "string" }),
    createdAt: createdAt(),
  },
  (t) => [unique("lotes_producto_vence_uq").on(t.productId, t.expiresOn).nullsNotDistinct()],
);

// Current balance per location and lot, in base units. Movements are the history; this is the fast read.
export const stockLevels = pgTable(
  "stock",
  {
    locationId: uuid("ubicacion_id")
      .notNull()
      .references(() => locations.id),
    lotId: uuid("lote_id")
      .notNull()
      .references(() => lots.id),
    quantity: integer("cantidad").notNull(),
  },
  (t) => [primaryKey({ columns: [t.locationId, t.lotId] }), check("stock_no_negativo", sql`${t.quantity} >= 0`)],
);

export const stockMovements = pgTable(
  "movimientos_stock",
  {
    id: id(),
    type: movementTypeEnum("tipo").notNull(),
    lotId: uuid("lote_id")
      .notNull()
      .references(() => lots.id),
    locationId: uuid("ubicacion_id")
      .notNull()
      .references(() => locations.id),
    quantity: integer("cantidad").notNull(), // signed, base units
    unitCost: integer("costo_unitario").notNull(), // céntimos per base unit
    documentId: uuid("documento_id"),
    userId: uuid("usuario_id")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("movimientos_lote_idx").on(t.lotId, t.createdAt)],
);

// Created on the fly when a purchase names a supplier (matched ignoring case and extra spaces).
export const suppliers = pgTable("proveedores", {
  id: id(),
  name: text("nombre").notNull().unique(),
  phone: text("telefono"),
  createdAt: createdAt(),
});

export const receipts = pgTable("recepciones", {
  id: id(),
  type: receiptTypeEnum("tipo").notNull(),
  supplier: text("proveedor"), // text as written (history); supplierId is the link
  supplierId: uuid("proveedor_id").references(() => suppliers.id),
  document: text("documento"),
  total: integer("total").notNull(),
  userId: uuid("usuario_id")
    .notNull()
    .references(() => users.id),
  createdAt: createdAt(),
});

export const receiptItems = pgTable("recepcion_items", {
  id: id(),
  receiptId: uuid("recepcion_id")
    .notNull()
    .references(() => receipts.id),
  packagingId: uuid("presentacion_id")
    .notNull()
    .references(() => packagings.id),
  lotId: uuid("lote_id")
    .notNull()
    .references(() => lots.id),
  locationId: uuid("ubicacion_id")
    .notNull()
    .references(() => locations.id),
  quantity: integer("cantidad").notNull(), // in packagings
  cost: integer("costo").notNull(), // céntimos per packaging
});

// How a supplier writes a product on its documents (normalized text) → the packaging the owner confirmed. Learned on each receipt.
export const readAliases = pgTable("alias_lectura", {
  text: text("texto").primaryKey(),
  packagingId: uuid("presentacion_id")
    .notNull()
    .references(() => packagings.id),
  updatedAt: timestamp("actualizado_en", { withTimezone: true }).notNull().defaultNow(),
});

// ── Customers ───────────────────────────────────────────────────────────────

export const routes = pgTable(
  "rutas",
  {
    id: id(),
    name: text("nombre").notNull(),
    days: smallint("dias").array().notNull(), // ISO weekday: 1 = Monday … 7 = Sunday
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("rutas_nombre_uq").on(sql`lower(${t.name})`)],
);

export const customers = pgTable(
  "clientes",
  {
    id: id(),
    name: text("nombre").notNull(),
    phone: text("telefono"), // digits only
    address: text("direccion"),
    reference: text("referencia"),
    routeId: uuid("ruta_id")
      .notNull()
      .references(() => routes.id),
    routeOrder: integer("orden_en_ruta").notNull(), // 1..n among the route's active customers
    creditLimit: integer("limite_credito"), // céntimos; null = no limit
    active: boolean("activo").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("clientes_ruta_orden_idx").on(t.routeId, t.routeOrder)],
);

// Price a customer pays for a packaging instead of its salePrice. The unique starts with cliente_id, so it also serves lookups.
export const customerPrices = pgTable(
  "precios_cliente",
  {
    id: id(),
    customerId: uuid("cliente_id")
      .notNull()
      .references(() => customers.id),
    packagingId: uuid("presentacion_id")
      .notNull()
      .references(() => packagings.id),
    price: integer("precio").notNull(), // céntimos
  },
  (t) => [unique("precios_cliente_uq").on(t.customerId, t.packagingId), check("precio_cliente_positivo", sql`${t.price} > 0`)],
);

// ── Orders ──────────────────────────────────────────────────────────────────

export const orderStatusEnum = pgEnum("estado_pedido", ["PENDIENTE", "ANULADO", "ENTREGADO"]);
export type OrderStatus = (typeof orderStatusEnum.enumValues)[number];
export const sheetStatusEnum = pgEnum("estado_hoja_ruta", ["PREPARANDO", "EN_RUTA", "LIQUIDADA"]);

// Delivery sheet: one route + date + vehicle. Its orders point to it (pedidos.hoja_ruta_id); an order is in one sheet at most.
export const deliverySheets = pgTable(
  "hojas_ruta",
  {
    id: id(),
    number: serial("numero").notNull().unique(),
    date: date("fecha").notNull(),
    routeId: uuid("ruta_id")
      .notNull()
      .references(() => routes.id),
    vehicleId: uuid("vehiculo_id")
      .notNull()
      .references(() => locations.id),
    userId: uuid("usuario_id")
      .notNull()
      .references(() => users.id),
    // Who delivers it; null = the owner.
    driverId: uuid("repartidor_id").references(() => users.id),
    status: sheetStatusEnum("estado").notNull().default("PREPARANDO"),
    // Settlement (LIQUIDADA): cash expected from the sheet's EFECTIVO payments vs. cash handed in, both céntimos.
    expectedCash: integer("efectivo_esperado"),
    declaredCash: integer("efectivo_entregado"),
    settledAt: timestamp("liquidada_en", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("hojas_ruta_fecha_idx").on(t.date)],
);

export const orders = pgTable(
  "pedidos",
  {
    id: id(),
    number: serial("numero").notNull().unique(), // short number to talk about ("pedido 12")
    customerId: uuid("cliente_id")
      .notNull()
      .references(() => customers.id),
    deliveryOn: date("fecha_entrega").notNull(),
    status: orderStatusEnum("estado").notNull().default("PENDIENTE"),
    total: integer("total").notNull(), // céntimos
    userId: uuid("usuario_id")
      .notNull()
      .references(() => users.id),
    deliveredAt: timestamp("entregado_en", { withTimezone: true }),
    sheetId: uuid("hoja_ruta_id").references(() => deliverySheets.id),
    createdAt: createdAt(),
  },
  (t) => [index("pedidos_entrega_estado_idx").on(t.deliveryOn, t.status), index("pedidos_hoja_ruta_idx").on(t.sheetId)],
);

export const orderItems = pgTable(
  "pedido_items",
  {
    id: id(),
    orderId: uuid("pedido_id")
      .notNull()
      .references(() => orders.id),
    packagingId: uuid("presentacion_id")
      .notNull()
      .references(() => packagings.id),
    quantity: integer("cantidad").notNull(), // in packagings
    price: integer("precio").notNull(), // céntimos per packaging, at order time
    delivered: integer("cantidad_entregada"), // null = not delivered yet
  },
  (t) => [
    unique("pedido_items_presentacion_uq").on(t.orderId, t.packagingId),
    check("pedido_cantidad_positiva", sql`${t.quantity} > 0`),
    check("pedido_entregado_rango", sql`${t.delivered} between 0 and ${t.quantity}`),
  ],
);

// Deliveries, new orders and debt payments made without signal (specs 025, 026, 028): the id comes from the phone, so a re-sent one is a no-op.
export const offlineOps = pgTable("operaciones_offline", {
  id: uuid("id").primaryKey(),
  userId: uuid("usuario_id")
    .notNull()
    .references(() => users.id),
  orderId: uuid("pedido_id").references(() => orders.id), // null while an offline new order's tx runs (026) and for debt payments (028)
  createdAt: createdAt(),
});

// ── Customer accounts ───────────────────────────────────────────────────────

export const accountMovementTypeEnum = pgEnum("tipo_movimiento_cuenta", ["SALDO_INICIAL", "CARGO", "ABONO", "AJUSTE"]);
export type AccountMovementType = (typeof accountMovementTypeEnum.enumValues)[number];
export const paymentMethodEnum = pgEnum("medio_pago", ["EFECTIVO", "YAPE", "PLIN", "TRANSFERENCIA"]);
export type PaymentMethod = (typeof paymentMethodEnum.enumValues)[number];

// Append-only, like stock movements. Balance = sum(amount): + raises the debt, − pays it.
export const accountMovements = pgTable(
  "movimientos_cuenta",
  {
    id: id(),
    customerId: uuid("cliente_id")
      .notNull()
      .references(() => customers.id),
    type: accountMovementTypeEnum("tipo").notNull(),
    amount: integer("monto").notNull(), // céntimos, signed
    date: date("fecha").notNull(),
    method: paymentMethodEnum("medio"), // ABONO only
    note: text("nota"),
    orderId: uuid("pedido_id").references(() => orders.id), // CARGO of a delivery
    sheetId: uuid("hoja_ruta_id").references(() => deliverySheets.id), // ABONO taken on the road
    userId: uuid("usuario_id")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("movimientos_cuenta_cliente_idx").on(t.customerId, t.date),
    index("movimientos_cuenta_hoja_ruta_idx").on(t.sheetId),
    uniqueIndex("movimientos_cuenta_saldo_inicial_uq")
      .on(t.customerId)
      .where(sql`${t.type} = 'SALDO_INICIAL'`),
    check("monto_no_cero", sql`${t.amount} <> 0`),
  ],
);

// ── Purchases ───────────────────────────────────────────────────────────────

export const purchaseTypeEnum = pgEnum("tipo_compra", ["ENVIA_PROVEEDOR", "RECOJO"]);
export type PurchaseType = (typeof purchaseTypeEnum.enumValues)[number];
export const purchaseStatusEnum = pgEnum("estado_compra", ["BORRADOR", "RECIBIDA", "ANULADA"]);

// The owner's purchase list (the notebook sheet): sent to a supplier, or taken on his own truck.
export const purchases = pgTable("compras", {
  id: id(),
  number: serial("numero").notNull().unique(),
  type: purchaseTypeEnum("tipo").notNull(),
  supplierId: uuid("proveedor_id").references(() => suppliers.id),
  vehicleId: uuid("vehiculo_id").references(() => locations.id),
  status: purchaseStatusEnum("estado").notNull().default("BORRADOR"),
  receiptId: uuid("recepcion_id").references(() => receipts.id),
  userId: uuid("usuario_id")
    .notNull()
    .references(() => users.id),
  createdAt: createdAt(),
});

export const purchaseItems = pgTable(
  "compra_items",
  {
    id: id(),
    purchaseId: uuid("compra_id")
      .notNull()
      .references(() => purchases.id),
    packagingId: uuid("presentacion_id")
      .notNull()
      .references(() => packagings.id),
    quantity: integer("cantidad").notNull(), // in packagings
    cost: integer("costo").notNull(), // céntimos per packaging
    freight: integer("flete").notNull().default(0), // céntimos for the whole line
  },
  (t) => [
    unique("compra_items_presentacion_uq").on(t.purchaseId, t.packagingId),
    check("compra_cantidad_positiva", sql`${t.quantity} > 0`),
    check("compra_costo_no_negativo", sql`${t.cost} >= 0 and ${t.freight} >= 0`),
  ],
);

// ── Push notifications (spec 027) ───────────────────────────────────────────

// One row per phone (browser push subscription). Upsert by endpoint reassigns the phone to whoever activated it last.
export const pushSubscriptions = pgTable("suscripciones_push", {
  id: id(),
  userId: uuid("usuario_id")
    .notNull()
    .references(() => users.id),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: createdAt(),
});
