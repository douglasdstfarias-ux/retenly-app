-- Retenly — histórico de serviços por profissional/cliente (006)
-- Rode uma vez no SQL Editor do Supabase. É idempotente: pode rodar de novo.
-- O app funciona sem esta migração (fallback gracioso); ela só adiciona o
-- histórico completo e a coluna de profissional para o painel
-- "Retornos por serviço" ficar mais preciso.

-- Último profissional que atendeu o cliente (snapshot rápido em contacts)
alter table public.contacts add column if not exists professional_name text;

-- Profissional no agendamento/atendimento, quando houver
alter table public.appointments add column if not exists professional_name text;

-- Histórico de serviços realizados: alimenta o ciclo de retorno
-- (ex.: progressiva com a Ana há 60 dias -> chamada para retoque de raiz)
create table if not exists public.service_history (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  professional_name text,
  service_name text not null,
  performed_at date not null default current_date,
  value_cents integer not null default 0 check (value_cents >= 0),
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists service_history_merchant_contact_idx
  on public.service_history (merchant_id, contact_id, performed_at desc);

create index if not exists service_history_merchant_performed_idx
  on public.service_history (merchant_id, performed_at desc);

-- RLS: cada comerciante só acessa o histórico do próprio negócio;
-- o admin do Retenly (profiles.role = 'admin') acompanha todos, como no
-- restante do painel. O backend com service role ignora RLS.
alter table public.service_history enable row level security;

drop policy if exists service_history_select on public.service_history;
create policy service_history_select on public.service_history
  for select to authenticated
  using (
    exists (
      select 1 from public.merchants m
      where m.id = service_history.merchant_id and m.owner_id = auth.uid()
    )
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );

drop policy if exists service_history_insert on public.service_history;
create policy service_history_insert on public.service_history
  for insert to authenticated
  with check (
    exists (
      select 1 from public.merchants m
      where m.id = service_history.merchant_id and m.owner_id = auth.uid()
    )
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );

drop policy if exists service_history_update on public.service_history;
create policy service_history_update on public.service_history
  for update to authenticated
  using (
    exists (
      select 1 from public.merchants m
      where m.id = service_history.merchant_id and m.owner_id = auth.uid()
    )
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  )
  with check (
    exists (
      select 1 from public.merchants m
      where m.id = service_history.merchant_id and m.owner_id = auth.uid()
    )
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );

drop policy if exists service_history_delete on public.service_history;
create policy service_history_delete on public.service_history
  for delete to authenticated
  using (
    exists (
      select 1 from public.merchants m
      where m.id = service_history.merchant_id and m.owner_id = auth.uid()
    )
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );
