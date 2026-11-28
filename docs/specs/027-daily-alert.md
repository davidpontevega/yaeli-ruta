---
id: 027
title: Aviso diario en el celular (vencimientos y stock bajo)
status: done
module: notifications
---

# 027 — Aviso diario en el celular

## Objetivo
Un dueño que activó "Avisos en el celular" recibe cada mañana (7:00 Lima) un aviso con lotes vencidos/por vencer y productos por acabarse; al tocarlo se abre la pantalla correspondiente.

## Alcance
Incluye: Web Push con VAPID (`web-push`), tabla de suscripciones, tarjeta de activar/desactivar/probar en Inicio, cron diario de Vercel, `push`/`notificationclick` en `public/sw.js`, desuscribir el celular al "Salir".
No incluye: avisos al repartidor, avisos de pedidos/cobros/precios, elegir la hora, más de un aviso al día, reintentos si el cron falla un día.

## Criterios de aceptación
- [ ] AC1 — Mensaje (`dailyAlert`, puro): partes en este orden, solo si > 0 y si el usuario ve la pantalla: "N lote(s) vencido(s)", "1 lote vence / N lotes vencen esta semana" (`within7`), "1 producto / N productos por acabarse" (`lowStock`). Título "Revisa hoy", cuerpo = partes unidas por " · ". `url`: solo vencimientos → `/vencimientos`; solo stock → `/stock?falta=1`; ambos → `/`. Sin partes → `null` = **no se envía nada**.
- [ ] AC2 — Ver = `canSee("/vencimientos" | "/stock", role, hiddenMenus)`. Destinatarios: usuarios `DUENO` activos con suscripción. Nunca costos (solo conteos).
- [ ] AC3 — Tarjeta "Avisos en el celular" en Inicio (columna de celular, solo `DUENO` que ve `/vencimientos` o `/stock`; nada si falta `NEXT_PUBLIC_VAPID_PUBLIC_KEY`). Estados:
  - no soportado, iPhone sin instalar: "En iPhone los avisos solo funcionan con la app instalada: Compartir → Agregar a inicio, ábrela desde el ícono y vuelve aquí (iOS 16.4 o más)".
  - no soportado, otro: "Este navegador no permite avisos".
  - bloqueado (`Notification.permission === "denied"`): "Bloqueaste los avisos. Actívalos en Ajustes del celular → Notificaciones → Yaeli Ruta (iPhone) o en el candado junto a la dirección (Android)".
  - desactivado: botón "Activar avisos" — el permiso se pide **solo dentro del tap**.
  - activado: "Te avisamos cada mañana a las 7:00 si algo vence o falta" + "Probar aviso" + "Desactivar".
- [ ] AC4 — Activar: `requestPermission` → `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })` → `savePushSubscription`. Al abrir Inicio en estado activado se vuelve a guardar (upsert por `endpoint`: reasigna al usuario actual y repara filas borradas).
- [ ] AC5 — "Probar aviso" envía a las suscripciones del usuario actual el mensaje real de hoy, o "Todo en orden hoy" (`ALL_GOOD`, url `/`) si es `null`. Error visible si falla.
- [ ] AC6 — Cron `GET /api/avisos/diario`: sin `Authorization: Bearer ${CRON_SECRET}` (o sin `CRON_SECRET` configurado) → 401. Con él: un `getAlertCounts()`, mensaje por usuario, envío a cada suscripción; 404/410 del servicio push → borrar la fila; otros errores se registran y no cortan el resto. Responde `{ sent, skipped, removed, failed }`.
- [ ] AC7 — SW: `push` muestra la notificación (`icon: /icon-192.png`, `tag: "aviso-diario"` para que la de hoy reemplace a la de ayer, `data.url`). `notificationclick`: cierra, enfoca una ventana abierta de la app y la navega a `url`; si no hay, `openWindow(url)`.
- [ ] AC8 — "Salir" desuscribe este celular (`subscription.unsubscribe()` en el navegador, dentro del `try` existente; un fallo no impide salir). La fila del servidor se borra en el siguiente envío (410).
- [ ] AC9 — Auditoría `push.subscribe` / `push.unsubscribe` (entity `user`, entityId = usuario) en la misma tx; nunca el endpoint ni las claves en `details`.

