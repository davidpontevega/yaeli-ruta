---
id: 028
title: Cobrar deuda vieja sin señal
status: done
module: delivery (sync) + accounts
---

# 028 — Cobrar deuda vieja sin señal

## Objetivo
Un repartidor (o el dueño) registra en `/mi-ruta`, sin señal, el abono de un cliente que debe pero no tiene pedido hoy; se sube solo una vez, con la misma regla que "Registrar cobro" en `/clientes/[id]/cuenta`, y entra al efectivo esperado de su hoja.

## Alcance
Incluye: lista de deudores en la descarga de `/mi-ruta`; formulario "Cobrar deuda"; op `"payment"` en la cola y en `POST /api/mi-ruta/sync`; `registerPaymentInTx` compartido; abono ligado a la hoja `EN_RUTA` del usuario en esa ruta.
No incluye: ajustes de saldo offline, cobro con señal desde `/mi-ruta` (va por la cola igual), anular cobros, fecha real del cobro (se fecha al subir, como 025).

## Criterios de aceptación
- [ ] AC1 — `GET /api/mi-ruta` agrega `canCollect` y `debtors: { id, name, routeId, routeName, debt }[] | null` (solo `balance > 0`, lista blanca, sin `creditLimit` ni costos). `DUENO` con `canSee("/clientes")`: deudores de todas las rutas; `null` si pasan `CATALOG_LIMITS.customers`. `REPARTIDOR`: solo deudores de las rutas de sus hojas `EN_RUTA`; sin hoja `EN_RUTA` → `canCollect: false`, `debtors: []`. `RouteSheet` gana `routeId`, `driverId`. Snapshots viejos sin estos campos = sin cobro.
- [ ] AC2 — UI: con `canCollect`, botón grande "Cobrar deuda" junto a "Nuevo pedido" → lista de deudores (chips de ruta si hay más de una, buscador por nombre, deuda visible) → form. Además, en la tarjeta de cada cliente de una hoja con deuda > 0, botón "Cobrar deuda" que abre el form con ese cliente. Con `canCollect` y `debtors: null`: "Hay demasiados clientes para guardar sin señal; cobra desde Clientes con señal".
- [ ] AC3 — Form: cliente y "Debe S/ X" (deuda local, AC6), "Monto S/" (`parseSoles`), medio con `PAYMENT_METHODS` (por defecto Efectivo), "Queda debiendo S/ Y", botón "Guardar cobro". Validación local `validatePaymentOp` con los textos del servidor: monto inválido → `Monto inválido: "…"`; > `MAX_AMOUNT` → "Monto demasiado alto"; deuda ≤ 0 → "El cliente no tiene deuda"; monto > deuda → "El cliente debe S/ X".
- [ ] AC4 — Guardar → op `{ kind: "payment", id: crypto.randomUUID(), customerId, customerName, amount, method, sheetId, at, userId, state: "pending" }`; `sheetId = sheetFor(sheets, routeId, me)`: hoja `EN_RUTA` de esa ruta con `driverId === me.id`, o `driverId === null` si soy `DUENO`; si no hay → `null`. Sube igual que 025 (al abrir, `online`, al guardar, "Subir ahora"); el chip "N por subir" la cuenta.
- [ ] AC5 — Sync, op `payment` en su tx: `claim(id, pedido_id = null)` → sin fila = `duplicate`. Con `sheetId`: hoja no `EN_RUTA` → "La hoja ya se liquidó; el dueño debe registrar el cobro desde Clientes"; `driverId` ≠ `me.id` (y no es `DUENO` con `driverId` null) → "Esta hoja no es tuya"; ruta del cliente ≠ ruta de la hoja → "El cliente no es de la ruta de esta hoja" (en ese orden: no se revela la ruta de clientes de hojas ajenas). Sin `sheetId` y `!canSee("/clientes")` → "Solo puedes cobrar a clientes de tu hoja en ruta". Luego `registerPaymentInTx` (bloquea cliente, compara con deuda actual): textos actuales ("El cliente no existe", "El cliente no tiene deuda", "El cliente debe S/ X"). Rechazo = rollback.
- [ ] AC6 — Deuda local sin doble conteo: un cobro resta de la deuda mostrada (en hojas y en deudores) si está `pending`, o si está `sent` con `sentAt > downloadedAt`; rechazados nunca. Tras subir y volver a descargar, el servidor ya lo trae y la op deja de restar. Entrega y cobro del mismo cliente se suman bien (`applyQueue`).
- [ ] AC7 — `ok`: `ABONO` (`addPayment`) con `sheetId` de la op → entra en `sheetPayments` y en el efectivo esperado de "Cerrar ruta" (spec 022); `audit` `account.payment` con `{ amount, method, sheetId, offline: true, opId }`; actor = sesión. `registerPayment` online sin cambio de conducta.
- [ ] AC8 — Rechazados en la tarjeta roja existente: "{cliente} · Cobro S/ X" + motivo + "Entendido". Subido: "Cobrado S/ X · Subido". "Salir" con pendientes: "Tienes N cosas sin subir (entregas, pedidos o cobros)". `isDeliver` deja de tratar `payment` como entrega.

