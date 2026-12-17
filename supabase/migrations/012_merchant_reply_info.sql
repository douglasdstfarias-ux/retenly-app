-- Horário e serviços/preços do comerciante: a resposta sugerida responde
-- "abre amanhã?" / "quanto é o corte?" com o dado cadastrado, sem inventar.
alter table public.merchants add column if not exists business_hours text;
alter table public.merchants add column if not exists services_prices text;
