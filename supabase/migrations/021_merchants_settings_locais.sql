-- Retenly — dados locais para o banco (021)
-- Logo, catálogo, horário, sinal, chamadas programadas, nomes de pet e
-- registro de indicações viviam só no localStorage do aparelho. Agora
-- moram em merchants.settings (jsonb), seguindo o comerciante em
-- qualquer aparelho. O app mantém cópia local como cache/fallback:
-- sem esta migração, nada quebra e vale o aparelho; com ela, o banco
-- é a fonte e o local é espelho. Colunas próprias de 013/014
-- (catalog/opening_hours/pix_*) continuam gravadas em paralelo.
-- NÃO executada por esta entrega — produção é passo separado.

alter table public.merchants
  add column if not exists settings jsonb not null default '{}'::jsonb;

-- settings é objeto, nunca lista/escalar solto.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'merchants_settings_object_check'
      and conrelid = 'public.merchants'::regclass
  ) then
    alter table public.merchants
      add constraint merchants_settings_object_check
      check (jsonb_typeof(settings) = 'object');
  end if;
end $$;

-- Chaves conhecidas (documentação; o app ignora chave desconhecida):
--   logo_data_url     text   logo do negócio (data URL redimensionada)
--   catalog           array  catálogo foto/preço/descrição (espelho 013)
--   opening_hours     array  horário estruturado seg–dom (espelho 013)
--   business_hours    text   horário legado derivado
--   services_prices   text   preços legados derivados
--   pix_deposit_type  text   fixed|percent (espelho 014)
--   pix_deposit_percent numeric (espelho 014)
--   scheduled_calls   array  chamadas programadas do negócio
--   pet_names         object telefone -> nome do pet
--   referrals         object registro de indicações do negócio
--   settings_updated_at text carimbo da última sincronização do app