**Prueba:** (a) Android Chrome: activar → "Probar aviso" → aparece; tocar abre la URL. (b) iPhone en Safari sin instalar → texto de instalar; instalada → activar y probar. (c) `curl` al cron sin header → 401; con header → aviso real. (d) Ocultar `/stock` al dueño en `/menus` → el aviso no menciona stock. (e) Todo en orden → cron `skipped`, ningún aviso. (f) Desactivar o Salir → el cron siguiente no le llega (`removed` si quedó fila).

## Datos
Migración aditiva `suscripciones_push`: `id` uuid pk · `usuario_id` uuid not null FK `usuarios` · `endpoint` text not null **unique** · `p256dh` text not null · `auth` text not null · `creado_en` timestamptz default now. Revisar que el SQL generado sea solo `CREATE TABLE` + FK.

## Contratos
- Server Actions (`notifications/actions.ts`, `requireUser("DUENO")`), no route handlers: los llama un componente React (`docs/SETUP.md` §1: `api/` solo para clientes no-React).
  - `savePushSubscription(sub)` — `pushSubscriptionSchema`: `{ endpoint: z.url() https ≤ 2000, keys: { p256dh ≤ 200, auth ≤ 100 } }` (= `sub.toJSON()`). Upsert por `endpoint` + audit. → `{ ok } | { error }`.
  - `deletePushSubscription(endpoint)` — borra solo filas del usuario actual + audit.
  - `sendTestPush()` — AC5. → `{ ok } | { error }`.
- `GET /api/avisos/diario` (route handler, cliente = Vercel Cron) — AC6. Comparación del header con `timingSafeEqual`.
- `src/modules/notifications/push.ts` (server-only): `sendPush(subs, payload)` con `web-push` (`setVapidDetails(VAPID_SUBJECT, NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)`), borra 404/410, devuelve conteos. `sendDailyAlerts()` lo usa el cron.
- `daily-alert.ts` (puro): `dailyAlert(counts: { expired; within7; lowStock }, see: { expiry: boolean; stock: boolean }) → { title; body; url } | null`; `ALL_GOOD`.
- `src/lib/push-device.ts` (navegador): `pushState()` → `"unsupported-ios" | "unsupported" | "denied" | "on" | "off"`, `deviceSubscription()`. Lo usan la tarjeta y `SignOutButton` (dos módulos → `lib/`).

## Reutilizar
Verificado con Grep:
- `getAlertCounts` (`@/modules/inventory`) — `expired`, `within7`, `lowStock`; no se escribe otra consulta.
- `canSee` (`src/lib/menus.ts`); `requireUser` (`src/server/auth.ts`); `audit`, `db` (`src/server/db`).
- `SignOutButton` (`src/modules/auth/components/sign-out-button.tsx`) — su `try` de limpieza; `SwRegister` ya registra `/sw.js` con scope `/`.
- Patrón de route handler: `src/app/api/mi-ruta/sync/route.ts` (`noStore`, `fail`).
- `public/icon-192.png`; pluralización como `plural` de `expiry-card.tsx` (local, no se exporta: es una línea).
Nuevo: módulo `src/modules/notifications/` (no existe nada de push). Dependencia `web-push` (+ `@types/web-push` dev): cifrado RFC 8291 (ECDH + HKDF + AES-GCM) y JWT VAPID ES256 no son "unas líneas"; error de cifrado = avisos que no llegan sin pista. Es lo que indica `node_modules/next/dist/docs/01-app/02-guides/progressive-web-apps.md`.

