-- Retenly — indicações "Indique e ganhe" (007)
-- Rode uma vez no SQL Editor do Supabase. É idempotente: pode rodar de novo.
-- O app funciona sem esta migração (registro local + marcadores tentados em
-- subscription_payments/merchant_invites); ela cria a tabela própria para a
-- atribuição e o crédito não dependerem do aparelho de quem se cadastrou.
-- Regra: indicado testa 30 dias; só a PRIMEIRA mensalidade paga gera
-- 1 mês grátis para quem indicou. Autoindicação não gera crédito e cada
-- indicado gera no máximo um crédito (referred_merchant_id é único).

create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_code text not null check (referrer_code ~ '^IND-[A-Z0-9]{6}$'),
  referrer_merchant_id uuid references public.merchants(id) on delete set null,
  referred_merchant_id uuid not null unique
    references public.merchants(id) on delete cascade,
  status text not null default 'pilot'
    check (status in ('pilot', 'paying', 'self_blocked')),
  credit_status text not null default 'none'
    check (credit_status in ('none', 'available', 'applied')),
  first_payment_at timestamptz,
  credit_applied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (referrer_merchant_id is null
         or referrer_merchant_id <> referred_merchant_id),
  check (credit_status = 'none' or status = 'paying')
);

create index if not exists referrals_referrer_idx
  on public.referrals (referrer_merchant_id, created_at desc);

create index if not exists referrals_code_idx
  on public.referrals (referrer_code, created_at desc);

-- RLS: quem indicou e quem foi indicado enxergam a própria indicação;
-- o admin do Retenly (profiles.role = 'admin') acompanha todas.
-- O cadastro do indicado cria a atribuição; crédito (gerar/aplicar) é
-- ato do admin ao confirmar a primeira mensalidade e a renovação.
alter table public.referrals enable row level security;

drop policy if exists referrals_select on public.referrals;
create policy referrals_select on public.referrals
  for select to authenticated
  using (
    exists (
      select 1 from public.merchants m
      where m.id in (referrals.referrer_merchant_id,
                     referrals.referred_merchant_id)
        and m.owner_id = auth.uid()
    )
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );

drop policy if exists referrals_insert on public.referrals;
create policy referrals_insert on public.referrals
  for insert to authenticated
  with check (
    credit_status = 'none'
    and (
      exists (
        select 1 from public.merchants m
        where m.id = referrals.referred_merchant_id
          and m.owner_id = auth.uid()
      )
      or exists (
        select 1 from public.profiles p
        where p.id = auth.uid() and p.role = 'admin'
      )
    )
  );

drop policy if exists referrals_update on public.referrals;
create policy referrals_update on public.referrals
  for update to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );
