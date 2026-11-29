import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyDebtors,
  applyQueue,
  applyResults,
  isDeliver,
  offlinePaid,
  ownOps,
  sheetFor,
  staleSent,
  validateOp,
  validateOrderOp,
  validatePaymentOp,
  type DeliverOp,
  type OfflineOp,
  type OrderOp,
  type PaymentOp,
} from "./offline-queue";
import type { RouteOrder, RouteSheet } from "./route-snapshot";

const order: RouteOrder = {
  id: "o1",
  number: 10,
  status: "PENDIENTE",
  total: 2500,
  lines: [
    { packagingId: "k1", product: "Arroz", packaging: "saco", quantity: 2, price: 1000 },
    { packagingId: "k2", product: "Azúcar", packaging: "kilo", quantity: 1, price: 500 },
  ],
};
const sheet = (o: RouteOrder = order, debt = 300): RouteSheet => ({
  id: "s1",
  number: 7,
  status: "EN_RUTA",
  date: "2026-11-28",
  routeId: "r1",
  routeName: "Norte",
  vehicleName: "Moto",
  driverId: "u1",
  driverName: "Luis",
  customers: [{ id: "c1", name: "Bodega Ana", phone: null, address: null, reference: null, debt, orders: [o] }],
  load: { items: [], short: [], weightGrams: 0, noWeight: 0 },
});
const op = (x: Partial<DeliverOp> = {}): DeliverOp => ({
  id: "op1",
  userId: "u1",
  sheetId: "s1",
  orderId: "o1",
  lines: [
    { packagingId: "k1", delivered: 1 },
    { packagingId: "k2", delivered: 1 },
  ],
  paid: 500,
  method: "YAPE",
  at: "2026-11-28T15:00:00.000Z",
  state: "pending",
  customerName: "Bodega Ana",
  orderNumber: 10,
  ...x,
});

test("validateOp: same rules and texts as the server", () => {
  assert.equal(validateOp(order, 300, op()), null);
  assert.equal(
    validateOp(
      order,
      0,
      op({
        lines: [
          { packagingId: "k1", delivered: 3 },
          { packagingId: "k2", delivered: 0 },
        ],
      }),
    ),
    "No puedes entregar más de lo pedido en Arroz",
  );
  assert.equal(
    validateOp(
      order,
      0,
      op({
        lines: [
          { packagingId: "k1", delivered: 0 },
          { packagingId: "k2", delivered: 0 },
        ],
      }),
    ),
    "No hay nada que entregar; anula el pedido",
  );
  assert.equal(validateOp(order, 0, op({ lines: [{ packagingId: "k1", delivered: 1 }] })), "El pedido cambió; recarga la página");
  // Max paid = debt 300 + delivered 1500.
  assert.equal(validateOp(order, 300, op({ paid: 1800 })), null);
  assert.equal(validateOp(order, 300, op({ paid: 1801 })), "Lo pagado no puede pasar de S/ 18.00");
  assert.equal(validateOp(order, -2000, op({ paid: 1 })), "Lo pagado no puede pasar de S/ 0.00");
});

test("applyQueue: order delivered locally, debt += total − paid; rejected ops don't apply", () => {
  const [s] = applyQueue([sheet()], [op()]);
  const c = s.customers[0];
  assert.equal(c.debt, 300 + 1500 - 500);
  assert.equal(c.orders[0].status, "ENTREGADO");
  assert.equal(c.orders[0].total, 1500);
  assert.deepEqual(
    c.orders[0].lines.map((l) => l.quantity),
    [1, 1],
  );
  const [r] = applyQueue([sheet()], [op({ state: "rejected", reason: "x" })]);
  assert.equal(r.customers[0].debt, 300);
  assert.equal(r.customers[0].orders[0].status, "PENDIENTE");
});

test("applyQueue: a sheet downloaded after the upload is not counted twice", () => {
  const fresh = sheet({ ...order, status: "ENTREGADO", total: 1500 }, 1300);
  const [s] = applyQueue([fresh], [op({ state: "sent" })]);
  assert.equal(s.customers[0].debt, 1300);
});

test("applyResults: ok/duplicate → sent, rejected keeps reason, no answer → unchanged", () => {
  const ops = [op({ id: "a" }), op({ id: "b" }), op({ id: "c" }), op({ id: "d" })];
  const out = applyResults(ops, [
    { id: "a", result: "ok" },
    { id: "b", result: "duplicate" },
    { id: "c", result: "rejected", reason: "Esta hoja no es tuya" },
  ]);
  assert.deepEqual(
    out.map((o) => [o.id, o.state, o.reason]),
    [
      ["a", "sent", undefined],
      ["b", "sent", undefined],
      ["c", "rejected", "Esta hoja no es tuya"],
      ["d", "pending", undefined],
    ],
  );
});

