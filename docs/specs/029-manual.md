---
id: 029
title: Manual con fotos — "Ayuda" dentro de la app
status: done
module: help
---

# 029 — Manual con fotos

## Objetivo
Un dueño o repartidor abre "Ayuda" en el celular (con o sin señal) y sigue, paso a paso y con capturas, la guía de lo que quiere hacer; el repartidor solo ve sus guías y nunca una captura con costos.

## Alcance
Incluye: menú `ayuda` visible a ambos roles; página `/ayuda` con índice, buscador de texto y guías (para qué sirve, pasos numerados de una acción, capturas, "Si algo sale mal"); contenido en TSX/TS estático; script repetible de capturas con el Chrome instalado (sin dependencias); `/ayuda` y sus imágenes disponibles sin señal; enlace "?" en 6 pantallas clave; se imprime bien con el navegador.
No incluye: MDX ni librería de búsqueda, PDF generado, video, capturas de Android/iPhone nativo (instalar = solo texto), traducciones, editar el manual desde la app.

## Guías (verificadas contra `MENUS`, `app-nav.tsx` y specs 018–027)
`quién`: D = solo dueño · T = todos (capturas con sesión REPARTIDOR). Pantalla = `href` usado con `canSee`.
| id | Título | quién | pantalla |
|---|---|---|---|
| `entrar` | Entrar con tu PIN e instalar la app (Android: Chrome › "Instalar app"; iPhone: Safari › Compartir › "Agregar a inicio") | T | `/login` |
| `inicio` | Inicio: qué atender hoy | D | `/` |
| `avisos` | Avisos en el celular (activar, probar; iPhone solo con la app instalada) | D | `/` |
| `productos` | Registrar un producto y sus precios | D | `/productos` |
| `catalogo` | Catálogo para clientes (fotos e imágenes para WhatsApp) | D | `/productos/catalogo` |
| `llego` | Llegó mercadería (piso, lote, vencimiento, leer factura) | D | `/recepciones/nueva` |
| `stock` | Stock y traslados entre pisos | D | `/stock` |
| `vencer` | Por vencer | D | `/vencimientos` |
| `proveedor` | Pedir a proveedor (lo que falta, WhatsApp, crear lista) | D | `/compras` |
| `clientes` | Clientes, rutas y precios especiales | D | `/clientes` |
| `cobrar` | Fiado y registrar cobro en la oficina | D | `/deudores` |
| `pedido` | Anotar un pedido (cliente llamó) | D | `/pedidos/nuevo` |
| `hoja` | Armar la hoja de ruta y elegir quién reparte | D | `/reparto` |
| `cargar` | Lista para cargar y Cargar vehículo (pasos ①–④) | D | `/reparto` |
| `entregar-oficina` | Entregar y cobrar desde la oficina | D | `/pedidos` |
| `cerrar` | Cerrar ruta (sobrante, efectivo) | D | `/reparto` |
| `usuarios` | Usuarios, PIN y menús | D | `/usuarios` |
| `mi-ruta` | Mi ruta de hoy (descargar antes de salir) | T | `/mi-ruta` |
| `entregar` | Entregar y cobrar en la ruta | T | `/mi-ruta` |
| `sin-senal` | Sin señal: qué funciona, "N por subir", Subir ahora, rechazados | T | `/mi-ruta` |
| `pedido-ruta` | Tomar un pedido en la ruta (con o sin señal) | D | `/pedidos/nuevo` |
| `cobrar-deuda` | Cobrar deuda en la ruta — **placeholder de spec 028** | T | `/mi-ruta` |
| `salir` | Salir (aviso de entregas sin subir) | T | — |
`cobrar-deuda`: si 028 está `done` al implementar, pasos según `docs/specs/028-offline-collect-debt.md`; si no, un solo paso "Cobra la deuda junto con una entrega (spec 025)" y se completa al cerrar 028.

