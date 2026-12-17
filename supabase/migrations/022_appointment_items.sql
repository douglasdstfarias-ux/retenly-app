-- Retenly — comanda com vários itens sem duplicar receita (022)
-- appointments.revenue_cents continua sendo o total único da comanda.
-- appointment_items detalha o que compõe esse total; itens nunca são
-- somados de novo na receita. NÃO executada por esta entrega.

create table if not exists public.appointment_items (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  category text not null default 'servico'
    check (category in ('corte','barba','combo','servico','produto','outros')),
  name text not null check (length(trim(name)) between 1 and 120),
  quantity integer not null default 1 check (quantity between 1 and 999),
  unit_value_cents integer not null default 0 check (unit_value_cents >= 0),
  total_value_cents integer generated always as (quantity * unit_value_cents) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists appointment_items_appointment_idx
  on public.appointment_items (appointment_id);
create index if not exists appointment_items_merchant_idx
  on public.appointment_items (merchant_id, created_at desc);

alter table public.appointment_items enable row level security;

revoke all on table public.appointment_items from public, anon;
grant select, insert, update, delete on table public.appointment_items to authenticated;
grant all on table public.appointment_items to service_role;

drop policy if exists appointment_items_select on public.appointment_items;
create policy appointment_items_select on public.appointment_items
  for select to authenticated using (public.can_access_merchant(merchant_id));
drop policy if exists appointment_items_insert on public.appointment_items;
create policy appointment_items_insert on public.appointment_items
  for insert to authenticated with check (public.can_access_merchant(merchant_id));
drop policy if exists appointment_items_update on public.appointment_items;
create policy appointment_items_update on public.appointment_items
  for update to authenticated
  using (public.can_access_merchant(merchant_id))
  with check (public.can_access_merchant(merchant_id));
drop policy if exists appointment_items_delete on public.appointment_items;
create policy appointment_items_delete on public.appointment_items
  for delete to authenticated using (public.can_access_merchant(merchant_id));
