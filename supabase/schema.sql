-- carta-offline: esquema multi-tenant (cada cuenta es dueña de un negocio, RLS por owner_id)
-- Ejecutar en el SQL Editor de Supabase. Es idempotente: se puede volver a correr completo.

-- Extensión para UUID (ya viene habilitada en Supabase, pero por si acaso)
create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Negocios. Cada cuenta (auth.users) es dueña de exactamente un negocio.
-- ---------------------------------------------------------------------------
create table if not exists businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete cascade,
  name text not null,
  slug text unique not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table businesses add column if not exists owner_id uuid references auth.users(id) on delete cascade;
create unique index if not exists businesses_owner_id_idx on businesses(owner_id);

-- Apariencia personalizable de la carta (color de acento, forma de esquinas,
-- densidad). Un solo jsonb para no requerir una migración por cada knob nuevo.
alter table businesses add column if not exists theme jsonb not null
  default '{"primaryColor":"#1a5f4a","cornerStyle":"soft","density":"comfortable"}'::jsonb;

-- ---------------------------------------------------------------------------
-- Categorías del menú
-- ---------------------------------------------------------------------------
create table if not exists categories (
  id uuid primary key,
  business_id uuid not null references businesses(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists categories_business_id_idx on categories(business_id);

-- Tipo de comida de la categoría: elige qué imagen genérica usar en los ítems
-- que no tienen foto propia (ver public/images/defaults/).
alter table categories add column if not exists default_image_kind text not null default 'other';
do $$ begin
  alter table categories add constraint categories_default_image_kind_check
    check (default_image_kind in ('drink', 'food', 'bakery', 'dessert', 'other'));
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Ítems del menú (last-write-wins por updated_at)
-- ---------------------------------------------------------------------------
create table if not exists menu_items (
  id uuid primary key,
  business_id uuid not null references businesses(id) on delete cascade,
  category_id uuid not null references categories(id) on delete cascade,
  name text not null,
  description text,
  price_cents integer not null check (price_cents >= 0),
  image_url text,
  is_available boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists menu_items_business_id_idx on menu_items(business_id);
create index if not exists menu_items_category_id_idx on menu_items(category_id);

-- ---------------------------------------------------------------------------
-- Pedidos (inmutables: solo crear o cancelar, nunca editar)
-- El id lo genera el cliente para idempotencia offline
-- ---------------------------------------------------------------------------
do $$ begin
  create type order_status as enum ('active', 'cancelled');
exception when duplicate_object then null; end $$;

-- Estado de cocina: ortogonal a status. El contenido del pedido es inmutable;
-- este estado sí avanza (new -> preparing -> ready -> delivered) con LWW.
do $$ begin
  create type kitchen_status as enum ('new', 'preparing', 'ready', 'delivered');
exception when duplicate_object then null; end $$;

create table if not exists orders (
  id uuid primary key,
  business_id uuid not null references businesses(id) on delete cascade,
  table_number text not null,
  notes text,
  status order_status not null default 'active',
  kitchen_status kitchen_status not null default 'new',
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Por si la tabla orders ya existía de un deploy previo sin la columna.
alter table orders add column if not exists kitchen_status kitchen_status not null default 'new';

create index if not exists orders_business_id_idx on orders(business_id);
create index if not exists orders_created_at_idx on orders(created_at desc);

-- ---------------------------------------------------------------------------
-- Líneas de pedido (snapshot del ítem al momento de crear el pedido)
-- ---------------------------------------------------------------------------
create table if not exists order_items (
  id uuid primary key,
  order_id uuid not null references orders(id) on delete cascade,
  menu_item_id uuid not null references menu_items(id),
  menu_item_name text not null,
  quantity integer not null check (quantity > 0),
  unit_price_cents integer not null check (unit_price_cents >= 0),
  created_at timestamptz not null default now()
);

create index if not exists order_items_order_id_idx on order_items(order_id);

-- ---------------------------------------------------------------------------
-- Negocio demo previo a multi-tenant. Se queda sin owner_id a propósito: con
-- RLS activo nadie puede verlo ni escribirlo. Cada cuenta nueva crea su propio
-- negocio (vacío) desde la app al registrarse.
-- ---------------------------------------------------------------------------
insert into businesses (id, name, slug)
values (
  '00000000-0000-4000-8000-000000000001',
  'Café Demo',
  'cafe-demo'
)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- RLS multi-tenant: cada cuenta solo ve/edita su propio negocio y lo que
-- cuelga de él (categorías, ítems, pedidos, líneas de pedido).
-- ---------------------------------------------------------------------------
alter table businesses enable row level security;
alter table categories enable row level security;
alter table menu_items enable row level security;
alter table orders enable row level security;
alter table order_items enable row level security;

drop policy if exists "businesses_select_own" on businesses;
create policy "businesses_select_own" on businesses
  for select using (owner_id = auth.uid());

drop policy if exists "businesses_insert_own" on businesses;
create policy "businesses_insert_own" on businesses
  for insert with check (owner_id = auth.uid());

drop policy if exists "businesses_update_own" on businesses;
create policy "businesses_update_own" on businesses
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "categories_select_own" on categories;
create policy "categories_select_own" on categories
  for select using (business_id in (select id from businesses where owner_id = auth.uid()));

drop policy if exists "categories_insert_own" on categories;
create policy "categories_insert_own" on categories
  for insert with check (business_id in (select id from businesses where owner_id = auth.uid()));

drop policy if exists "categories_update_own" on categories;
create policy "categories_update_own" on categories
  for update using (business_id in (select id from businesses where owner_id = auth.uid()))
  with check (business_id in (select id from businesses where owner_id = auth.uid()));

drop policy if exists "menu_items_select_own" on menu_items;
create policy "menu_items_select_own" on menu_items
  for select using (business_id in (select id from businesses where owner_id = auth.uid()));

drop policy if exists "menu_items_insert_own" on menu_items;
create policy "menu_items_insert_own" on menu_items
  for insert with check (business_id in (select id from businesses where owner_id = auth.uid()));

drop policy if exists "menu_items_update_own" on menu_items;
create policy "menu_items_update_own" on menu_items
  for update using (business_id in (select id from businesses where owner_id = auth.uid()))
  with check (business_id in (select id from businesses where owner_id = auth.uid()));

drop policy if exists "orders_select_own" on orders;
create policy "orders_select_own" on orders
  for select using (business_id in (select id from businesses where owner_id = auth.uid()));

drop policy if exists "orders_insert_own" on orders;
create policy "orders_insert_own" on orders
  for insert with check (business_id in (select id from businesses where owner_id = auth.uid()));

drop policy if exists "orders_update_own" on orders;
create policy "orders_update_own" on orders
  for update using (business_id in (select id from businesses where owner_id = auth.uid()))
  with check (business_id in (select id from businesses where owner_id = auth.uid()));

drop policy if exists "order_items_select_own" on order_items;
create policy "order_items_select_own" on order_items
  for select using (
    order_id in (select id from orders where business_id in (select id from businesses where owner_id = auth.uid()))
  );

drop policy if exists "order_items_insert_own" on order_items;
create policy "order_items_insert_own" on order_items
  for insert with check (
    order_id in (select id from orders where business_id in (select id from businesses where owner_id = auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- Lectura pública: la carta de un negocio (nombre, tema, categorías activas,
-- ítems disponibles) para la vista de solo lectura en /menu/{slug} — sin
-- login. Son políticas adicionales de SELECT (Postgres las combina con OR con
-- las de arriba), así que no afectan lo que ya puede ver el dueño. Pedidos y
-- líneas de pedido NUNCA son públicos.
-- ---------------------------------------------------------------------------
drop policy if exists "businesses_select_public" on businesses;
create policy "businesses_select_public" on businesses
  for select using (true);

drop policy if exists "categories_select_public" on categories;
create policy "categories_select_public" on categories
  for select using (is_active = true);

drop policy if exists "menu_items_select_public" on menu_items;
create policy "menu_items_select_public" on menu_items
  for select using (is_available = true);

-- ---------------------------------------------------------------------------
-- Pedidos desde la carta pública (cliente anónimo, sin login).
--
-- Solo INSERT, y solo para el rol `anon`. El cliente NO puede leer pedidos
-- (no hay policy de select para anon: sigue mandando `orders_select_own`), ni
-- actualizarlos ni borrarlos — cancelar un pedido sigue siendo del dueño.
--
-- Mitigaciones dentro del WITH CHECK:
--   * un pedido nace 'active'/'new' y sin cancelled_at: nadie puede inyectar
--     un pedido ya "entregado" o pre-cancelado;
--   * límites de longitud en mesa y nota, para que el insert no sea un vector
--     de basura de tamaño arbitrario;
--   * los ítems deben pertenecer al MISMO negocio que el pedido — así nadie
--     mezcla el menú de un negocio en el pedido de otro.
--
-- Lo que esto NO cubre: un atacante con la URL pública puede seguir creando
-- pedidos falsos válidos (spam). Eso necesita rate limiting real (Edge Function,
-- captcha o WAF), no RLS. Queda anotado como pendiente.
--
-- Nota: a propósito NO validamos unit_price_cents contra menu_items.price_cents.
-- Sería tentador, pero rompería el offline-first: un pedido creado sin conexión
-- y subido después de que el dueño cambió el precio sería rechazado para siempre.
-- El precio de la línea es un snapshot, y el dueño ve el pedido antes de cobrar.
-- ---------------------------------------------------------------------------
do $$ begin
  alter table orders add constraint orders_table_number_len
    check (char_length(table_number) between 1 and 16);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table orders add constraint orders_notes_len
    check (notes is null or char_length(notes) <= 200);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table order_items add constraint order_items_quantity_max
    check (quantity <= 99);
exception when duplicate_object then null; end $$;

drop policy if exists "orders_insert_public" on orders;
create policy "orders_insert_public" on orders
  for insert to anon
  with check (
    status = 'active'
    and kitchen_status = 'new'
    and cancelled_at is null
  );

drop policy if exists "order_items_insert_public" on order_items;
create policy "order_items_insert_public" on order_items
  for insert to anon
  with check (
    exists (
      select 1
      from orders o
      join menu_items mi on mi.id = order_items.menu_item_id
      where o.id = order_items.order_id
        and mi.business_id = o.business_id
    )
  );

-- ---------------------------------------------------------------------------
-- Storage: bucket público para fotos de ítems del menú. Público para que las
-- fotos se puedan mostrar con un <img src> simple; solo el dueño del negocio
-- puede subir/editar/borrar dentro de su propia carpeta ({business_id}/...).
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('menu-images', 'menu-images', true)
on conflict (id) do nothing;

drop policy if exists "menu_images_select_own" on storage.objects;
create policy "menu_images_select_own" on storage.objects
  for select using (
    bucket_id = 'menu-images'
    and (storage.foldername(name))[1]::uuid in (select id from businesses where owner_id = auth.uid())
  );

drop policy if exists "menu_images_insert_own" on storage.objects;
create policy "menu_images_insert_own" on storage.objects
  for insert with check (
    bucket_id = 'menu-images'
    and (storage.foldername(name))[1]::uuid in (select id from businesses where owner_id = auth.uid())
  );

drop policy if exists "menu_images_update_own" on storage.objects;
create policy "menu_images_update_own" on storage.objects
  for update using (
    bucket_id = 'menu-images'
    and (storage.foldername(name))[1]::uuid in (select id from businesses where owner_id = auth.uid())
  );

drop policy if exists "menu_images_delete_own" on storage.objects;
create policy "menu_images_delete_own" on storage.objects
  for delete using (
    bucket_id = 'menu-images'
    and (storage.foldername(name))[1]::uuid in (select id from businesses where owner_id = auth.uid())
  );
