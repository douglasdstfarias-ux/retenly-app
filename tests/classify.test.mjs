import assert from "node:assert/strict";
import { classifyReply, normalizePhoneBR, phoneVariants } from "../supabase/functions/_shared/classify.ts";

assert.equal(classifyReply("sim"), "quer_agendar");
assert.equal(classifyReply("Quero marcar pra sábado"), "quer_agendar");
assert.equal(classifyReply("SAIR"), "sair");
assert.equal(classifyReply("para de mandar mensagem"), "sair");
assert.equal(classifyReply("quanto custa?"), "preco");
assert.equal(classifyReply("onde fica?"), "duvida");
assert.equal(classifyReply("agora não posso"), "nao_agora");
assert.equal(classifyReply("obrigado, mas me mudei de cidade"), "agradecimento");
assert.equal(classifyReply("não posso hoje, mas quero sábado"), "quer_agendar");
assert.equal(classifyReply(""), "outra");

// Respostas só com emoji (cliente que responde sem digitar)
assert.equal(classifyReply("👍"), "quer_agendar");
assert.equal(classifyReply("❤️"), "quer_agendar");
assert.equal(classifyReply("👍🏽"), "quer_agendar"); // tom de pele
assert.equal(classifyReply("😍😍🔥"), "quer_agendar");
assert.equal(classifyReply("🙏👍"), "quer_agendar"); // positivo domina o obrigado
assert.equal(classifyReply("👎"), "nao_agora"); // negativo nunca vira SAIR
assert.equal(classifyReply("😡"), "nao_agora");
assert.equal(classifyReply("😂"), "outra"); // ambíguo: registrado, sem inventar intenção
assert.equal(classifyReply("🤔"), "outra");
assert.equal(classifyReply("🙏"), "agradecimento");
assert.equal(classifyReply("👍👎"), "outra"); // empate não vira cliente quente

// Emoji junto com texto: o texto manda, o emoji reforça
assert.equal(classifyReply("quero 😍"), "quer_agendar");
assert.equal(classifyReply("sim 👍"), "quer_agendar");
assert.equal(classifyReply("agora não 👍"), "nao_agora");
assert.equal(classifyReply("talvez 👍"), "outra");
assert.equal(classifyReply("obrigado 👍"), "agradecimento");
assert.equal(classifyReply("quanto? 💰"), "preco");
assert.equal(classifyReply("SAIR 😡"), "sair"); // SAIR sempre vence
assert.equal(classifyReply("💰"), "outra");

assert.equal(normalizePhoneBR("(81) 99999-1234"), "5581999991234");
assert.equal(normalizePhoneBR("5581999991234"), "5581999991234");
assert.ok(phoneVariants("5581999991234").includes("81999991234"));
assert.ok(phoneVariants("5581999991234").includes("558199991234"));


// "Tem vaga?" é cliente quente, nunca dúvida/outra
assert.equal(classifyReply("Tem vaga?"), "quer_agendar");
assert.equal(classifyReply("tem vaga pra hoje?"), "quer_agendar");
assert.equal(classifyReply("vaga pra amanhã?"), "quer_agendar");
assert.equal(classifyReply("tem horário sábado?"), "quer_agendar");
assert.equal(classifyReply("você tem horário essa semana?"), "quer_agendar");
assert.equal(classifyReply("sobrou algum encaixe hoje?"), "quer_agendar");
assert.equal(classifyReply("não tem vaga"), "outra");
console.log("classify: todos os testes passaram");