**Prueba:** (a) Repartidor con hoja `EN_RUTA`: Offline → cobrar S/ 20 Efectivo a un cliente de su ruta sin pedido → "1 por subir", deuda local −20 → Online → "Subido"; en `/clientes/[id]/cuenta` un `ABONO`; liquidación muestra +S/ 20 esperado. (b) Reenviar el POST → `duplicate`. (c) Offline cobrar S/ 20, con señal en otra pestaña el dueño cobra toda la deuda → al subir, rechazado "El cliente no tiene deuda". (d) Liquidar antes de subir → rechazado. (e) Dueño sin hoja, cliente de otra ruta → abono sin hoja. (f) iPhone instalada y Android: modo avión, cobrar, cerrar app, abrir con señal → se sube.

## Datos
Sin cambios de esquema: `operaciones_offline.pedido_id` ya es nullable (026); solo se actualiza el comentario en `schema.ts`. IndexedDB sin cambio (op en store `queue`, deudores dentro del snapshot `today`).

## Contratos
- `src/modules/accounts/payment.ts` (server-only): `registerPaymentInTx(tx, { customerId, amount, method, sheetId? }, actorId, extra?)` → `void`; lanza `PaymentError` (exportada). Cuerpo actual de la tx de `registerPayment` (`lockedBalance` + chequeo + `addPayment` + `audit`); `registerPayment` = parseo + `db.transaction` + `refresh`.
- `listDebtors` agrega `routeId` al select (aditivo).
- `src/modules/delivery/route-snapshot.ts`: `buildDebtors(rows, routeIds | null)` → `SnapshotDebtor[] | null` (lista blanca, filtro de rutas, límite, orden ruta → nombre). `RouteSnapshot` gana `canCollect`, `debtors`.
- `offline-queue.ts`: `PaymentOp` (+ `sentAt?`); `OfflineOp = DeliverOp | OrderOp | PaymentOp`; `isDeliver = !kind || kind === "deliver"`; `validatePaymentOp(debt, amount)`; `sheetFor(sheets, routeId, me)`; `offlinePaid(ops, downloadedAt)` → `Map<customerId, céntimos>`; `applyQueue(sheets, ops, downloadedAt?)` y `applyDebtors(debtors, ops, downloadedAt)` restan con él; `applyResults(ops, results, now?)` pone `sentAt` a cobros `ok`/`duplicate`.
- `schemas.ts`: `paymentOpSchema = { kind: literal("payment"), id: uuid, customerId: uuid, amount: int 1..MAX_AMOUNT, method: enum PAYMENT_METHOD_IDS, sheetId: uuid | null }` en la unión de `offlineOpSchema`.
- `syncOps`: rama `payment` (AC5, AC7); `PaymentError` → `rejected`. Route handler sin cambio de forma.

## Reutilizar
Verificado con Grep:
- `src/modules/accounts/actions.ts` — cuerpo de `registerPayment` (se mueve, no se reescribe); `ledger.ts` — `lockedBalance`, `addPayment` (ya acepta `sheetId`); `schemas.ts` — `MAX_AMOUNT`; `queries.ts` — `listDebtors`.
- `src/modules/delivery/sync.ts` — `claim`, `Duplicate`, patrón de ramas; `queries.ts` — `getMyRoute`, `sheetPayments` (sin cambio: ya suma `ABONO` con hoja); `order-catalog.ts` — `CATALOG_LIMITS`.
- `src/modules/delivery/offline-queue.ts`, `components/my-route.tsx`, `src/lib/offline-store.ts` (`putOp`, `readOps`, `deleteOps`) — 025/026.
- `src/lib/payment.ts` — `PAYMENT_METHODS`, `PAYMENT_METHOD_IDS`; `src/lib/money.ts` — `parseSoles`, `formatSoles`; `src/lib/menus.ts` — `canSee`.
Nuevo: `offline-collect-form.tsx` (`PaymentForm` está atado a la Server Action; se copia su patrón). Sin dependencias nuevas.