## Tareas
- [x] T1 — Tabla + migración; `db:generate` y revisar SQL · `src/server/db/schema.ts`, `drizzle/0020_*.sql`, `drizzle/meta/*`
- [x] T2 — `dailyAlert` + `ALL_GOOD` + test (vacío → null, singular/plural de cada parte, pantalla oculta omite su parte, las 3 URLs, todo oculto → null) · `src/modules/notifications/daily-alert.ts`, `daily-alert.test.ts`
- [x] T3 — `npm i web-push` + `-D @types/web-push`; `sendPush`, `sendDailyAlerts`, lecturas · `package.json`, `package-lock.json`, `src/modules/notifications/push.ts`, `queries.ts`, `index.ts` (exporta `sendDailyAlerts`)
- [x] T4 — Actions + schema (AC4, AC5, AC9) · `src/modules/notifications/actions.ts`, `schemas.ts`, `index.ts`
- [x] T5 — Cron: route, `vercel.json` `{"crons":[{"path":"/api/avisos/diario","schedule":"0 12 * * *"}]}`, excluir `api/avisos/diario` del `matcher` de `src/proxy.ts` (si no, el proxy devuelve 401 por falta de cookie), variables en `.env.example` (vacías) · `src/app/api/avisos/diario/route.ts`, `vercel.json`, `src/proxy.ts`, `.env.example`
- [x] T6 — SW `push` + `notificationclick` (AC7) · `public/sw.js`
- [x] T7 — UI (AC3, AC4, AC8) · `src/lib/push-device.ts`, `src/modules/notifications/components/push-card.tsx`, `src/modules/notifications/index.ts`, `src/app/(app)/page.tsx`, `src/modules/auth/components/sign-out-button.tsx`

## Paralelismo
Grupo 0: T1 · Paralelo: [T2] [T6] · luego T3 (usa T1, T2) · luego [T4] [T5] (solo T4 toca `index.ts`) · luego T7 (usa T4; toca `index.ts` después de T4).

## Notas
- Lima no tiene horario de verano: 7:00 Lima = `0 12 * * *` UTC fijo. En Hobby, Vercel corre el cron una vez al día **en algún momento de esa hora** (7:00–7:59); basta. Vercel manda `Authorization: Bearer $CRON_SECRET` solo si la variable existe.
- ponytail: si Vercel invoca el cron dos veces, llegan dos avisos con el mismo `tag` (el segundo reemplaza al primero); sin registro de "ya enviado hoy". Agregar si molesta.
- ponytail: si `unsubscribe()` falla sin señal al Salir, el celular sigue recibiendo conteos (sin costos) hasta que otro usuario active avisos ahí (upsert reasigna). Borrar en servidor al salir si pasa.
- iOS: `PushManager` solo existe con `navigator.standalone`/`display-mode: standalone`; detectar iPhone por `userAgent` solo para elegir el texto.

## Preguntas
1. ¿Dónde va la tarjeta? Recomendado: Inicio (columna de celular), donde el dueño la ve sin buscar. Alternativa: "Usuarios y PIN".
2. ¿El repartidor también recibe? Recomendado: no (pedido = dueño; el repartidor no decide compras). Si sí, mismo código cambiando `requireUser("DUENO")` por `requireUser()`.
3. ¿"Por vencer" = 7 días o 30? Recomendado: 7 ("esta semana"); 30 repetiría lo mismo todo el mes.

## Pasos del humano
1. Generar claves una vez: `npx web-push generate-vapid-keys` (y `CRON_SECRET`: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`).
2. En Vercel (yaeli-ruta → Settings → Environment Variables, Production) y en `.env.local`: `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:<correo del dueño>`, `CRON_SECRET`. Nunca commitear.
3. `npm run db:migrate` (aditivo) y redeploy (la clave pública `NEXT_PUBLIC_` se incrusta en el build). Ver el cron en Vercel → Settings → Cron Jobs.

## Decisiones (aprobado 2026-11-28)
1. La tarjeta "Avisos en el celular" va en Inicio (columna de celular).
2. Solo el dueño recibe el aviso.
3. "Por vencer" en el aviso = 7 días ("esta semana").
