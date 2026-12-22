-- =============================================================================
-- Le Verre Inachevé — Cafe & Order Management
-- Complete Supabase PostgreSQL Schema, Helpers, RPCs, Indexes, RLS & Seed Data
-- =============================================================================

-- Enable required extension for UUID generation
create extension if not exists pgcrypto;

-- Sequence for human-readable sequential order codes (ORD-001, ORD-002, ...)
create sequence if not exists public.order_code_seq start with 1 increment by 1;

-- -----------------------------------------------------------------------------
-- 1. TABLES
-- -----------------------------------------------------------------------------

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  business_type text not null default 'coffee_shop',
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects(id) on delete set null,
  name text not null unique,
  description text,
  price numeric(10,2) not null check (price >= 0),
  stock_qty integer not null default 0 check (stock_qty >= 0),
  is_available boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  telegram_chat_id bigint not null unique,
  telegram_username text,
  full_name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_code text not null unique,
  customer_id uuid not null references public.customers(id) on delete restrict,
  status text not null default 'Pending'
    check (status in ('Pending', 'Preparing', 'Completed', 'Cancelled')),
  total_amount numeric(10,2) not null check (total_amount >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  product_name text not null,
  unit_price numeric(10,2) not null check (unit_price >= 0),
  quantity integer not null check (quantity > 0),
  line_total numeric(10,2) not null check (line_total >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  movement_type text not null
    check (movement_type in ('stock_in', 'stock_out', 'order_deduct', 'order_restore', 'adjustment')),
  quantity_delta integer not null,
  reason text,
  order_id uuid references public.orders(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.shop_settings (
  id integer primary key default 1 check (id = 1),
  shop_name text not null default 'Le Verre Inachevé',
  owner_telegram_chat_id bigint,
  currency text not null default 'USD',
  low_stock_threshold integer not null default 5 check (low_stock_threshold >= 0),
  telegram_bot_username text,
  updated_at timestamptz not null default now()
);

-- Server-side Telegram bot interactive ordering cart state (service_role only)
create table if not exists public.bot_sessions (
  telegram_chat_id bigint primary key,
  cart jsonb not null default '[]'::jsonb,
  state text not null default 'idle' check (state in ('idle', 'awaiting_note')),
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 2. INDEXES
-- -----------------------------------------------------------------------------

create index if not exists idx_products_project_id on public.products(project_id);
create index if not exists idx_products_available on public.products(is_available);
create index if not exists idx_stock_movements_product_id on public.stock_movements(product_id);
create index if not exists idx_stock_movements_order_id on public.stock_movements(order_id);
create index if not exists idx_stock_movements_created_at on public.stock_movements(created_at desc);
create index if not exists idx_customers_telegram_chat_id on public.customers(telegram_chat_id);
create index if not exists idx_orders_customer_id on public.orders(customer_id);
create index if not exists idx_orders_status on public.orders(status);
create index if not exists idx_orders_created_at on public.orders(created_at desc);
create index if not exists idx_order_items_order_id on public.order_items(order_id);
create index if not exists idx_order_items_product_id on public.order_items(product_id);

-- -----------------------------------------------------------------------------
-- 3. UPDATED_AT TRIGGER & HELPER FUNCTIONS
-- -----------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_products_updated_at on public.products;
create trigger trg_products_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

drop trigger if exists trg_orders_updated_at on public.orders;
create trigger trg_orders_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

drop trigger if exists trg_shop_settings_updated_at on public.shop_settings;
create trigger trg_shop_settings_updated_at
  before update on public.shop_settings
  for each row execute function public.set_updated_at();

drop trigger if exists trg_bot_sessions_updated_at on public.bot_sessions;
create trigger trg_bot_sessions_updated_at
  before update on public.bot_sessions
  for each row execute function public.set_updated_at();

-- Verify whether the currently authenticated user is an authorized admin
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admins a
    where a.user_id = auth.uid()
  );
$$;

revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. ATOMIC RPC FUNCTIONS
-- -----------------------------------------------------------------------------

-- Generate next human-readable order code (ORD-001, ORD-002, ...)
create or replace function public.next_order_code()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_seq bigint;
begin
  v_seq := nextval('public.order_code_seq');
  return 'ORD-' || lpad(v_seq::text, 3, '0');
end;
$$;

revoke execute on function public.next_order_code() from public, anon, authenticated;
grant execute on function public.next_order_code() to service_role;

-- Admin-only manual stock adjustment with movement audit log
create or replace function public.adjust_product_stock(
  p_product_id uuid,
  p_movement_type text,
  p_quantity_delta integer,
  p_reason text default null
)
returns public.products
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product public.products;
  v_delta integer;
  v_new_qty integer;
begin
  if not public.is_admin() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Access denied: admin privileges required';
  end if;

  if p_movement_type not in ('stock_in', 'stock_out', 'adjustment') then
    raise exception 'Invalid movement type: %', p_movement_type;
  end if;

  if p_quantity_delta = 0 then
    raise exception 'Quantity change cannot be zero';
  end if;

  if p_movement_type = 'stock_in' then
    v_delta := abs(p_quantity_delta);
  elsif p_movement_type = 'stock_out' then
    v_delta := -abs(p_quantity_delta);
  else
    v_delta := p_quantity_delta;
  end if;

  select * into v_product
  from public.products
  where id = p_product_id
  for update;

  if not found then
    raise exception 'Product not found';
  end if;

  v_new_qty := v_product.stock_qty + v_delta;
  if v_new_qty < 0 then
    raise exception 'Insufficient stock for "%" (current: %, requested change: %)',
      v_product.name, v_product.stock_qty, v_delta;
  end if;

  update public.products
  set stock_qty = v_new_qty
  where id = p_product_id
  returning * into v_product;

  insert into public.stock_movements (
    product_id,
    movement_type,
    quantity_delta,
    reason
  ) values (
    p_product_id,
    p_movement_type,
    v_delta,
    nullif(btrim(coalesce(p_reason, '')), '')
  );

  return v_product;
end;
$$;

revoke execute on function public.adjust_product_stock(uuid, text, integer, text) from public, anon;
grant execute on function public.adjust_product_stock(uuid, text, integer, text) to authenticated, service_role;

-- Atomically place a Telegram customer order, lock rows, validate stock, deduct,
-- compute authoritative server-side totals, and record stock_movements.
-- Restricted strictly to service_role (Edge Functions).
create or replace function public.place_telegram_order(
  p_telegram_chat_id bigint,
  p_telegram_username text,
  p_full_name text,
  p_items jsonb,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer_id uuid;
  v_order_id uuid;
  v_order_code text;
  v_total numeric(10,2) := 0;
  v_item record;
  v_product public.products;
  v_line_total numeric(10,2);
  v_result_items jsonb := '[]'::jsonb;
  v_clean_name text;
  v_clean_username text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Access denied: service_role required';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Order must include at least one item';
  end if;

  v_clean_name := coalesce(nullif(btrim(coalesce(p_full_name, '')), ''), 'Telegram Guest');
  v_clean_username := nullif(btrim(coalesce(p_telegram_username, '')), '');

  -- Upsert customer by Telegram chat ID
  insert into public.customers (telegram_chat_id, telegram_username, full_name)
  values (p_telegram_chat_id, v_clean_username, v_clean_name)
  on conflict (telegram_chat_id) do update
    set telegram_username = coalesce(excluded.telegram_username, public.customers.telegram_username),
        full_name = excluded.full_name
  returning id into v_customer_id;

  v_order_code := public.next_order_code();

  -- Create shell order row first (total updated after item verification)
  insert into public.orders (order_code, customer_id, status, total_amount, notes)
  values (
    v_order_code,
    v_customer_id,
    'Pending',
    0,
    nullif(btrim(coalesce(p_notes, '')), '')
  )
  returning id into v_order_id;

  -- Aggregate duplicate product_ids and lock in deterministic order to avoid deadlocks
  for v_item in
    select
      (elem->>'product_id')::uuid as product_id,
      sum((elem->>'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as elem
    group by (elem->>'product_id')::uuid
    order by (elem->>'product_id')::uuid
  loop
    if v_item.quantity is null or v_item.quantity <= 0 then
      raise exception 'Item quantity must be greater than zero';
    end if;

    select * into v_product
    from public.products
    where id = v_item.product_id
    for update;

    if not found then
      raise exception 'A selected product no longer exists';
    end if;

    if not v_product.is_available then
      raise exception '"%" is currently unavailable', v_product.name;
    end if;

    if v_product.stock_qty < v_item.quantity then
      raise exception 'Only % of "%" remaining in stock', v_product.stock_qty, v_product.name;
    end if;

    v_line_total := round(v_product.price * v_item.quantity, 2);
    v_total := v_total + v_line_total;

    -- Deduct stock atomically
    update public.products
    set stock_qty = stock_qty - v_item.quantity
    where id = v_product.id;

    insert into public.order_items (
      order_id,
      product_id,
      product_name,
      unit_price,
      quantity,
      line_total
    ) values (
      v_order_id,
      v_product.id,
      v_product.name,
      v_product.price,
      v_item.quantity,
      v_line_total
    );

    insert into public.stock_movements (
      product_id,
      movement_type,
      quantity_delta,
      reason,
      order_id
    ) values (
      v_product.id,
      'order_deduct',
      -v_item.quantity,
      'Telegram order ' || v_order_code,
      v_order_id
    );

    v_result_items := v_result_items || jsonb_build_object(
      'product_id', v_product.id,
      'product_name', v_product.name,
      'unit_price', v_product.price,
      'quantity', v_item.quantity,
      'line_total', v_line_total
    );
  end loop;

  update public.orders
  set total_amount = v_total
  where id = v_order_id;

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_code', v_order_code,
    'customer_id', v_customer_id,
    'customer_name', v_clean_name,
    'customer_username', v_clean_username,
    'telegram_chat_id', p_telegram_chat_id,
    'status', 'Pending',
    'total_amount', v_total,
    'notes', nullif(btrim(coalesce(p_notes, '')), ''),
    'items', v_result_items
  );
end;
$$;

revoke execute on function public.place_telegram_order(bigint, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.place_telegram_order(bigint, text, text, jsonb, text) to service_role;

-- Atomically cancel an order and restore stock for every order item
create or replace function public.cancel_order_and_restore_stock(
  p_order_id uuid,
  p_reason text default 'Order cancelled'
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_item record;
  v_clean_reason text;
begin
  if not public.is_admin() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Access denied: admin privileges required';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  if v_order.status = 'Cancelled' then
    raise exception 'Order % is already cancelled', v_order.order_code;
  end if;

  v_clean_reason := coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'Order cancelled');

  for v_item in
    select product_id, quantity
    from public.order_items
    where order_id = p_order_id
    order by product_id
  loop
    update public.products
    set stock_qty = stock_qty + v_item.quantity
    where id = v_item.product_id;

    insert into public.stock_movements (
      product_id,
      movement_type,
      quantity_delta,
      reason,
      order_id
    ) values (
      v_item.product_id,
      'order_restore',
      v_item.quantity,
      v_clean_reason || ' (' || v_order.order_code || ')',
      p_order_id
    );
  end loop;

  update public.orders
  set status = 'Cancelled'
  where id = p_order_id
  returning * into v_order;

  return v_order;
end;
$$;

revoke execute on function public.cancel_order_and_restore_stock(uuid, text) from public, anon;
grant execute on function public.cancel_order_and_restore_stock(uuid, text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY (RLS)
-- -----------------------------------------------------------------------------

alter table public.admins enable row level security;
alter table public.projects enable row level security;
alter table public.products enable row level security;
alter table public.stock_movements enable row level security;
alter table public.customers enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.shop_settings enable row level security;
alter table public.bot_sessions enable row level security;

-- admins: users can read their own row to verify status; admins can read all
drop policy if exists "admins_select_own_or_admin" on public.admins;
create policy "admins_select_own_or_admin"
  on public.admins
  for select
  to authenticated
  using (auth.uid() = user_id or public.is_admin());

-- projects: admin-only full access
drop policy if exists "projects_admin_all" on public.projects;
create policy "projects_admin_all"
  on public.projects
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- products: admin-only full access
drop policy if exists "products_admin_all" on public.products;
create policy "products_admin_all"
  on public.products
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- stock_movements: admin-only full access
drop policy if exists "stock_movements_admin_all" on public.stock_movements;
create policy "stock_movements_admin_all"
  on public.stock_movements
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- customers: admin-only full access
drop policy if exists "customers_admin_all" on public.customers;
create policy "customers_admin_all"
  on public.customers
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- orders: admin-only full access
drop policy if exists "orders_admin_all" on public.orders;
create policy "orders_admin_all"
  on public.orders
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- order_items: admin-only full access
drop policy if exists "order_items_admin_all" on public.order_items;
create policy "order_items_admin_all"
  on public.order_items
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- shop_settings: admin-only full access
drop policy if exists "shop_settings_admin_all" on public.shop_settings;
create policy "shop_settings_admin_all"
  on public.shop_settings
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- bot_sessions: intentionally no client policies (Edge Functions use service_role)

-- -----------------------------------------------------------------------------
-- 6. SEED DATA (Idempotent)
-- -----------------------------------------------------------------------------

-- Default singleton shop settings
insert into public.shop_settings (id, shop_name, currency, low_stock_threshold)
values (1, 'Le Verre Inachevé', 'USD', 5)
on conflict (id) do nothing;

-- Seed flagship project
do $$
declare
  v_project_id uuid;
begin
  select id into v_project_id
  from public.projects
  where name = 'Le Verre Inachevé — Flagship Café'
  limit 1;

  if v_project_id is null then
    insert into public.projects (name, business_type, description, is_active)
    values (
      'Le Verre Inachevé — Flagship Café',
      'coffee_shop',
      'Specialty coffee bar and cold pour-over ordering channel powered by Telegram.',
      true
    )
    returning id into v_project_id;
  end if;

  -- Seed 8 signature café products
  insert into public.products (project_id, name, description, price, stock_qty, is_available)
  values
    (v_project_id, 'Iced Pour-Over Reserve', 'Single-origin Ethiopian filter coffee flashed over clear ice.', 6.50, 18, true),
    (v_project_id, 'Flat White — Double Origin', 'Velvety micro-foam poured over a balanced double ristretto.', 4.75, 24, true),
    (v_project_id, 'Crème Brûlée Cortado', 'Equal parts espresso and toasted caramel-infused steamed milk.', 5.25, 4, true),
    (v_project_id, 'Cold Brew Tonic', 'Slow-steeped concentrate topped with dry botanical tonic and orange peel.', 5.50, 15, true),
    (v_project_id, 'Ceremonial Matcha Latte', 'First-harvest Uji matcha whisked gently with chilled milk.', 5.75, 3, true),
    (v_project_id, 'Cardamom Oat Latte', 'House-crushed green cardamom syrup with espresso and oat milk.', 5.40, 14, true),
    (v_project_id, 'Espresso Romano', 'Bright double espresso finished with expressed lemon zest.', 3.95, 20, true),
    (v_project_id, 'French Almond Croissant', 'Twice-baked laminated pastry filled with toasted almond frangipane.', 4.50, 12, true)
  on conflict (name) do nothing;

  -- Log opening stock movements once for seeded products that have no history yet
  insert into public.stock_movements (product_id, movement_type, quantity_delta, reason)
  select p.id, 'stock_in', p.stock_qty, 'Opening café inventory'
  from public.products p
  where p.project_id = v_project_id
    and p.stock_qty > 0
    and not exists (
      select 1 from public.stock_movements sm where sm.product_id = p.id
    );
end;
$$;
