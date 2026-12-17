-- Sinal Pix nos dois formatos (Bio 16/12/2026): valor fixo em R$
-- (pix_amount_cents, já existente) ou porcentagem do valor do
-- serviço/agendamento (pix_deposit_percent). Os dois ficam salvos;
-- pix_deposit_type diz qual vale. Antes desta migração, o painel guarda
-- formato/porcentagem na cópia local por negócio e já calcula.
alter table public.merchants
  add column if not exists pix_deposit_type text not null default 'fixed';
alter table public.merchants
  add column if not exists pix_deposit_percent numeric(5,2);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'merchants_pix_deposit_type_check'
  ) then
    alter table public.merchants
      add constraint merchants_pix_deposit_type_check
      check (pix_deposit_type in ('fixed', 'percent'));
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'merchants_pix_deposit_percent_check'
  ) then
    alter table public.merchants
      add constraint merchants_pix_deposit_percent_check
      check (pix_deposit_percent is null or (pix_deposit_percent > 0 and pix_deposit_percent <= 100));
  end if;
end $$;
