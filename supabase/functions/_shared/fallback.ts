// Retenly — aviso alternativo quando o push não sai (e-mail / WhatsApp).
//
// NADA é enviado sem secret configurado:
//   E-mail (Zoho SMTP):  ZOHO_SMTP_USER + ZOHO_SMTP_PASS
//                        (host/porta opcionais: ZOHO_SMTP_HOST/ZOHO_SMTP_PORT,
//                         destino: owner_email do negócio ou FALLBACK_EMAIL_TO)
//   WhatsApp (Kapso):    FALLBACK_WHATSAPP_ENABLED=true + KAPSO_API_KEY +
//                        KAPSO_PHONE_NUMBER_ID
//                        (destino: FALLBACK_WHATSAPP_TO ou whatsapp_number
//                         do negócio; janela de 24h/template são da Kapso)
// Sem secret, o aviso fica registrado como queued_fallback em
// push_delivery_logs (migração 009) para recuperação posterior.

export interface FallbackNotice {
  merchantId: string;
  replyId?: string | null;
  title: string;
  body: string;
}

function logEvent(event: string, data: Record<string, unknown>) {
  console.log(JSON.stringify({ event, ...data }));
}

// deno-lint-ignore no-explicit-any
export async function logPushDelivery(supabase: any, row: {
  merchant_id: string;
  reply_id?: string | null;
  channel: string;
  status: string;
  detail?: string;
  payload?: unknown;
  attempts?: number;
  next_attempt_at?: string | null;
  resolved_at?: string | null;
}): Promise<void> {
  logEvent("push_delivery", { ...row, payload: undefined });
  try {
    const { error } = await supabase.from("push_delivery_logs").insert(row);
    // 23505 = unique parcial (010) reply+merchant+canal: já avisado, ok.
    if (error?.code === "23505") return;
    if (error) logEvent("push_delivery_log_failed", { detail: error.message });
  } catch (err) {
    logEvent("push_delivery_log_failed", { detail: String(err).slice(0, 200) });
  }
}

// Registra o aviso alternativo na fila de recuperação (não envia nada).
// deno-lint-ignore no-explicit-any
export async function queueFallback(supabase: any, notice: FallbackNotice, reason: string): Promise<void> {
  await logPushDelivery(supabase, {
    merchant_id: notice.merchantId,
    reply_id: notice.replyId || null,
    channel: "fallback",
    status: "queued_fallback",
    detail: reason,
    payload: { title: notice.title, body: notice.body },
    next_attempt_at: new Date().toISOString(),
  });
}

function b64(text: string): string {
  return btoa(unescape(encodeURIComponent(text)));
}

// SMTP mínimo (Zoho, TLS implícito 465) sem dependência externa.
async function sendZohoEmail(to: string, subject: string, text: string): Promise<void> {
  const user = Deno.env.get("ZOHO_SMTP_USER")!;
  const pass = Deno.env.get("ZOHO_SMTP_PASS")!;
  const host = Deno.env.get("ZOHO_SMTP_HOST") || "smtp.zoho.com";
  const port = Number(Deno.env.get("ZOHO_SMTP_PORT") || "465");
  const conn = await Deno.connectTls({ hostname: host, port });
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const buf = new Uint8Array(4096);
  async function readReply(): Promise<string> {
    let out = "";
    while (true) {
      const n = await conn.read(buf);
      if (!n) break;
      out += dec.decode(buf.subarray(0, n));
      // Última linha "NNN " (espaço) encerra a resposta multilinha.
      if (/^\d{3} /m.test(out.split("\r\n").slice(-2).join("\r\n"))) break;
      if (out.includes("\r\n") && !/^\d{3}-/m.test(out.slice(-6))) break;
    }
    return out;
  }
  async function cmd(line: string, expect: string): Promise<void> {
    await conn.write(enc.encode(line + "\r\n"));
    const reply = await readReply();
    if (!reply.startsWith(expect)) throw new Error(`SMTP ${line.slice(0, 12)}: ${reply.slice(0, 120)}`);
  }
  try {
    const greeting = await readReply();
    if (!greeting.startsWith("220")) throw new Error(`SMTP greeting: ${greeting.slice(0, 120)}`);
    await cmd("EHLO retenly.com.br", "250");
    await cmd("AUTH LOGIN", "334");
    await cmd(b64(user), "334");
    await cmd(b64(pass), "235");
    await cmd(`MAIL FROM:<${user}>`, "250");
    await cmd(`RCPT TO:<${to}>`, "250");
    await cmd("DATA", "354");
    const message = [
      `From: Retenly <${user}>`,
      `To: <${to}>`,
      `Subject: =?UTF-8?B?${b64(subject)}?=`,
      "Content-Type: text/plain; charset=utf-8",
      "",
      text.replace(/^\./gm, ".."),
      ".",
    ].join("\r\n");
    await cmd(message, "250");
    await cmd("QUIT", "221").catch(() => {});
  } finally {
    try { conn.close(); } catch { /* já fechada */ }
  }
}

