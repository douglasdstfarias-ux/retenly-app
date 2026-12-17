-- Retenly — planos e franquia de automação (023)
-- Manual assistido R$ 49,90/mês (custo de mensagem zero).
-- Automação R$ 99,90/mês com 150 mensagens inclusas por ciclo.
-- Pacotes extras: 100 por R$ 49,90; 200 por R$ 89,90.
-- Automação NUNCA ilimitada: saldo é finito e conferível.
-- NÃO executada por esta entrega — produção é passo separado.

alter table public.subscriptions
  add column if not exists plan_code text not null default 'manual',
  add column if not exists automation_included_messages integer not null default 0,
  add column if not exists automation_extra_balance integer not null default 0,
  add column if not exists automation_used_cycle integer not null default 0,
  add column if not exists automation_cycle_start date;

do $$
begin
  if not exists (select 1 from pg_constraint where conname='subscriptions_plan_code_check' and conrelid='public.subscriptions'::regclass) then
    alter table public.subscriptions add constraint subscriptions_plan_code_check
      check (plan_code in ('manual','automacao'));
  end if;
  if not exists (select 1 from pg_constraint where conname='subscriptions_automation_balance_check' and conrelid='public.subscriptions'::regclass) then
    alter table public.subscriptions add constraint subscriptions_automation_balance_check
      check (automation_included_messages between 0 and 150
         and automation_extra_balance >= 0
         and automation_used_cycle >= 0);
  end if;
end $$;

-- Quem já paga valor de automação entra no plano certo com 150 inclusas;
-- manual continua manual, sem franquia de automação.
update public.subscriptions
set plan_code='automacao', automation_included_messages=150
where plan_code='manual' and coalesce(amount_cents,0) >= 9990;

-- Livro de saldo: cada crédito/débito de mensagem fica registrado.
create table if not exists public.message_balance_ledger (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  kind text not null check (kind in ('inclusas_ciclo','pacote_100','pacote_200','uso','ajuste')),
  messages integer not null check (messages <> 0),
  amount_cents integer not null default 0 check (amount_cents >= 0),
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists message_balance_ledger_merchant_idx
  on public.message_balance_ledger (merchant_id, created_at desc);
alter table public.message_balance_ledger enable row level security;
revoke all on table public.message_balance_ledger from public, anon;
grant select on table public.message_balance_ledger to authenticated;
grant all on table public.message_balance_ledger to service_role;
drop policy if exists message_balance_ledger_select on public.message_balance_ledger;
create policy message_balance_ledger_select on public.message_balance_ledger
  for select to authenticated using (public.can_access_merchant(merchant_id));
