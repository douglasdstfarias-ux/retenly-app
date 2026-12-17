// Retenly — envio de template pela WhatsApp Cloud API (prova de conceito)
//
// POST com header  x-retenly-secret: <WHATSAPP_SEND_SECRET>
// Body: {
//   "merchant_id": "...", "contact_id": "...", "campaign_id": "..." (opcional),
//   "template_name": "hello_world", "language": "en_US",
//   "parameters": ["Maria", "Barbearia Douglas"]   // variáveis {{1}}, {{2}} do template
// }
//
// Secrets: WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_SEND_SECRET.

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

const GRAPH_VERSION = Deno.env.get("WHATSAPP_API_VERSION") || "v22.0";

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
  if (!body?.merchant_id || !body?.contact_id || !body?.template_name) {
    return json({ error: "merchant_id, contact_id e template_name são obrigatórios" }, 400);
  }

  // Só autorizado, SAIR da pessoa (duplicados fora) — no servidor.
  const checked = await checkAutomationContact(
    supabase,
    body.merchant_id,
    body.contact_id,
  );
  if (!checked.ok) return json({ error: checked.error }, checked.status);
  const contact = checked.contact;

  const phoneNumberId = body.phone_number_id || Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
  const accessToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
  if (!phoneNumberId || !accessToken) {
    return json({ error: "WHATSAPP_PHONE_NUMBER_ID/WHATSAPP_ACCESS_TOKEN não configurados" }, 500);
  }

  // Franquia: debita 1 mensagem antes de enviar; sem saldo não envia.
  const consumed = await consumeAutomationMessage(supabase, body.merchant_id);
  if (!consumed.ok) return json({ error: consumed.error }, consumed.status);

  const parameters: string[] = Array.isArray(body.parameters) ? body.parameters : [];
  const payload = {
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
    `https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );
  const result = await res.json().catch(() => ({}));
  if (!res.ok) {
    await refundAutomationMessage(supabase, body.merchant_id);
    return json({ error: "Meta recusou o envio", detail: result }, 502);
  }

  const whatsappMessageId = result.messages?.[0]?.id || null;
  const today = new Date().toISOString().slice(0, 10);

  const { data: send, error } = await supabase
    .from("sends")
    .insert({
      merchant_id: body.merchant_id,
      campaign_id: body.campaign_id || null,
      contact_id: contact.id,
      message: `[template ${body.template_name}] ${parameters.join(" · ")}`,
      scheduled_for: today,
      status: "enviado",
      sent_at: new Date().toISOString(),
      whatsapp_message_id: whatsappMessageId,
      whatsapp_status: "sent",
    })
    .select("id")
    .single();

  if (error) {
    // A mensagem saiu, mas o registro falhou: devolve o ID para reconciliar.
    return json({ sent: true, whatsapp_message_id: whatsappMessageId, warning: error.message });
  }
  return json({ sent: true, send_id: send.id, whatsapp_message_id: whatsappMessageId, automation_remaining: consumed.remaining });
});
