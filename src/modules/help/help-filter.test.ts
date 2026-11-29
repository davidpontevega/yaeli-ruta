import { test } from "node:test";
import assert from "node:assert/strict";
import { GUIDES, type Guide } from "./guides";
import { matchGuide, visibleGuides } from "./help-filter";

const ids = (gs: Guide[]) => gs.map((g) => g.id);

test("visibleGuides: repartidor never gets owner guides", () => {
  const mine = visibleGuides(GUIDES, "REPARTIDOR", []);
  assert.ok(mine.length > 0);
  assert.ok(mine.every((g) => g.who === "T"));
  assert.ok(ids(mine).includes("cobrar-deuda"));
  assert.equal(visibleGuides(GUIDES, "DUENO", []).length, GUIDES.length);
});

test("visibleGuides: a hidden menu removes its guides", () => {
  const owner = ids(visibleGuides(GUIDES, "DUENO", ["recepciones", "mi-ruta"]));
  assert.ok(!owner.includes("llego"));
  assert.ok(!owner.includes("mi-ruta") && !owner.includes("sin-senal"));
  assert.ok(owner.includes("salir") && owner.includes("entrar")); // no screen / login: always there
  assert.ok(!ids(visibleGuides(GUIDES, "REPARTIDOR", ["mi-ruta"])).includes("entregar"));
});

test("matchGuide: accents, case, stems and every word", () => {
  const cobrar = GUIDES.find((g) => g.id === "cobrar")!;
  const llego = GUIDES.find((g) => g.id === "llego")!;
  assert.ok(matchGuide(cobrar, ""));
  assert.ok(matchGuide(cobrar, "COBRO"));
  assert.ok(matchGuide(llego, "llego mercaderia"));
  assert.ok(matchGuide(llego, "vencimiento")); // purpose says "vencimiento"
  assert.ok(!matchGuide(llego, "mercadería yape"));
  assert.ok(!matchGuide(cobrar, "zzz"));
});

test("GUIDES: unique ids and files; employee guides only use repartidor (or signed-out) shots", () => {
  const files = GUIDES.flatMap((g) => g.steps.flatMap((s) => (s.shot ? [s.shot.file] : [])));
  assert.equal(new Set(files).size, files.length);
  assert.equal(new Set(ids(GUIDES)).size, GUIDES.length);
  for (const g of GUIDES.filter((x) => x.who === "T"))
    for (const s of g.steps)
      if (s.shot) assert.ok(s.shot.as === "REPARTIDOR" || (s.shot.as === null && s.shot.url === "/login"), `${g.id}: ${s.shot.file}`);
  assert.ok(GUIDES.every((g) => g.steps.some((s) => s.shot)));
});

test("GUIDES: employee guides never talk about costs or margins", () => {
  for (const g of GUIDES.filter((x) => x.who === "T"))
    for (const t of [g.title, g.purpose, ...g.steps.map((s) => s.text), ...g.tips]) assert.doesNotMatch(t, /costo|margen|ganancia/i, `${g.id}: ${t}`);
});
