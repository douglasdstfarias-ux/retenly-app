-- Catálogo do comerciante (serviços/produtos com foto, preço e descrição)
-- e horário de funcionamento estruturado por dia da semana (folga inclusa).
-- A resposta sugerida/IA usa daqui: "abre amanhã?" responde o dia certo e
-- "quanto é o corte?" responde preço + descrição do catálogo.
-- business_hours/services_prices (012) seguem como texto legado sincronizado.
alter table public.merchants add column if not exists catalog jsonb not null default '[]'::jsonb;
alter table public.merchants add column if not exists opening_hours jsonb not null default '[]'::jsonb;
