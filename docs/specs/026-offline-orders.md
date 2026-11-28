---
id: 026
title: Tomar pedidos sin señal en la ruta + vista simple del empleado
status: done
module: delivery + orders (sync)
---

# 026 — Tomar pedidos sin señal en la ruta + vista simple del empleado

## Objetivo
Quien puede crear pedidos (`canSee("/pedidos/nuevo")`) toma pedidos cliente por cliente en `/mi-ruta` sin señal; se suben solos una sola vez, con la misma regla que `/pedidos/nuevo`. El repartidor entra directo a su hoja.

## Alcance
Incluye: catálogo de venta en la descarga de `/mi-ruta` (rutas, clientes, productos, precios de venta y especiales; nunca costos); formulario "Nuevo pedido" dentro de `/mi-ruta`; op `"order"` en la cola de 025 y en `POST /api/mi-ruta/sync`; `saveOrderInTx` compartido; aterrizaje del repartidor en `/mi-ruta`.
No incluye: editar o anular pedidos offline, meter el pedido a la hoja `EN_RUTA` (queda `PENDIENTE` sin hoja; el stock no se toca hasta la entrega), pedidos offline del `REPARTIDOR` (hoy `pedidos` es `owner` en `MENUS`; ver Preguntas), cliente nuevo offline, stock disponible offline, deuda/límite de crédito en el form offline.

## Criterios de aceptación
- [ ] AC1 — `GET /api/mi-ruta` agrega `canOrder = canSee("/pedidos/nuevo", role, hidden)` y `catalog`: `null` si `!canOrder` o si pasa los límites (clientes > 2000, presentaciones > 3000, precios especiales > 10000). Catálogo: `routes {id, name, nextVisit}` (`nextVisitDate(days, hoy)`), `customers {id, name, routeId, routeOrder, address}` activos de todas las rutas, `products {id, name, sku, packagings {id, name, factor, price}}` activos, `special {customerId: {packagingId: price}}`. Construido campo por campo (lista blanca): ninguna clave `cost|costo|margin|margen|%`.
- [ ] AC2 — En `/mi-ruta`, con `catalog`: botón grande "Nuevo pedido" (`btn-primario btn-pedido`) arriba, visible aunque no haya hoja hoy. Con `canOrder` y `catalog: null`: "Hay demasiados productos o clientes para guardar sin señal; usa Pedidos con señal". Sin `canOrder`: nada.
- [ ] AC3 — Form offline (mismo URL `/mi-ruta`, estado local; el SW solo guarda esa página): elegir ruta (chips) → clientes en `routeOrder` con buscador → `ProductPicker` → líneas con presentación, − / +, precio `priceFor` (etiqueta "Especial"), total en vivo; "Entrega" `<input type="date">` por defecto `nextVisit` de la ruta, `min` = hoy (Lima). Texto: "Precio de referencia; al subir se usa el precio vigente".
- [ ] AC4 — Validación local (`validateOrderOp`): 1–80 líneas, cantidad 1..`MAX_QTY`, sin presentación repetida, fecha ≥ hoy. Guardar → op `{ kind: "order", id: crypto.randomUUID(), customerId, deliveryOn, lines, at, total, customerName }` a la cola; aparece en "Pedidos tomados hoy" con "Por subir". Sube igual que 025 (al abrir, `online`, al guardar, "Subir ahora"); el chip "N por subir" cuenta ambos tipos.
- [ ] AC5 — Sync: `syncSchema.ops` = unión de entrega (sin `kind` o `kind: "deliver"`, colas viejas siguen válidas) y pedido (`kind: "order"`, campos de `orderSchema` sin `id`). Por op de pedido, en su tx: `INSERT operaciones_offline (id, usuario_id, pedido_id = null) ON CONFLICT DO NOTHING RETURNING` → sin fila = `duplicate`; `!canSee("/pedidos/nuevo")` → rechazo "No puedes tomar pedidos"; `saveOrderInTx` → `UPDATE operaciones_offline SET pedido_id`. Rechazo = rollback (id no queda).
- [ ] AC6 — Conflictos al subir (textos actuales de `saveOrder`, el pedido entero se rechaza): producto desactivado → "Hay productos inactivos o eliminados; quítalos del pedido"; cliente inactivo → "El cliente no existe o está inactivo"; fecha pasada → "La fecha de entrega no puede ser pasada". Precio cambiado → se acepta con el precio del servidor (como online); resultado `ok` trae `{ number, total }` y si `total` ≠ local la tarjeta dice "Subido · pedido #N · total actualizado S/ X".
- [ ] AC7 — `ok`: pedido `PENDIENTE`, `hoja_ruta_id` null, `usuario_id` = sesión, precios del servidor, `audit` `order.create` en la misma tx con `{ total, lines, offline: true, opId }`. `saveOrder` online sin cambio de conducta.
- [ ] AC8 — Rechazados en la tarjeta roja existente: "{cliente} · Pedido nuevo" + motivo + "Entendido". Entregas offline (025) siguen igual (`applyQueue` ignora ops `order`). "Salir" con pendientes: "Tienes N cosas sin subir (entregas o pedidos)".
- [ ] AC9 — Vista del empleado: sin código nuevo. Si el dueño oculta "Inicio" a un repartidor en `/menus` (spec 020), login (`redirect("/")`) y la app instalada (`start_url: "/"`) caen en `/mi-ruta` vía `requireUser` → `firstAllowed`. Ve su hoja, clientes en orden, Entregar, "N por subir"; "Nuevo pedido" solo si `canOrder`. Nunca costos.

