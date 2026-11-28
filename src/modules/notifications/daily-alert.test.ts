import { test } from "node:test";
import assert from "node:assert/strict";
import { dailyAlert } from "./daily-alert";

const all = { expiry: true, stock: true };
const zero = { expired: 0, within7: 0, lowStock: 0 };

test("nothing to say → null", () => {
  assert.equal(dailyAlert(zero, all), null);
});

test("singular and plural of each part, in order", () => {
  assert.deepEqual(dailyAlert({ expired: 1, within7: 1, lowStock: 1 }, all), {
    title: "Revisa hoy",
    body: "1 lote vencido · 1 lote vence esta semana · 1 producto por acabarse",
    url: "/",
  });
  assert.equal(
    dailyAlert({ expired: 3, within7: 2, lowStock: 5 }, all)?.body,
    "3 lotes vencidos · 2 lotes vencen esta semana · 5 productos por acabarse",
  );
});

test("url: only expiry, only stock, both", () => {
  assert.equal(dailyAlert({ ...zero, within7: 2 }, all)?.url, "/vencimientos");
  assert.equal(dailyAlert({ ...zero, expired: 1 }, all)?.url, "/vencimientos");
  assert.equal(dailyAlert({ ...zero, lowStock: 2 }, all)?.url, "/stock?falta=1");
  assert.equal(dailyAlert({ expired: 1, within7: 0, lowStock: 2 }, all)?.url, "/");
});

test("a hidden screen drops its part", () => {
  const c = { expired: 1, within7: 2, lowStock: 3 };
  assert.deepEqual(dailyAlert(c, { expiry: true, stock: false }), {
    title: "Revisa hoy",
    body: "1 lote vencido · 2 lotes vencen esta semana",
    url: "/vencimientos",
  });
  assert.deepEqual(dailyAlert(c, { expiry: false, stock: true }), { title: "Revisa hoy", body: "3 productos por acabarse", url: "/stock?falta=1" });
  assert.equal(dailyAlert({ ...zero, lowStock: 3 }, { expiry: true, stock: false }), null);
});

test("everything hidden → null", () => {
  assert.equal(dailyAlert({ expired: 1, within7: 2, lowStock: 3 }, { expiry: false, stock: false }), null);
});
