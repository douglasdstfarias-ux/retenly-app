# Métricas de confiabilidade — prova de 7 dias

Rodar no SQL Editor do Supabase (trocar a janela de dias). Meta: liberar
automação comercial só com 7 dias consecutivos sem perda inexplicada.

## 1) Kapso entregou x Retenly gravou
```sql
select date_trunc('day', created_at) dia,
  count(*) filter (where event_type like 'kapso:message:%') eventos_mensagem,
  count(*) filter (where event_type like 'kapso:status:%') eventos_status
from public.whatsapp_events
where created_at > now() - interval '7 days' group by 1 order by 1;
select date_trunc('day', created_at) dia, count(*) respostas_gravadas,
  count(*) filter (where intent='pendente_transcricao') audio_pendente
from public.replies where created_at > now() - interval '7 days'
group by 1 order by 1;
-- Evento sem resposta gravada = perda a investigar (exceto status):
select e.whatsapp_message_id, e.event_type, e.created_at
from public.whatsapp_events e
left join public.replies r on r.whatsapp_message_id = e.whatsapp_message_id
where e.event_type like 'kapso:message:%' and r.id is null
  and e.created_at > now() - interval '7 days' order by e.created_at;
```
Mensagem que nem vira whatsapp_events não foi entregue pela Kapso ao
webhook (ex.: 21:09 de 16/12/2026): conferir histórico de entrega na
Kapso; sem evidência, não presumir recebimento.

## 2) Notificações: aceitas, falhas, recuperação
```sql
select channel, status, count(*) from public.push_delivery_logs
where created_at > now() - interval '7 days' group by 1,2 order by 1,2;
-- Fila de recuperação aberta:
select * from public.push_delivery_logs
where status='queued_fallback' and resolved_at is null order by created_at;
```
Aceito pelo FCM (sent) ≠ exibido no aparelho: exibição só se confirma
no teste real com PWA fechada/Samsung bloqueado, registrado à mão.

## 3) Transcrição de áudio
```sql
select transcription_status, count(*) from public.replies
where message_type='audio' group by 1;
```

## Checklist diário (7 dias)
- [ ] Eventos Kapso = respostas gravadas + status (diferença explicada)
- [ ] Push sent sem falha inexplicada; fila queued_fallback vazia ou resolvida
- [ ] Áudio pendente zerado ou com falha registrada
- [ ] Teste real tela bloqueada exibiu som + barra
