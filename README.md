# Carta Offline

PWA offline-first para menú y pedidos de pequeños negocios de comida. Pensada para regiones con internet poco confiable.

## Stack

- React + Vite
- `vite-plugin-pwa` (service worker + cache de assets)
- Dexie.js (IndexedDB local)
- Supabase (Postgres remoto)

## Primer slice incluido

- Menú de demo cargado en IndexedDB (funciona sin Supabase)
- Crear pedidos con mesa, nota opcional e ítems
- Cola local con UUID generado en el cliente
- Sincronización automática a Supabase cuando hay conexión (polling + eventos online/visibility)
- Barra de estado con pedidos pendientes y resultado de sync
- Cancelación de pedidos (única mutación permitida — nunca se editan ítems ya creados)
- Panel de administración del menú (pestaña **Administrar menú**): crear categorías, activarlas/desactivarlas, crear ítems, editar nombre/precio/descripción/categoría y marcar agotado. Las ediciones de menú sí se sincronizan en ambos sentidos con **última escritura gana** por `updated_at`.
- Display de cocina (pestaña **Cocina**): pedidos activos en orden FIFO, con los ítems a preparar, y un botón para avanzar el estado de cocina (`nuevo → en preparación → listo → entregado`). Al entregarse, el pedido sale del tablero. Funciona entre dispositivos porque el motor ahora también **trae** pedidos desde Supabase (ver abajo).

## Desarrollo local

```bash
npm install
npm run dev
```

Abre la app, carga el menú, y prueba:

1. Crea un pedido online.
2. En DevTools → Network → **Offline**, crea otro pedido.
3. Verifica que aparece como **Pendiente** en la lista.
4. Vuelve a **Online** y espera unos segundos (o pulsa **Reintentar ahora**).
5. Recarga la página estando offline: el menú sigue visible gracias al service worker.

## Configurar Supabase

1. Crea un proyecto en [supabase.com](https://supabase.com).
2. Ejecuta `supabase/schema.sql` en el SQL Editor.
3. Copia `.env.example` a `.env.local` y completa:

```env
VITE_SUPABASE_URL=https://tu-proyecto.supabase.co
VITE_SUPABASE_ANON_KEY=tu-anon-key
```

4. Reinicia `npm run dev`.

Los pedidos usan el mismo UUID local y remoto. El pedido se sube con `upsert` simple (permite que una cancelación actualice el `status` de una fila ya sincronizada); sus ítems, al ser inmutables de verdad, usan `upsert` con `ignoreDuplicates` para evitar duplicados al reintentar.

El menú (categorías e ítems) también se sincroniza en cada ciclo: primero **empuja** lo editado localmente (`upsert` por `id`) y luego **trae** el menú remoto aplicando **última escritura gana** — una fila remota solo pisa la local si su `updated_at` es más nuevo. El menú se empuja **antes** que los pedidos porque `order_items.menu_item_id` referencia por FK a `menu_items`: un ítem creado offline debe existir en Supabase antes de subir un pedido que lo use.

Los pedidos también se **traen** desde Supabase (para que la pantalla de cocina de un dispositivo vea pedidos creados en otro). El contenido del pedido es inmutable, así que el pull solo actualiza el estado (`status`, `kitchen_status`, `cancelled_at`) de un pedido ya conocido cuando la fila remota es más nueva (LWW), y trae los ítems una sola vez al descubrir un pedido nuevo.

El orden de un ciclo de sync es: empujar menú → empujar pedidos → traer menú → traer pedidos.

## Modelo de datos

| Tabla local (Dexie) | Tabla remota (Supabase) | Notas |
|---|---|---|
| `categories` | `categories` | `businessId` / `business_id` desde el día 1 |
| `menuItems` | `menu_items` | Last-write-wins por `updated_at` (activo desde el panel admin) |
| `orders` | `orders` | Contenido inmutable. Solo cambian de estado: cancelar, o avanzar `kitchenStatus` (cocina), ambos por LWW |
| `orderItems` | `order_items` | Snapshot de nombre y precio al crear pedido |

## Despliegue

No está desplegado todavía — requiere tus propias cuentas de Supabase y Vercel. Pasos para cuando quieras hacerlo:

**Backend (Supabase):**
1. Crea un proyecto en [supabase.com](https://supabase.com) (o `npx supabase login` + `npx supabase projects create` si prefieres el CLI).
2. Corre `supabase/schema.sql` en el SQL Editor del proyecto.
3. Copia la URL del proyecto y el `anon key` desde Project Settings → API.

**Frontend (Vercel):**
1. `npx vercel login` (abre el navegador para autenticarte).
2. Desde la raíz del repo: `npx vercel` (o conecta el repo de GitHub desde el dashboard de Vercel para deploys automáticos por push).
3. Configura las variables de entorno del proyecto en Vercel con los mismos valores de `.env.example`:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. `npx vercel --prod` para el deploy de producción. Build command `npm run build`, output `dist/` (Vercel lo detecta automático por ser un proyecto Vite).

Sin estas variables configuradas, la app sigue funcionando 100% offline con la cola local — solo no habrá sincronización remota hasta que las agregues (así lo indica la barra de estado).

## Decisiones de diseño

**Polling vs. Background Sync API:** se eligió polling (10s) + eventos `online`/`visibilitychange` + backoff exponencial en vez de la Background Sync API. Razón: Background Sync no existe en Safari/iOS (una porción grande de dispositivos en LatAm) y en los navegadores que sí la soportan el momento del disparo lo decide el sistema operativo, no la app, lo que la hace menos predecible. El polling es simple, funciona igual en todos los navegadores, y la sincronización de un pedido no necesita ocurrir en el milisegundo exacto en que vuelve la señal.

**`business_id` desde el día 1:** todas las tablas (`categories`, `menu_items`, `orders`) tienen `business_id` desde el esquema inicial, aunque hoy solo exista un negocio demo. Agregar esa columna después implicaría backfill de cada fila y reescribir cada query. Para activar multi-tenant real en el futuro: agregar Supabase Auth, políticas RLS que filtren por `business_id` (vía `auth.jwt()` o una tabla de membresía usuario-negocio), y reemplazar la constante `DEMO_BUSINESS_ID` por el negocio del usuario autenticado.

## Próximos pasos sugeridos

- Auth + RLS multi-tenant por `business_id`
- Realtime de Supabase para la cocina (hoy los pedidos remotos llegan por el polling de 10s; con Realtime aparecerían al instante)
- Mostrar en la barra de estado los cambios de menú/cocina pendientes (hoy el contador solo cuenta pedidos sin sincronizar; el menú y los estados de cocina sí se sincronizan, pero de forma silenciosa)
- Acotar el pull de pedidos (hoy trae todos los del negocio en cada ciclo; a futuro, solo los recientes/activos)
