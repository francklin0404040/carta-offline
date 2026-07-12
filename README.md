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

## Los dos lados de la app

La app tiene dos caras separadas por ruta (`react-router-dom`, tabla en `src/AppRoutes.tsx`):

| Ruta | Quién entra | Qué ve |
|---|---|---|
| `/` | Cliente del negocio (anónimo, QR de la mesa) | Menú, carrito y pedido. Nada administrativo. |
| `/menu/:slug` | Igual que `/`, pero para un negocio concreto | Lo mismo que `/`. Útil con varios negocios en un mismo despliegue. |
| `/admin` | Dueño del negocio | Pedidos, cocina, administrar menú, apariencia. **Pide login.** |

Como la app es multi-tenant (cada cuenta tiene su `slug`), la raíz `/` no puede
adivinar qué carta mostrar: se fija con `VITE_BUSINESS_SLUG`.

## Desarrollo local

```bash
npm install
npm run dev
```

Abre las **dos** rutas en pestañas distintas:

- `http://localhost:5173/` → lado del cliente
- `http://localhost:5173/admin` → lado del negocio

Para probar el ciclo completo: crea un ítem en `/admin` → **Administrar menú**, y
recárgalo en `/`. Luego, desde `/`, agrega ítems al carrito y confirma un pedido:
aparece en `/admin` → **Pedidos** y en **Cocina**.

Para probar el offline del cliente:

1. Abre `/` con conexión al menos una vez (la primera carga siempre necesita red:
   no hay PWA que sirva datos que nunca descargó).
2. En DevTools → Network → **Offline**, recarga `/`. El menú sigue ahí.
3. Crea un pedido offline. Aparece la barra "Sin conexión · 1 pendiente(s)".
4. Vuelve a **Online**: el pedido se sube solo (o pulsa **Reintentar ahora**).

## Configurar Supabase