test("ownOps and staleSent", () => {
  const ops = [
    op({ id: "a", state: "sent", at: "2026-11-28T04:00:00.000Z" }), // 27/11 23:00 in Lima
    op({ id: "b", state: "sent", at: "2026-11-28T06:00:00.000Z" }), // 28/11 in Lima
    op({ id: "c", state: "pending", at: "2026-11-20T06:00:00.000Z" }),
    op({ id: "d", userId: "u2" }),
  ];
  assert.deepEqual(
    ownOps(ops, "u1").map((o) => o.id),
    ["a", "b", "c"],
  );
  assert.deepEqual(
    staleSent(ops, "2026-11-28").map((o) => o.id),
    ["a"],
  );
});

const orderOp = (x: Partial<OrderOp> = {}): OrderOp => ({
  kind: "order",
  id: "n1",
  userId: "u1",
  customerId: "c1",
  deliveryOn: "2026-11-30",
  lines: [{ packagingId: "k1", quantity: 2 }],
  total: 2000,
  at: "2026-11-28T15:00:00.000Z",
  state: "pending",
  customerName: "Bodega Ana",
  ...x,
});

test("validateOrderOp: same rules and texts as orderSchema and saveOrder", () => {
  const today = "2026-11-28";
  assert.equal(validateOrderOp(orderOp(), today), null);
  assert.equal(validateOrderOp(orderOp({ deliveryOn: today }), today), null);
  assert.equal(validateOrderOp(orderOp({ lines: [] }), today), "Agrega al menos un producto");
  const many = Array.from({ length: 81 }, (_, i) => ({ packagingId: `k${i}`, quantity: 1 }));
  assert.equal(validateOrderOp(orderOp({ lines: many }), today), "Máximo 80 líneas");
  assert.equal(validateOrderOp(orderOp({ lines: many.slice(0, 80) }), today), null);
  assert.equal(validateOrderOp(orderOp({ lines: [{ packagingId: "k1", quantity: 0 }] }), today), "Cantidad mínima 1");
  assert.equal(validateOrderOp(orderOp({ lines: [{ packagingId: "k1", quantity: 1.5 }] }), today), "Cantidad mínima 1");
  assert.equal(validateOrderOp(orderOp({ lines: [{ packagingId: "k1", quantity: 10001 }] }), today), "Cantidad máxima 10000");
  assert.equal(
    validateOrderOp(
      orderOp({
        lines: [
          { packagingId: "k1", quantity: 1 },
          { packagingId: "k1", quantity: 2 },
        ],
      }),
      today,
    ),
    "Producto repetido",
  );
  assert.equal(validateOrderOp(orderOp({ deliveryOn: "" }), today), "Fecha de entrega inválida");
  assert.equal(validateOrderOp(orderOp({ deliveryOn: "2026-11-27" }), today), "La fecha de entrega no puede ser pasada");
});

test("applyQueue ignores new orders; an old op without kind is a delivery", () => {
  const legacy = op();
  delete legacy.kind;
  assert.equal("kind" in legacy, false);
  const [s] = applyQueue([sheet()], [orderOp({ id: "o1" }), legacy]);
  assert.equal(s.customers[0].orders[0].status, "ENTREGADO");
  const [t] = applyQueue([sheet()], [orderOp()]);
  assert.equal(t.customers[0].orders[0].status, "PENDIENTE");
  assert.equal(t.customers[0].debt, 300);
});

test("applyResults: an uploaded order keeps its number and the server total", () => {
  const ops: OfflineOp[] = [orderOp({ id: "a" }), orderOp({ id: "b" }), op({ id: "c" })];
  const out = applyResults(ops, [
    { id: "a", result: "ok", number: 41, total: 2100 },
    { id: "b", result: "rejected", reason: "El cliente no existe o está inactivo" },
    { id: "c", result: "ok" },
  ]);
  assert.deepEqual(out[0], { ...ops[0], state: "sent", reason: undefined, number: 41, serverTotal: 2100 });
  assert.deepEqual([out[1].state, out[1].reason], ["rejected", "El cliente no existe o está inactivo"]);
  assert.equal("number" in out[2], false);
});

const pay = (x: Partial<PaymentOp> = {}): PaymentOp => ({
  kind: "payment",
  id: "p1",
  userId: "u1",
  customerId: "c1",
  amount: 100,
  method: "EFECTIVO",
  sheetId: "s1",
  at: "2026-11-28T15:00:00.000Z",
  state: "pending",
  customerName: "Bodega Ana",
  ...x,
});
const downloadedAt = "2026-11-28T14:00:00.000Z";

test("validatePaymentOp: same rules and texts as the server", () => {
  assert.equal(validatePaymentOp(2000, "20"), null);
  assert.equal(validatePaymentOp(2000, "abc"), 'Monto inválido: "abc"');
  assert.equal(validatePaymentOp(2000, "0"), 'Monto inválido: "0"');
  assert.equal(validatePaymentOp(2000, "1000001"), "Monto demasiado alto");
  assert.equal(validatePaymentOp(0, "5"), "El cliente no tiene deuda");
  assert.equal(validatePaymentOp(2000, "20.01"), "El cliente debe S/ 20.00");
});

test("isDeliver: payments and orders are not deliveries", () => {
  assert.equal(isDeliver(pay()), false);
  assert.equal(isDeliver(orderOp()), false);
  assert.equal(isDeliver(op()), true);
});

