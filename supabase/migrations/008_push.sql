-- Retenly — notificações push (008)
-- Rode uma vez no SQL Editor do Supabase. É idempotente.
-- Guarda a inscrição push de cada aparelho do comerciante para o servidor
-- avisar cliente quente mesmo com o app fechado. Sem esta tabela, o app
-- só avisa com a tela aberta (banner/toque/vibração).

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  user_id uuid not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists push_subscriptions_merchant_idx
  on public.push_subscriptions (merchant_id, updated_at desc);

create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

-- O comerciante gerencia só as inscrições do próprio aparelho/negócio.
-- O envio push roda nas Edge Functions com service role (fora do RLS).
drop policy if exists push_subscriptions_select on public.push_subscriptions;
create policy push_subscriptions_select on public.push_subscriptions
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.merchants m
      where m.id = push_subscriptions.merchant_id
        and m.owner_id = auth.uid()
    )
  );

drop policy if exists push_subscriptions_insert on public.push_subscriptions;
create policy push_subscriptions_insert on public.push_subscriptions
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.merchants m
      where m.id = push_subscriptions.merchant_id
        and m.owner_id = auth.uid()
    )
  );

drop policy if exists push_subscriptions_update on public.push_subscriptions;
create policy push_subscriptions_update on public.push_subscriptions
  for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.merchants m
      where m.id = push_subscriptions.merchant_id
        and m.owner_id = auth.uid()
    )
  );

drop policy if exists push_subscriptions_delete on public.push_subscriptions;
create policy push_subscriptions_delete on public.push_subscriptions
  for delete to authenticated
  using (user_id = auth.uid());