1. Crea un proyecto en [supabase.com](https://supabase.com).
2. Ejecuta `supabase/schema.sql` en el SQL Editor.
3. Copia `.env.example` a `.env.local` y completa:

```env
VITE_SUPABASE_URL=https://tu-proyecto.supabase.co
VITE_SUPABASE_ANON_KEY=tu-anon-key
VITE_BUSINESS_SLUG=tu-negocio-x7f2
```

4. Reinicia `npm run dev`.

El `slug` lo genera la app al registrar el negocio. Lo ves en `/admin`, debajo del
nombre del negocio ("Carta para clientes: /menu/tu-slug").

Los pedidos usan el mismo UUID local y remoto. El pedido se sube con `upsert` simple (permite que una cancelación actualice el `status` de una fila ya sincronizada); sus ítems, al ser inmutables de verdad, usan `upsert` con `ignoreDuplicates` para evitar duplicados al reintentar.

El menú (categorías e ítems) también se sincroniza en cada ciclo: primero **empuja** lo editado localmente (`upsert` por `id`) y luego **trae** el menú remoto aplicando **última escritura gana** — una fila remota solo pisa la local si su `updated_at` es más nuevo. El menú se empuja **antes** que los pedidos porque `order_items.menu_item_id` referencia por FK a `menu_items`: un ítem creado offline debe existir en Supabase antes de subir un pedido que lo use.

Los pedidos también se **traen** desde Supabase (para que la pantalla de cocina de un dispositivo vea pedidos creados en otro). El contenido del pedido es inmutable, así que el pull solo actualiza el estado (`status`, `kitchen_status`, `cancelled_at`) de un pedido ya conocido cuando la fila remota es más nueva (LWW), y trae los ítems una sola vez al descubrir un pedido nuevo.

El orden de un ciclo de sync es: empujar menú → empujar pedidos → traer menú → traer pedidos.

### Dos motores de sync

Lo de arriba describe `src/sync/syncEngine.ts`, el motor del **dueño**. El lado del
cliente usa uno propio y mucho más chico, `src/sync/publicSync.ts`, por dos motivos:

1. El cliente anónimo solo puede **empujar pedidos** y **leer la carta**. No debe
   empujar cambios de menú ni traerse los pedidos del negocio: las RLS se lo negarían
   y el motor entraría en un bucle de error.
2. El dueño sube pedidos con un `upsert` que **actualiza** (necesita poder cancelar un
   pedido ya sincronizado). El anónimo no tiene policy de `UPDATE` sobre `orders`, así
   que un reintento sobre un pedido ya subido sería rechazado. El motor público usa
   insert-or-ignore: idempotente, y suficiente porque el pedido del cliente es inmutable.

Cada lado guarda además su propia base local: `carta-offline-{businessId}` para el
dueño y `carta-offline-public-{businessId}` para la carta pública, para que un dueño
que abre su propia carta en el mismo navegador no mezcle las dos.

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
   - `VITE_BUSINESS_SLUG`
4. `npx vercel --prod` para el deploy de producción. Build command `npm run build`, output `dist/` (Vercel lo detecta automático por ser un proyecto Vite).

El `vercel.json` del repo ya manda todas las rutas a `index.html`, así que entrar
directo a `tu-app.vercel.app/admin` o recargar ahí no da 404. El equivalente offline
lo hace el service worker vía `workbox.navigateFallback` en `vite.config.ts`.

Sin estas variables configuradas, la app sigue funcionando 100% offline con la cola local — solo no habrá sincronización remota hasta que las agregues (así lo indica la barra de estado).

## Decisiones de diseño

**Polling vs. Background Sync API:** se eligió polling (10s) + eventos `online`/`visibilitychange` + backoff exponencial en vez de la Background Sync API. Razón: Background Sync no existe en Safari/iOS (una porción grande de dispositivos en LatAm) y en los navegadores que sí la soportan el momento del disparo lo decide el sistema operativo, no la app, lo que la hace menos predecible. El polling es simple, funciona igual en todos los navegadores, y la sincronización de un pedido no necesita ocurrir en el milisegundo exacto en que vuelve la señal.

**`business_id` desde el día 1:** todas las tablas (`categories`, `menu_items`, `orders`) tienen `business_id` desde el esquema inicial. Agregar esa columna después habría implicado backfill de cada fila y reescribir cada query. Esa decisión es la que permitió activar multi-tenant real (Supabase Auth + RLS por `owner_id`) sin migración dolorosa.

**Una base local por negocio y por lado:** Dexie abre `carta-offline-{businessId}` para el dueño y `carta-offline-public-{businessId}` para la carta pública. Así dos cuentas en el mismo navegador no comparten datos, y el dueño que abre su propia carta como cliente no mezcla sus pedidos administrados con los que hace desde la mesa.

## Seguridad: estado actual y pendientes

**`/admin` ya está protegido.** No es solo una ruta "escondida": pide login con Supabase
Auth (`AuthScreen`), y las RLS del schema filtran por `owner_id = auth.uid()`, así que
aunque alguien entre a `/admin` sin sesión, no ve nada — y aunque saltara la interfaz,
el servidor le niega los datos. Separar las rutas **no** fue lo que aportó la seguridad;
la aportan el login y las RLS, que ya estaban.

**Pendiente #1 — rate limiting de pedidos anónimos.** Para que el cliente pueda pedir
sin login, `orders_insert_public` / `order_items_insert_public` permiten `INSERT` al rol
`anon`. El `WITH CHECK` acota la forma del pedido (nace `active`/`new`, sin
`cancelled_at`, con límites de longitud, y los ítems deben ser del mismo negocio), pero
**nadie impide que un atacante con la URL pública cree pedidos falsos válidos en bucle**.
Eso no se arregla con RLS: necesita una Edge Function con rate limit por IP, un captcha,
o un WAF delante. Es el riesgo real que introdujo la carta pública.

**Pendiente #2 — `businesses_select_public` usa `using (true)`.** Cualquiera puede listar
todos los negocios y leer su `owner_id` (un UUID de `auth.users`). Convendría acotarlo a
las columnas necesarias con una vista, o filtrar por el slug pedido.

## Próximos pasos sugeridos

- Rate limiting del `INSERT` anónimo de pedidos (ver arriba)
- Realtime de Supabase para la cocina (hoy los pedidos remotos llegan por el polling de 10s; con Realtime aparecerían al instante)
- Mostrar en la barra de estado los cambios de menú/cocina pendientes (hoy el contador solo cuenta pedidos sin sincronizar; el menú y los estados de cocina sí se sincronizan, pero de forma silenciosa)
- Acotar el pull de pedidos (hoy trae todos los del negocio en cada ciclo; a futuro, solo los recientes/activos)