## Criterios de aceptación
- [ ] AC1 — Menú "Ayuda" (`ayuda`, grupo Más, ambos roles, ocultable en `/menus`) y pestaña en `SectionNav`/`SideNav`.
- [ ] AC2 — `/ayuda` muestra solo guías con `(quién = T o rol DUENO) && canSee(pantalla, rol, ocultos)`; el filtro corre en el servidor (al repartidor no le llega el texto de guías D).
- [ ] AC3 — Buscador: filtra por título, para qué sirve, pasos y consejos, sin tildes ni mayúsculas ("cobro" encuentra "Cobrar"); sin resultados → estado vacío.
- [ ] AC4 — Cada guía tiene `id` como ancla (`/ayuda#llego` salta a ella), pasos numerados, captura(s) `<img loading="lazy">` 390×844 con `alt`.
- [ ] AC5 — Botón "?" (enlace `/ayuda#<id>`) en: Llegó mercadería, `/reparto/[id]`, Entregar (`/pedidos/[id]/entregar`), Nuevo pedido, Mi ruta de hoy, Fiado (`/deudores`).
- [ ] AC6 — Sin señal: abrir `/ayuda` muestra la última copia con sus imágenes (las de las guías visibles). Guardar `/ayuda` no borra la copia de `/mi-ruta` ni al revés; "Salir" borra ambas.
- [ ] AC7 — Imprimir (Ctrl+P): sin nav ni buscador, todas las guías visibles, imágenes a media página, sin cortar un paso.
- [ ] AC8 — `npx tsx --env-file=.env.local scripts/manual-shots.mts [--base http://localhost:3000]` regenera `public/manual/*.webp`; total ≤ 3 MB, cada una ≤ 120 KB (avisa si no).
- [ ] AC9 — Script sin mutaciones: toda petición del navegador que no sea GET/HEAD se cancela y el script termina con error; las sesiones temporales se borran por id en `finally` (también si falla).
- [ ] AC10 — Guías T usan solo capturas `as: "REPARTIDOR"` (o sin sesión para `/login`); lo verifica el test.

## Datos
Sin cambios de esquema. El script inserta y borra filas en `sesiones` (ver Notas).

## Contratos
- `src/modules/help/guides.ts`: `type Shot = { file: string; url: string; as: Role | null; click?: string[]; offline?: boolean }`; `type Guide = { id; title; who: "D" | "T"; href?: string; purpose: string; steps: { text: string; shot?: Shot }[]; tips: string[] }`; `GUIDES: Guide[]`. Puro (lo importa el script).
- `src/modules/help/help-filter.ts`: `visibleGuides(guides, role, hidden)`, `matchGuide(guide, q)`.
- `src/app/(app)/ayuda/page.tsx`: `requireUser()` (cualquier rol) → `<HelpPage guides={visibleGuides(...)} />`.
- `src/lib/offline-store.ts`: `cacheShell(urls, cache = SHELL)` (reemplaza solo esa caché); `shellUrls()` movido desde `my-route.tsx`.

## Reutilizar
Verificado con Grep:
- `src/lib/menus.ts` — `MENUS`, `canSee` (visibilidad); `src/server/auth.ts` — `requireUser`.
- `src/lib/offline-store.ts` — `cacheShell`, `clearOfflineData` (ya borra `yr-shell-*`); `shellUrls` de `src/modules/delivery/components/my-route.tsx` (se mueve, no se copia).
- `public/sw.js` — navegación red→caché 5 s, `isAsset`.
- `src/components/ui/empty-state.tsx`; `print:hidden` ya en `app-nav.tsx`.
- `scripts/reset-demo.mts` — patrón `Pool` + drizzle y regla "primer usuario activo del rol" (es el repartidor de las hojas demo).
- Node 24 trae `WebSocket` global → CDP sin `puppeteer`; `Page.captureScreenshot` admite `format: "webp"` → sin `sharp`.
Nuevo: módulo `help` (no existe nada de ayuda).