async function sendKapsoWhatsApp(to: string, text: string): Promise<void> {
  const apiKey = Deno.env.get("KAPSO_API_KEY")!;
  const phoneNumberId = Deno.env.get("KAPSO_PHONE_NUMBER_ID")!;
  const res = await fetch(
    `https://api.kapso.ai/meta/whatsapp/v24.0/${phoneNumberId}/messages`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": apiKey },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: to.replace(/\D/g, ""),
        type: "text",
        text: { body: text },
      }),
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!res.ok) throw new Error(`Kapso ${res.status}: ${(await res.text()).slice(0, 160)}`);
}

// Tenta o aviso alternativo agora. Retorna o canal que enviou, ou
// "skipped_no_secret"/"failed". Nunca lança.
// deno-lint-ignore no-explicit-any
// Já avisou este reply neste canal? Controle anti-duplicidade da
// redundância: e-mail primeiro, WhatsApp segundo, nunca os dois iguais.
// deno-lint-ignore no-explicit-any
export async function alreadyNotified(supabase: any, notice: FallbackNotice, channel: string): Promise<boolean> {
  if (!notice.replyId) return false;
  try {
    const { data } = await supabase.from("push_delivery_logs").select("id")
      .eq("reply_id", notice.replyId).eq("merchant_id", notice.merchantId)
      .eq("channel", channel).in("status", ["sent", "fallback_sent"]).limit(1);
    return Boolean(data?.length);
  } catch { return false; }
}

export async function attemptFallback(supabase: any, notice: FallbackNotice): Promise<string> {
  const { data: merchant } = await supabase
    .from("merchants")
    .select("business_name, owner_email, whatsapp_number")
    .eq("id", notice.merchantId)
    .maybeSingle();
  const text = `${notice.title}\n${notice.body}\nAbra o Retenly para responder: https://retenly.com.br`;

  const emailTo = Deno.env.get("FALLBACK_EMAIL_TO") || merchant?.owner_email || "";
  if (await alreadyNotified(supabase, notice, "email")) return "email";
  if (Deno.env.get("ZOHO_SMTP_USER") && Deno.env.get("ZOHO_SMTP_PASS") && emailTo) {
    try {
      await sendZohoEmail(emailTo, `[Retenly] ${notice.title}`, text);
      await logPushDelivery(supabase, {
        merchant_id: notice.merchantId, reply_id: notice.replyId || null,
        channel: "email", status: "fallback_sent", detail: emailTo,
        resolved_at: new Date().toISOString(),
      });
      return "email";
    } catch (err) {
      await logPushDelivery(supabase, {
        merchant_id: notice.merchantId, reply_id: notice.replyId || null,
        channel: "email", status: "fallback_failed", detail: String(err).slice(0, 200),
      });
    }
  }

  if (await alreadyNotified(supabase, notice, "whatsapp")) return "whatsapp";
  const waTo = Deno.env.get("FALLBACK_WHATSAPP_TO") || merchant?.whatsapp_number || "";
  if (
    Deno.env.get("FALLBACK_WHATSAPP_ENABLED") === "true" &&
    Deno.env.get("KAPSO_API_KEY") && Deno.env.get("KAPSO_PHONE_NUMBER_ID") && waTo
  ) {
    try {
      await sendKapsoWhatsApp(waTo, text);
      await logPushDelivery(supabase, {
        merchant_id: notice.merchantId, reply_id: notice.replyId || null,
        channel: "whatsapp", status: "fallback_sent", detail: "kapso",
        resolved_at: new Date().toISOString(),
      });
      return "whatsapp";
    } catch (err) {
      await logPushDelivery(supabase, {
        merchant_id: notice.merchantId, reply_id: notice.replyId || null,
        channel: "whatsapp", status: "fallback_failed", detail: String(err).slice(0, 200),
      });
      return "failed";
    }
  }

  await logPushDelivery(supabase, {
    merchant_id: notice.merchantId, reply_id: notice.replyId || null,
    channel: "fallback", status: "skipped_no_secret",
    detail: "sem ZOHO_SMTP_* nem FALLBACK_WHATSAPP_ENABLED; aviso fica na fila",
  });
  return "skipped_no_secret";
}
