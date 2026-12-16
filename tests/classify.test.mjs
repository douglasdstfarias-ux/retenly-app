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

assert.equal(normalizePhoneBR("(81) 99999-1234"), "5581999991234");
assert.equal(normalizePhoneBR("5581999991234"), "5581999991234");
assert.ok(phoneVariants("5581999991234").includes("81999991234"));
assert.ok(phoneVariants("5581999991234").includes("558199991234"));

console.log("classify: todos os testes passaram");
