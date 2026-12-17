import assert from "node:assert/strict";
import { parseKapsoWebhook } from "../supabase/functions/_shared/kapso.ts";
import { classifyReply } from "../supabase/functions/_shared/classify.ts";

// Formato próprio da Kapso: whatsapp.message.received (texto)
const received = parseKapsoWebhook("whatsapp.message.received", {
  phone_number_id: "123456",
  message: {
    id: "wamid.1",
    from: "5581979050902",
    type: "text",
    text: { body: "quero marcar sábado" },
    kapso: { direction: "inbound", status: "received" },
  },
  conversation: { id: "conv-1", contact_name: "Maria", phone_number: "5581979050902" },
});
assert.equal(received.length, 1);
assert.equal(received[0].kind, "message");
assert.equal(received[0].from, "5581979050902");
assert.equal(received[0].rawText, "quero marcar sábado");
assert.equal(classifyReply(received[0].classifyText), "quer_agendar");

// Áudio com transcrição da Kapso
const audio = parseKapsoWebhook("whatsapp.message.received", {
  phone_number_id: "123456",
  message: {
    id: "wamid.2",
    type: "audio",
    audio: { id: "media-1" },
    kapso: { transcript: "quanto custa o corte?", has_media: true },
  },
  conversation: { phone_number: "5581979050902" },
});
assert.equal(audio[0].transcription, "quanto custa o corte?");
assert.equal(classifyReply(audio[0].classifyText), "preco");

// Figurinha: registra, não inventa intenção
const sticker = parseKapsoWebhook("whatsapp.message.received", {
  phone_number_id: "123456",
  message: { id: "wamid.3", type: "sticker", sticker: { id: "s1" } },
  conversation: { phone_number: "5581979050902" },
});
assert.equal(sticker[0].rawText, "[figurinha]");
assert.equal(classifyReply(sticker[0].classifyText), "outra");

// Reação 👍 classifica como cliente quente; SAIR em texto vence
const reaction = parseKapsoWebhook("whatsapp.message.received", {
  phone_number_id: "123456",
  message: { id: "wamid.4", type: "reaction", reaction: { emoji: "👍" } },
  conversation: { phone_number: "5581979050902" },
});
assert.equal(classifyReply(reaction[0].classifyText), "quer_agendar");

// Status de falha com erro da Meta dentro de message.kapso.statuses
const failed = parseKapsoWebhook("whatsapp.message.failed", {
  phone_number_id: "123456",
  message: {
    id: "wamid.5",
    kapso: { statuses: [{ status: "failed", errors: [{ code: 131047, title: "Re-engagement message" }] }] },
  },
  conversation: { phone_number: "5581979050902" },
});
assert.equal(failed[0].kind, "status");
assert.equal(failed[0].status, "failed");
assert.equal(failed[0].errorCode, "131047");

// Envelope em lote (buffering)
const batch = parseKapsoWebhook("whatsapp.message.received", {
  type: "whatsapp.message.received",
  batch: true,
  data: [
    { phone_number_id: "1", message: { id: "a", type: "text", text: { body: "oi" } }, conversation: { phone_number: "5581" } },
    { phone_number_id: "1", message: { id: "b", type: "text", text: { body: "SAIR" } }, conversation: { phone_number: "5581" } },
  ],
});
assert.equal(batch.length, 2);
assert.equal(classifyReply(batch[1].classifyText), "sair");

// Formato cru da Meta (kind "meta") continua parseando igual ao webhook atual
const meta = parseKapsoWebhook("", {
  entry: [{
    changes: [{
      value: {
        metadata: { phone_number_id: "999" },
        contacts: [{ profile: { name: "João" } }],
        messages: [{ id: "wamid.6", from: "5581888887777", type: "text", text: { body: "sim" } }],
        statuses: [{ id: "wamid.7", status: "delivered" }],
      },
    }],
  }],
});
assert.equal(meta.length, 2);
assert.equal(meta[0].kind, "status");
assert.equal(meta[1].kind, "message");
assert.equal(meta[1].contactName, "João");

// Eventos que a POC ignora
assert.deepEqual(parseKapsoWebhook("whatsapp.conversation.created", { conversation: {} }), []);
assert.deepEqual(parseKapsoWebhook("whatsapp.message.received", {}), []);

// Envelope data{message,conversation} e variantes message.phone/body
const enveloped = parseKapsoWebhook("whatsapp.message.received", {
  data: {
    phone_number_id: "123456",
    message: { id: "wamid.8", from: "5581999990000", type: "text", text: { body: "tem vag" } },
    conversation: { contact_name: "Bio" },
  },
});
assert.equal(enveloped[0].from, "5581999990000");
assert.equal(enveloped[0].rawText, "tem vag");
const variant = parseKapsoWebhook("whatsapp.message.received", {
  message: { message_id: "wamid.9", phone: "5581888880000", type: "text", body: "tem vaga" },
  conversation: {},
});
assert.equal(variant[0].from, "5581888880000");
assert.equal(variant[0].rawText, "tem vaga");

console.log("kapso.test.mjs OK");

// Áudio sem transcrição: pendente, nunca outra; erro explícito = falha
const audioPending = parseKapsoWebhook("whatsapp.message.received", {
  phone_number_id: "123456",
  message: { id: "wamid.9", type: "audio", audio: { id: "m9" }, kapso: { has_media: true } },
  conversation: { phone_number: "5581979050902" },
});
assert.equal(audioPending[0].transcription, null);
assert.equal(audioPending[0].transcriptionStatus, "pendente");
assert.equal(audio[0].transcriptionStatus, "concluida");
const audioFailed = parseKapsoWebhook("whatsapp.message.received", {
  message: { id: "wamid.10", type: "audio", kapso: { transcript_error: "x" } },
  conversation: { phone_number: "5581979050902" },
});
assert.equal(audioFailed[0].transcriptionStatus, "falha");