test("offlinePaid: pending counts, sent only after the download, rejected never", () => {
  const ops: OfflineOp[] = [
    pay({ id: "a" }),
    pay({ id: "b", state: "sent", sentAt: "2026-11-28T13:00:00.000Z" }), // already in the download
    pay({ id: "c", state: "sent", sentAt: "2026-11-28T15:00:00.000Z", amount: 200 }), // not yet in it
    pay({ id: "d", state: "rejected", reason: "x", amount: 400 }),
    pay({ id: "e", customerId: "c2", amount: 50 }),
    op(),
  ];
  assert.deepEqual(
    [...offlinePaid(ops, downloadedAt)],
    [
      ["c1", 300],
      ["c2", 50],
    ],
  );
  assert.deepEqual(
    [...offlinePaid(ops)],
    [
      ["c1", 100],
      ["c2", 50],
    ],
  );
});

test("applyQueue: delivery and payment of the same customer add up; payment doesn't deliver", () => {
  const [s] = applyQueue([sheet()], [op(), pay({ amount: 300 })], downloadedAt);
  assert.equal(s.customers[0].debt, 300 + 1500 - 500 - 300);
  const [t] = applyQueue([sheet()], [pay({ amount: 300 })], downloadedAt);
  assert.equal(t.customers[0].orders[0].status, "PENDIENTE");
  assert.equal(t.customers[0].debt, 0);
  // Downloaded after the upload: the server already has it.
  const [u] = applyQueue([sheet(order, 0)], [pay({ amount: 300, state: "sent", sentAt: "2026-11-28T13:00:00.000Z" })], downloadedAt);
  assert.equal(u.customers[0].debt, 0);
});

test("applyDebtors subtracts queued payments", () => {
  const debtors = [
    { id: "c1", name: "Bodega Ana", routeId: "r1", routeName: "Norte", debt: 2000 },
    { id: "c2", name: "Tienda Beto", routeId: "r1", routeName: "Norte", debt: 900 },
  ];
  assert.deepEqual(
    applyDebtors(debtors, [pay({ amount: 500 }), pay({ id: "x", state: "rejected", amount: 900 })], downloadedAt).map((d) => d.debt),
    [1500, 900],
  );
});

test("applyResults: sentAt is the server's time; phone clock ahead or behind doesn't matter", () => {
  // The download was stamped (server) at 14:00. The upload happened at 13:30 server time → already in the download, whatever the phone says.
  const serverAt = "2026-11-28T13:30:00.000Z";
  for (const phoneNow of ["2026-11-28T14:30:00.000Z", "2026-11-28T13:00:00.000Z"]) {
    const [ok, dup] = applyResults(
      [pay({ id: "a" }), pay({ id: "b" })],
      [
        { id: "a", result: "ok", at: serverAt },
        { id: "b", result: "duplicate", at: "2026-11-28T12:00:00.000Z" }, // stored on an earlier upload
      ],
      phoneNow,
    );
    assert.deepEqual([(ok as PaymentOp).sentAt, (dup as PaymentOp).sentAt], [serverAt, "2026-11-28T12:00:00.000Z"]);
    assert.equal(offlinePaid([ok, dup], downloadedAt).size, 0);
  }
  // Uploaded (server) after the download: still subtracted until the next download.
  const [late] = applyResults([pay()], [{ id: "p1", result: "ok", at: "2026-11-28T14:00:01.000Z" }], "2026-11-28T13:00:00.000Z");
  assert.deepEqual([...offlinePaid([late], downloadedAt)], [["c1", 100]]);
});

test("applyResults: an uploaded payment without server time gets now", () => {
  const now = "2026-11-28T16:00:00.000Z";
  const out = applyResults(
    [pay({ id: "a" }), pay({ id: "b" }), pay({ id: "c" })],
    [
      { id: "a", result: "ok" },
      { id: "b", result: "duplicate" },
      { id: "c", result: "rejected", reason: "El cliente no tiene deuda" },
    ],
    now,
  );
  assert.deepEqual(
    out.map((o) => [o.state, (o as PaymentOp).sentAt, o.reason]),
    [
      ["sent", now, undefined],
      ["sent", now, undefined],
      ["rejected", undefined, "El cliente no tiene deuda"],
    ],
  );
});

test("sheetFor: own EN_RUTA sheet of the route; owner = sheet without driver", () => {
  const sheets = [
    { ...sheet(), id: "s1", driverId: "u1" },
    { ...sheet(), id: "s2", driverId: null },
    { ...sheet(), id: "s3", routeId: "r2", driverId: "u1", status: "PREPARANDO" as const },
  ];
  assert.equal(sheetFor(sheets, "r1", { id: "u1", role: "REPARTIDOR" }), "s1");
  assert.equal(sheetFor(sheets, "r2", { id: "u1", role: "REPARTIDOR" }), null);
  assert.equal(sheetFor(sheets, "r1", { id: "u2", role: "REPARTIDOR" }), null);
  assert.equal(sheetFor(sheets, "r1", { id: "o1", role: "DUENO" }), "s2");
  assert.equal(sheetFor([sheets[0]], "r1", { id: "o1", role: "DUENO" }), null);
});
