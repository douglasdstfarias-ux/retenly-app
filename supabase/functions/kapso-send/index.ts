// Retenly — envio pela Kapso (prova de conceito, sandbox gratuito)
//
// POST com header  x-retenly-secret: <WHATSAPP_SEND_SECRET>
// Body texto livre (janela de 24h aberta):
//   { "merchant_id": "...", "contact_id": "...", "text": "Oi! ..." }
// Body template aprovado:
//   { "merchant_id": "...", "contact_id": "...",
//     "template_name": "hello_world", "language": "en_US",
//     "parameters": ["Maria"] }
//
// A Kapso espelha a API da Meta: POST
// https://api.kapso.ai/meta/whatsapp/v24.0/{phone_number_id}/messages
// com header X-API-Key. Mesmo corpo da Cloud API.
//
// Secrets: KAPSO_API_KEY, KAPSO_PHONE_NUMBER_ID (número sandbox na POC),
// WHATSAPP_SEND_SECRET. Nunca expor a chave no frontend.
// Deploy: supabase functions deploy kapso-send --no-verify-jwt

import { createClient } from "npm:@supabase/supabase-js@2";
import { normalizePhoneBR } from "../_shared/classify.ts";
import {
  checkAutomationContact,
  consumeAutomationMessage,
  refundAutomationMessage,
} from "../_shared/automation-guard.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const KAPSO_BASE = Deno.env.get("KAPSO_API_BASE_URL") || "https://api.kapso.ai";
const GRAPH_VERSION = Deno.env.get("WHATSAPP_API_VERSION") || "v24.0";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const secret = Deno.env.get("WHATSAPP_SEND_SECRET");
  if (!secret || req.headers.get("x-retenly-secret") !== secret) {
    return json({ error: "unauthorized" }, 401);
  }

  const body = await req.json().catch(() => null);
  if (!body?.merchant_id || !body?.contact_id || (!body?.text && !body?.template_name)) {
    return json(
      { error: "merchant_id, contact_id e text ou template_name são obrigatórios" },
      400,
    );
  }

  // Só autorizado, SAIR da pessoa (duplicados fora) — no servidor.
  const checked = await checkAutomationContact(
    supabase,
    body.merchant_id,
    body.contact_id,
  );
  if (!checked.ok) return json({ error: checked.error }, checked.status);
  const contact = checked.contact;

  const phoneNumberId = body.phone_number_id || Deno.env.get("KAPSO_PHONE_NUMBER_ID");
  const apiKey = Deno.env.get("KAPSO_API_KEY");
  if (!phoneNumberId || !apiKey) {
    return json({ error: "KAPSO_PHONE_NUMBER_ID/KAPSO_API_KEY não configurados" }, 500);
  }

  // Franquia: debita 1 mensagem antes de enviar; sem saldo não envia.
  const consumed = await consumeAutomationMessage(supabase, body.merchant_id);
  if (!consumed.ok) return json({ error: consumed.error }, consumed.status);

  const parameters: string[] = Array.isArray(body.parameters) ? body.parameters : [];
  const payload = body.text
    ? {
      messaging_product: "whatsapp",
      to: normalizePhoneBR(contact.phone),
      type: "text",
      text: { body: String(body.text) },
    }
    : {
      messaging_product: "whatsapp",
      to: normalizePhoneBR(contact.phone),
      type: "template",
      template: {
        name: body.template_name,
        language: { code: body.language || "pt_BR" },
        ...(parameters.length
          ? {
            components: [{
              type: "body",
              parameters: parameters.map((text) => ({ type: "text", text: String(text) })),
            }],
          }
          : {}),
      },
    };

  const res = await fetch(
    `${KAPSO_BASE}/meta/whatsapp/${GRAPH_VERSION}/${phoneNumberId}/messages`,
    {
      method: "POST",
      headers: { "X-API-Key": apiKey, "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  const result = await res.json().catch(() => ({}));
  if (!res.ok) {
    await refundAutomationMessage(supabase, body.merchant_id);
    return json({ error: "Kapso recusou o envio", detail: result }, 502);
  }

  const whatsappMessageId = result.messages?.[0]?.id || null;
  const today = new Date().toISOString().slice(0, 10);
  const { data: send, error } = await supabase
    .from("sends")
    .insert({
      merchant_id: body.merchant_id,
      campaign_id: body.campaign_id || null,
      contact_id: contact.id,
      message: body.text
        ? String(body.text)
        : `[template ${body.template_name}] ${parameters.join(" · ")}`,
      scheduled_for: today,
      status: "enviado",
      sent_at: new Date().toISOString(),
      whatsapp_message_id: whatsappMessageId,
      whatsapp_status: "sent",
    })
    .select("id")
    .single();

  if (error) {
    return json({ sent: true, whatsapp_message_id: whatsappMessageId, warning: error.message });
  }
  return json({ sent: true, send_id: send.id, whatsapp_message_id: whatsappMessageId, automation_remaining: consumed.remaining });
});