## Tareas
- [x] T1 — Extraer `registerPaymentInTx` + `PaymentError` sin cambiar conducta; `routeId` en `listDebtors` · `src/modules/accounts/payment.ts`, `actions.ts`, `queries.ts`, `index.ts`
- [x] T2 — `routeId`/`driverId` en `RouteRow`/`RouteSheet`; `buildDebtors` puro + test (lista blanca aun si la fila trae `creditLimit`, filtro de rutas, límite → null, solo deuda > 0) · `src/modules/delivery/route-snapshot.ts`, `route-snapshot.test.ts`
- [x] T3 — Cola: `PaymentOp`, `isDeliver`, `validatePaymentOp`, `sheetFor`, `offlinePaid`, `applyQueue`/`applyDebtors`, `applyResults` con `sentAt`; test (pending resta, sent antes/después de descarga, rechazado no resta, entrega+cobro mismo cliente, `sheetFor` dueño/repartidor) · `src/modules/delivery/offline-queue.ts`, `offline-queue.test.ts`
- [x] T4 — `getMyRoute` lee `routeId`/`driverId`; `getDebtors(me, sheets)`; `canCollect`/`debtors` en GET (AC1) · `src/modules/delivery/queries.ts`, `src/app/api/mi-ruta/route.ts`, `src/modules/delivery/index.ts`
- [x] T5 — `paymentOpSchema` en la unión; rama `payment` en `syncOps` (AC5, AC7); comentario de `offlineOps` · `src/modules/delivery/schemas.ts`, `src/modules/delivery/sync.ts`, `src/server/db/schema.ts`
- [x] T6 — UI (AC2–AC4, AC6, AC8): form, botones, deuda local, tarjetas, texto de "Salir" · `src/modules/delivery/components/offline-collect-form.tsx`, `my-route.tsx`, `src/modules/auth/components/sign-out-button.tsx`

## Paralelismo
Paralelo: [T1] [T2] [T3] → Paralelo: [T4 (usa T1, T2)] [T5 (usa T1, T3)] → T6.

## Notas
- `isDeliver` hoy es `kind !== "order"`: sin el cambio de T3, un cobro se trataría como entrega en `applyQueue` y en la UI. Colas viejas sin `kind` siguen siendo entregas.
- Deuda local vieja (cobro en oficina mientras la ruta): el servidor rechaza el cobro entero si pasa la deuda actual; el dueño lo registra con señal. Sin abono parcial automático.
- El dueño que cobra a un cliente de una hoja de un repartidor no la liga (el efectivo lo tiene él): `sheetId = null`.
- `sentAt` = hora del servidor: `SyncResult.at` de cada cobro (`ok`: tras el commit; `duplicate`: `creado_en` de la op guardada). Así se compara con `downloadedAt` sin depender del reloj del celular.
- La pantalla muestra una tarjeta "Cobros de hoy" (cliente + "Por subir" o "Cobrado S/ X · Subido"), como "Pedidos tomados hoy".
- Fecha del `ABONO` = al subir. ponytail: válido porque la hoja sigue `EN_RUTA`; pasar `op.at` si hace falta.

## Preguntas
1. ¿El repartidor puede cobrar deuda vieja? Hoy `registerPayment` y el menú `clientes` son solo dueño. Recomendado: sí, pero solo a clientes de las rutas de sus hojas `EN_RUTA` y siempre ligado a la hoja (entra a su efectivo esperado y el dueño lo cuadra al liquidar).
2. ¿El repartidor ve la deuda de todos los clientes de su ruta, aunque no tengan pedido? Recomendado: sí (sin eso no sabe a quién cobrar); solo nombre, ruta y deuda, sin límite de crédito.
3. ¿El dueño puede cobrar sin hoja a clientes de cualquier ruta? Recomendado: sí (mismo permiso que con señal); queda sin hoja y no toca ninguna liquidación.

## Decisiones (aprobado 2026-11-28)
1. El repartidor puede cobrar, solo a clientes de las rutas de sus hojas `EN_RUTA`; el cobro queda en esa hoja.
2. El repartidor ve la deuda de todos los clientes de su ruta, aunque no tengan pedido hoy.
3. El dueño puede cobrar a clientes de cualquier ruta, sin hoja.
