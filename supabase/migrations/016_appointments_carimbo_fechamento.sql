-- Retenly — carimbo de fechamento da comanda (016)
-- Causa do bug "valor sobe na receita mas cliente continua Perdido":
-- nenhuma migração criava completed_at/sale_confirmed_at (nem
-- attribution_source/reply_id, que vão no mesmo patch). Se qualquer
-- coluna faltava, o update inteiro do fechamento era recusado e o app
-- caía no fallback status+valor, sem carimbo — receita contava, mas o
-- selo do cliente não saía de "perdido". Idempotente.

alter table public.appointments
  add column if not exists completed_at timestamptz,
  add column if not exists sale_confirmed_at timestamptz,
  add column if not exists attribution_source text,
  add column if not exists reply_id uuid;

-- Backfill só do fechamento comprovável: comanda fechada cujo
-- updated_at é bem posterior ao created_at foi fechada depois de
-- criada. Registro nascido fechado (updated ~= created) pode ser
-- serviço retroativo — não ganha carimbo e não ressuscita ninguém.
update public.appointments
set completed_at = updated_at
where completed_at is null
  and status in ('atendido', 'realizado', 'confirmado')
  and updated_at is not null
  and created_at is not null
  and updated_at > created_at + interval '1 minute';

update public.appointments
set sale_confirmed_at = completed_at
where sale_confirmed_at is null
  and completed_at is not null
  and coalesce(revenue_cents, 0) > 0;