**Prueba:** (a) Dueño, Chrome: descargar → Offline → 2 pedidos de clientes distintos (uno con precio especial) → "2 por subir" → Online → "Subido · pedido #N", en `/pedidos?fecha=…` con precios del servidor. (b) Reenviar el POST → `duplicate`, sin pedido nuevo. (c) Offline: tomar pedido, con señal en otra pestaña desactivar el producto → rechazado con motivo. (d) Cambiar precio antes de subir → `ok` con total actualizado. (e) Repartidor con "Inicio" oculto: login → `/mi-ruta`, sin "Nuevo pedido"; JSON del GET sin `catalog` ni costos. (f) iPhone Safari instalada y Android Chrome: modo avión, tomar pedido, cerrar app, abrir con señal → se sube.

## Datos
Migración aditiva: `operaciones_offline.pedido_id` pasa a nullable (`ALTER COLUMN … DROP NOT NULL`; FK se queda). Revisar que el SQL generado solo tenga eso. IndexedDB sin cambio de versión (catálogo dentro del snapshot `today`).

## Contratos
- `src/modules/orders/save-order.ts` (server-only): `saveOrderInTx(tx, { id?, customerId, deliveryOn, lines }, actorId, extra?)` → `{ orderId, number, total, deliveryOn }`; lanza `OrderError` (exportada) con los textos actuales. Incluye los chequeos de fecha. `saveOrder` = parseo + `db.transaction(saveOrderInTx)` + redirect.
- `src/lib/order-math.ts` (movido desde `orders/`): `priceFor`, `orderTotal`, `mergeLine`, `defaultPackaging`, `available`, `MAX_QTY`; ahora lo usan `orders` y `delivery` (cliente).
- `src/modules/delivery/order-catalog.ts` (puro): `buildOrderCatalog(rows, today)` → `OrderCatalog | null` (límites AC1, orden por ruta/`routeOrder`, productos por nombre).
- `getOrderCatalog(today)` en `delivery/queries.ts`; `RouteSnapshot` gana `canOrder: boolean`, `catalog: OrderCatalog | null`.
- `offline-queue.ts`: `OfflineOp = DeliverOp | OrderOp` (`kind?: "deliver"` | `"order"`); `SyncResult` gana `number?`, `total?`; `validateOrderOp(op, today)`.
- `syncOps(me: Pick<CurrentUser, "id" | "role" | "hiddenMenus">, ops)`; el route handler no cambia de forma (401/403/400 como 025).

## Reutilizar
Verificado con Grep:
- `src/modules/orders/actions.ts` — cuerpo de `saveOrder` (se mueve a `saveOrderInTx`, no se reescribe); `sellablePackagings` (`orders/queries.ts`); `specialPriceMap` (`customers/queries.ts`); `nextVisitDate` (`customers/route-days.ts`).
- `src/modules/orders/order-math.ts` — `priceFor`, `mergeLine`, `defaultPackaging`, `orderTotal` (se mueve, no se copia); `orderSchema.shape.lines` (`orders/schemas.ts`).
- `src/modules/delivery/{sync,offline-queue,route-snapshot,queries}.ts`, `components/my-route.tsx`, `src/lib/offline-store.ts` (`putOp`, `readOps`, `deleteOps`) — spec 024/025.
- `src/components/ui/product-picker.tsx` — `ProductPicker`; `src/lib/menus.ts` — `canSee`, `firstAllowed`; `src/lib/money.ts` — `formatSoles`.
Nuevo: `order-catalog.ts` (no hay snapshot de catálogo); `offline-order-form.tsx` (`OrderForm` está atado a `saveOrder` y a stock en vivo; se copia su patrón de líneas, no el componente). Sin dependencias nuevas.