## Tareas
- [x] T1 — Menú `ayuda` (Más, sin `owner`) + pestaña en `SECTIONS` + casos en test · `src/lib/menus.ts`, `src/lib/menus.test.ts`, `src/components/app-nav.tsx`
- [x] T2 — Tipos y contenido de las 23 guías (español simple, una acción por paso, 1 captura por guía, 2–3 solo si cambia la pantalla) · `src/modules/help/guides.ts`
- [x] T3 — `visibleGuides`, `matchGuide` + test (repartidor no ve D, menú oculto quita guía, búsqueda sin tildes, AC10 sobre `GUIDES`, `file` únicos) · `src/modules/help/help-filter.ts`, `help-filter.test.ts`
- [x] T4 — Script de capturas (AC8, AC9): lanza Chrome `--headless=new --remote-debugging-port=0` con perfil temporal, lee `DevToolsActivePort`; `Fetch.enable` guarda (no-GET → `failRequest` + error); sesión por rol (token aleatorio, `sha256`, `dispositivo "__prueba__ manual-shots"`, expira en 30 min) → cookie `yr_sesion`; 390×844 DPR 2 móvil; `click` = `querySelector(...).click()` para abrir formularios; `offline` = `Network.emulateNetworkConditions`; webp q≈60 · `scripts/manual-shots.mts`, `public/manual/*.webp`
- [x] T5 — `HelpPage` (cliente: buscador, índice, secciones con ancla, estilos `print:`) + página · `src/modules/help/components/help-page.tsx`, `src/modules/help/index.ts`, `src/app/(app)/ayuda/page.tsx`
- [x] T6 — Offline (AC6): `cacheShell` con nombre de caché + `shellUrls` exportado; `my-route.tsx` lo importa; `HelpPage` guarda `/ayuda` + imágenes visibles en `yr-shell-help-v1`; SW: `caches.match` en todas, `/ayuda` sin señal sirve su copia, `/manual/` como asset, `activate` conserva ambas · `src/lib/offline-store.ts`, `src/modules/delivery/components/my-route.tsx`, `src/modules/help/components/help-page.tsx`, `public/sw.js`
- [x] T7 — `HelpLink` ("?" con `aria-label="Ayuda"`) y colocarlo en las 6 páginas (AC5) · `src/modules/help/components/help-link.tsx`, `src/modules/help/index.ts`, `src/app/(app)/recepciones/nueva/page.tsx`, `src/app/(app)/reparto/[id]/page.tsx`, `src/app/(app)/pedidos/[id]/entregar/page.tsx`, `src/app/(app)/pedidos/nuevo/page.tsx`, `src/app/(app)/mi-ruta/page.tsx`, `src/app/(app)/deudores/page.tsx`

## Paralelismo
Paralelo: [T1] [T2] → Paralelo: [T3] [T4] → T5 → T6 → T7 (T5/T6/T7 comparten `help-page.tsx`/`index.ts`).

## Notas
- Una sola BD (producción): el script **no** crea usuarios (un repartidor nuevo no tendría hoja asignada); solo inserta sesiones para el primer usuario activo de cada rol y las borra por id. La guarda `Fetch` impide Server Actions, `/api/mi-ruta/sync` y suscripción push.
- Las capturas salen de los datos demo (`reset-demo.mts`): los costos que aparecen en guías D son ficticios. `/manual/*.webp` pasa por `src/proxy.ts` (webp no está excluido) → solo con sesión. ponytail: un repartidor que adivine la URL de una captura D ve costos demo; si algún día se capturan datos reales, servirlas por route handler con rol.
- El HTML guardado de `/ayuda` lleva nombre y menús del usuario: por eso va en `yr-shell-*` y se borra al salir.
- Instalar en iPhone/Android no se puede capturar en headless: pasos solo en texto con el nombre exacto del botón.
- Pendiente: re-ejecutar `scripts/manual-shots.mts` cuando JUAN tenga una hoja EN_RUTA de hoy; las capturas `mi-ruta`, `entregar`, `sin-senal`, `cobrar-deuda` del repartidor hoy salen vacías.

## Preguntas
1. ¿Sin señal también para `/ayuda`? Recomendado: sí (T6, ~4 archivos; el repartidor tiene dudas justo en la ruta sin cobertura). Si no, se borra T6 y AC6.
2. ¿Enlaces "?" en pantallas? Recomendado: sí, solo las 6 de AC5; el resto se llega por el menú y el buscador.
3. ¿PDF? Recomendado: no; imprimir/guardar como PDF desde el navegador (AC7) basta para tener una copia en papel.

## Decisiones (aprobado 2026-11-28)
1. `/ayuda` funciona sin señal.
2. Botón "?" en las 6 pantallas propuestas.
3. Sin PDF; se imprime desde el navegador.
4. Se implementa después de 028, así la guía `cobrar-deuda` usa sus pasos reales.
