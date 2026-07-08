-- carta-offline: esquema mínimo con business_id desde el día 1 (multi-tenant futuro)
-- Ejecutar en el SQL Editor de Supabase cuando tengas tu proyecto listo.

-- Extensión para UUID (ya viene habilitada en Supabase, pero por si acaso)
create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Negocios (multi-tenant futuro — por ahora un solo registro de demo)
-- ---------------------------------------------------------------------------
create table if not exists businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text unique not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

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
-- Datos de demo. El negocio, las categorías y los ítems del menú son
-- necesarios: los ítems se referencian por FK desde order_items al sincronizar
-- pedidos creados offline, así que deben existir en Supabase con los mismos ids
-- que el seed local. business_id fijo para que coincida con src/lib/constants.ts
-- ---------------------------------------------------------------------------
insert into businesses (id, name, slug)
values (
  '00000000-0000-4000-8000-000000000001',
  'Café Demo',
  'cafe-demo'
)
on conflict (id) do nothing;

-- Categorías e ítems del menú: DEBEN coincidir (id, business_id) con el seed
-- local en src/data/seedMenu.ts. Si no existen aquí, el FK
-- order_items.menu_item_id -> menu_items(id) rompe al sincronizar el primer
-- pedido creado offline.
insert into categories (id, business_id, name, sort_order, is_active)
values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'Bebidas calientes', 1, true),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Panadería', 2, true),
  ('10000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'Platos', 3, true)
on conflict (id) do nothing;

insert into menu_items (id, business_id, category_id, name, description, price_cents, image_url, is_available, sort_order)
values
  ('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Café americano', 'Café filtrado, taza mediana', 3500, '/images/cafe.svg', true, 1),
  ('20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Capuccino', 'Espresso con leche espumada', 4500, '/images/capuccino.svg', true, 2),
  ('20000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 'Croissant', 'Mantequilla, horneado del día', 2800, '/images/croissant.svg', true, 1),
  ('20000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 'Empanada de queso', 'Horneada', 3200, '/images/empanada.svg', true, 2),
  ('20000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', 'Desayuno completo', 'Huevos, arepa, queso y jugo', 12000, '/images/desayuno.svg', true, 1),
  ('20000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', 'Sándwich de pollo', 'Pollo, aguacate, tomate', 9500, '/images/sandwich.svg', true, 2)
on conflict (id) do nothing;

-- RLS deshabilitado en MVP — habilitar cuando agregues auth multi-tenant
-- alter table categories enable row level security;
-- create policy "tenant_isolation" on categories
--   using (business_id = (auth.jwt() ->> 'business_id')::uuid);
