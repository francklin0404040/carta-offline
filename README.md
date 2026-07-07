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

Los pedidos usan el mismo UUID local y remoto (`upsert` con `ignoreDuplicates`) para evitar duplicados al reintentar.

## Modelo de datos

| Tabla local (Dexie) | Tabla remota (Supabase) | Notas |
|---|---|---|
| `categories` | `categories` | `businessId` / `business_id` desde el día 1 |
| `menuItems` | `menu_items` | Last-write-wins por `updated_at` (futuro) |
| `orders` | `orders` | Inmutable: crear o cancelar |
| `orderItems` | `order_items` | Snapshot de nombre y precio al crear pedido |

## Despliegue

- **Frontend:** Vercel (`npm run build`, output `dist/`)
- **Backend:** Supabase cloud

## Próximos pasos sugeridos

- Auth + RLS multi-tenant por `business_id`
- Panel admin para editar menú
- Display de cocina
- Cancelación de pedidos offline