## Tareas
- [x] T1 — `pedido_id` nullable; `db:generate` y revisar SQL · `src/server/db/schema.ts`, `drizzle/0019_*.sql`, `drizzle/meta/*`
- [x] T2 — Mover `order-math.ts`(+test) a `src/lib/`; extraer `saveOrderInTx` + `OrderError`; `saveOrder` lo usa sin cambiar conducta · `src/lib/order-math.ts`, `src/lib/order-math.test.ts`, `src/modules/orders/order-math.ts` (borrar), `order-math.test.ts` (borrar), `save-order.ts`, `actions.ts`, `queries.ts`, `schemas.ts`, `components/order-form.tsx`, `index.ts`
- [x] T3 — `buildOrderCatalog` puro + test (lista blanca sin costos aun si las filas los traen, límites → null, orden, especiales dispersos) · `src/modules/delivery/order-catalog.ts`, `order-catalog.test.ts`
- [x] T4 — Cola: unión `OfflineOp`, `validateOrderOp`, `applyQueue` ignora `order`, ops viejas sin `kind` = entrega; test · `src/modules/delivery/offline-queue.ts`, `offline-queue.test.ts`
- [x] T5 — `getOrderCatalog` + `canOrder`/`catalog` en GET (AC1) · `src/modules/delivery/queries.ts`, `route-snapshot.ts` (tipo), `src/app/api/mi-ruta/route.ts`, `src/modules/delivery/index.ts`
- [x] T6 — Unión en `syncSchema`, rama `order` en `syncOps` (AC5–AC7) · `src/modules/delivery/schemas.ts`, `src/modules/delivery/sync.ts`
- [x] T7 — UI (AC2–AC4, AC8): form, "Pedidos tomados hoy", rechazados, `opOf` solo entregas, texto de "Salir" · `src/modules/delivery/components/offline-order-form.tsx`, `my-route.tsx`, `src/modules/auth/components/sign-out-button.tsx`

## Paralelismo
T1 → Paralelo: [T2] [T3] [T4] → T5 (usa T3) → T6 (usa T1, T2, T4) → T7 (usa T2, T4, T5).

## Notas
- Colas de 025 ya guardadas en celulares no tienen `kind`: servidor y `applyQueue` las tratan como entrega. No migrar IndexedDB.
- Precio del servidor gana: `saveOrderInTx` nunca confía en precios del cliente (igual que online); cambios de precio entre descarga y subida son raros y el dueño ve el total real.
- Fecha por defecto = `nextVisit` calculado al descargar; si se sube después de esa fecha se rechaza (el dueño lo vuelve a tomar). ponytail: sin re-fechado automático; agregar si pasa seguido.
- `#N` del pedido se asigna al subir (serial), no offline.
- Tamaño típico (300 clientes, 400 presentaciones) ≈ 60 KB; tope ≈ 600 KB.

## Preguntas
1. ¿El repartidor puede tomar pedidos offline? Recomendado: no en 026 (`saveOrder` y el menú `pedidos` son solo dueño). Si sí, spec aparte con menú nuevo "Tomar pedidos" (no `owner`) y `canOrder` por ese menú.
2. ¿Ocultar "Inicio" por defecto al crear un repartidor, para que aterrice en `/mi-ruta` sin configurar? Recomendado: no; el dueño lo oculta una vez en `/menus` (cero código, ya probado en `menus.test.ts`).
3. ¿Clientes de todas las rutas o solo de la ruta de la hoja de hoy? Recomendado: todas (el dueño hace preventa sin hoja; el catálogo es chico y tiene tope).

## Decisiones (aprobado 2026-11-28)
1. El empleado no toma pedidos en 026 (solo el dueño); si se necesita, spec aparte con menú propio.
2. "Inicio" no se oculta por defecto al crear un empleado; el dueño lo oculta en `/menus`.
3. Clientes de todas las rutas.
