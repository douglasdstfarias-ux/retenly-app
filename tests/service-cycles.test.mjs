import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  findServiceCycle,
  serviceReturnStatus,
  buildServiceReturns,
  serviceReturnMessage,
  resolveSegmentProfile,
  listSegmentServices,
  serviceClientLabel,
  searchServiceClients,
  resolveServiceClient,
  parseServiceValueCents,
  extractConversationSuggestion,
  buildOpportunities,
  commercialReport,
  validateServiceRegistration,
  isServiceRegistrationAppointment,
  serviceRevenueMetrics,
  isClosedAppointment,
  revenueMetrics,
  activityMetrics,
  isWaitingReply,
  isBannerReply,
  waitingReplyMetrics,
  hasRecentClosedAppointment,
  hasRecentActiveAppointment,
  hasRecentReplyEngagement,
  attributionDecision,
  appointmentOrigin,
  clientProfile,
  normalizeAppointmentItems,
  appointmentItemsTotalCents,
  appointmentRevenueCents,
  RETENLY_PLANS,
  MESSAGE_PACKAGES,
  subscriptionPlan,
  messageBalance,
  canSendAutomation,
  closedAppointmentAt,
} = require("../assets/service-cycles.js");

const TODAY = "2026-12-16";

// Matching tolerante a acento, caixa e variação
assert.equal(findServiceCycle("Progressiva").cycleDays, 60);
assert.equal(findServiceCycle("COLORAÇÃO").key, "coloracao");
assert.equal(findServiceCycle("coloracao").cycleDays, 35);
assert.equal(findServiceCycle("Unhas").key, "manicure");
assert.equal(findServiceCycle("corte e barba").key, "corte-barba");
assert.equal(findServiceCycle("Troca de Óleo").cycleDays, 90);
assert.equal(findServiceCycle("serviço desconhecido xyz"), null);
assert.equal(findServiceCycle(""), null);

// Maria: progressiva há 61 dias -> vencida, chamada de retoque de raiz
const maria = {
  id: "c-maria",
  name: "Maria Silva",
  phone: "5581988888888",
  consent_status: "autorizado",
  last_service: "Progressiva",
  last_visit_date: "2026-10-16",
  professional_name: "Ana",
};
const mariaRet = serviceReturnStatus(maria, TODAY);
assert.equal(mariaRet.status, "vencido");
assert.equal(mariaRet.daysSince, 61);
assert.equal(mariaRet.overdueDays, 1);
assert.equal(mariaRet.cycle.returnLabel, "o retoque de raiz");

const msg = serviceReturnMessage(maria, mariaRet, { business_name: "Salão Bella" });
assert.match(msg, /Maria/);
assert.match(msg, /2 meses da sua progressiva com Ana/);
assert.match(msg, /retoque de raiz/);
assert.match(msg, /Responde QUERO/);
assert.match(msg, /Se preferir não receber, é só responder SAIR\./);
assert.doesNotMatch(msg, /Se não quiser receber/);

// Corte recente -> em dia; corte perto do ciclo -> vencendo
const corteEmDia = serviceReturnStatus(
  { last_service: "Corte", last_visit_date: "2026-12-10" },
  TODAY,
);
assert.equal(corteEmDia.status, "em_dia");
assert.equal(corteEmDia.dueInDays, 19);

const barbaVencendo = serviceReturnStatus(
  { last_service: "Barba", last_visit_date: "2026-12-06" },
  TODAY,
);
assert.equal(barbaVencendo.status, "vencendo");
assert.equal(barbaVencendo.dueInDays, 4);

// Sem serviço reconhecido ou sem data -> não entra no painel
assert.equal(serviceReturnStatus({ last_service: "Xyz", last_visit_date: "2026-01-01" }, TODAY), null);
assert.equal(serviceReturnStatus({ last_service: "Corte", last_visit_date: null }, TODAY), null);

// Lista: opt-out e pendente fora; vencido antes de vencendo antes de em dia
const lista = buildServiceReturns(
  [
    { id: "1", name: "Em Dia", consent_status: "autorizado", last_service: "Corte", last_visit_date: "2026-12-10" },
    maria,
    { id: "3", name: "Pediu SAIR", consent_status: "optout", last_service: "Progressiva", last_visit_date: "2026-09-01" },
    { id: "4", name: "Pendente", consent_status: "pendente", last_service: "Progressiva", last_visit_date: "2026-09-01" },
    { id: "5", name: "Vencendo", consent_status: "autorizado", last_service: "Barba", last_visit_date: "2026-12-06" },
  ],
  { today: TODAY },
);
assert.deepEqual(
  lista.map((x) => x.contact.name),
  ["Maria Silva", "Vencendo", "Em Dia"],
);

// Histórico/appointment mais recente enriquece serviço, profissional e data,
// inclusive profissional gravado em appointments.service_name ("— com Ana")
const enriquecida = buildServiceReturns(
  [
    {
      id: "c1",
      name: "Maria Silva",
      consent_status: "autorizado",
      last_service: "",
      last_visit_date: null,
    },
  ],
  {
    today: TODAY,
    appointments: [
      {
        contact_id: "c1",
        service_name: "Progressiva — com Ana",
        status: "realizado",
        created_at: "2026-10-16T12:00:00Z",
      },
    ],
  },
);
assert.equal(enriquecida.length, 1);
assert.equal(enriquecida[0].ret.status, "vencido");
assert.equal(enriquecida[0].ret.professional, "Ana");

// Regressão: registrar hoje um serviço feito há 61 dias não pode trocar a
// data do serviço pela data do registro (created_at do appointment)
const retroativo = buildServiceReturns(
  [
    {
      id: "c2",
      name: "Maria Silva",
      consent_status: "autorizado",
      last_service: "Progressiva",
      last_visit_date: "2026-10-16",
    },
  ],
  {
    today: TODAY,
    appointments: [
      {
        contact_id: "c2",
        service_name: "Progressiva — com Ana",
        status: "realizado",
        created_at: "2026-12-16T12:00:00Z",
      },
    ],
  },
);
assert.equal(retroativo[0].ret.daysSince, 61);
assert.equal(retroativo[0].ret.status, "vencido");
assert.equal(retroativo[0].ret.professional, "Ana");

// ---- Por segmento: barbearia é barbearia, salão é salão ------------------
// Mesmo serviço, ciclos diferentes por segmento
assert.equal(findServiceCycle("Corte", "Barbearia").cycleDays, 25);
assert.equal(findServiceCycle("Corte", "Salão de beleza").cycleDays, 45);
assert.equal(findServiceCycle("Corte", "Barbearia").segment, "barbearia");
assert.equal(findServiceCycle("Barba", "Barbearia").cycleDays, 14);
assert.equal(findServiceCycle("Pigmentação", "Barbearia").cycleDays, 20);

// Progressiva só existe no salão (com retoque de raiz); na barbearia não
// "rouba" o matching
assert.equal(findServiceCycle("Progressiva", "Salão de beleza").returnLabel, "o retoque de raiz");
assert.equal(findServiceCycle("Progressiva", "Barbearia"), null);
assert.equal(findServiceCycle("Escova", "Salão de beleza").cycleDays, 7);
assert.equal(findServiceCycle("Hidratação", "Salão de beleza").cycleDays, 21);

// Manicure/unhas tem perfil próprio
assert.equal(resolveSegmentProfile("Manicure/Unhas").key, "manicure");
assert.equal(resolveSegmentProfile("Manicure/Unhas").professionalLabel, "manicure");
assert.equal(findServiceCycle("Manicure", "Manicure/Unhas").cycleDays, 15);
assert.equal(findServiceCycle("Alongamento", "Manicure/Unhas").returnLabel, "a manutenção do alongamento");
assert.equal(findServiceCycle("Esmaltação em gel", "Manicure/Unhas").cycleDays, 21);
assert.equal(findServiceCycle("Unhas", "Manicure/Unhas").key, "manicure");

// Estética, pet shop, mecânico, lava-jato, restaurante
assert.equal(findServiceCycle("Limpeza de pele", "Estética").cycleDays, 30);
assert.equal(findServiceCycle("Drenagem", "Estética").cycleDays, 14);
assert.equal(findServiceCycle("Cílios", "Estética").returnLabel, "a manutenção dos cílios");
assert.equal(findServiceCycle("Banho", "Pet shop").cycleDays, 15);
assert.equal(findServiceCycle("Banho e tosa", "Pet shop").cycleDays, 21);
assert.equal(findServiceCycle("Tosa", "Pet shop").cycleDays, 30);
assert.equal(findServiceCycle("Troca de óleo", "Mecânico/Oficina").cycleDays, 90);
assert.equal(findServiceCycle("Revisão", "Mecânico/Oficina").cycleDays, 180);
assert.equal(findServiceCycle("Freios", "Mecânico/Oficina").cycleDays, 180);
assert.equal(findServiceCycle("Lavagem", "Lava-jato").cycleDays, 15);
assert.equal(findServiceCycle("Enceramento", "Lava-jato").cycleDays, 45);
assert.equal(findServiceCycle("Almoço", "Restaurante").cycleDays, 14);
assert.equal(findServiceCycle("Rodízio", "Restaurante").cycleDays, 30);

// Rótulo do profissional por segmento
assert.equal(resolveSegmentProfile("Barbearia").professionalLabel, "barbeiro");
assert.equal(resolveSegmentProfile("Salão de beleza").professionalLabel, "cabeleireira(o)");
assert.equal(resolveSegmentProfile("Pet shop").professionalLabel, "tosador(a)");
assert.equal(resolveSegmentProfile("Mecânico/Oficina").professionalLabel, "mecânico");
assert.equal(resolveSegmentProfile("Estética").professionalLabel, "esteticista");

// Datalist só com serviços do segmento
assert.ok(listSegmentServices("Barbearia").every((s) => s.key !== "progressiva"));
assert.ok(listSegmentServices("Salão de beleza").some((s) => s.key === "progressiva"));
assert.ok(listSegmentServices("Pet shop").some((s) => s.key === "banho-pet"));

// Segmento desconhecido cai no genérico; legado combinado continua achando
// os dois lados sem misturar ciclo (corte = barbearia, progressiva = salão)
assert.equal(resolveSegmentProfile("Segmento Inventado XYZ").key, "generico");
assert.equal(findServiceCycle("Corte", "Segmento Inventado XYZ").cycleDays, 25);
assert.equal(findServiceCycle("Corte", "Barbearia/Salão").cycleDays, 25);
assert.equal(findServiceCycle("Progressiva", "Barbearia/Salão").cycleDays, 60);
assert.equal(findServiceCycle("Troca de óleo", "Oficina/Lava-jato").cycleDays, 90);
assert.equal(findServiceCycle("Lavagem", "Oficina/Lava-jato").cycleDays, 15);

// Status por segmento: corte há 30 dias está vencido na barbearia e em
// dia no salão
const corte30 = { last_service: "Corte", last_visit_date: "2026-11-16" };
assert.equal(serviceReturnStatus(corte30, TODAY, "Barbearia").status, "vencido");
assert.equal(serviceReturnStatus(corte30, TODAY, "Salão de beleza").status, "em_dia");

// Serviço fora do catálogo do segmento usa o ciclo padrão do segmento
const foraDoCatalogo = serviceReturnStatus(
  { last_service: "Trança nagô", last_visit_date: "2026-11-16" },
  TODAY,
  "Barbearia",
);
assert.equal(foraDoCatalogo.cycleDays, 25);
assert.equal(foraDoCatalogo.cycle.custom, true);

// Lista por segmento mantém opt-out fora e usa o ciclo do segmento
const listaBarbearia = buildServiceReturns(
  [
    { id: "b1", name: "João", consent_status: "autorizado", last_service: "Corte", last_visit_date: "2026-11-16", professional_name: "Douglas" },
    { id: "b2", name: "Pediu SAIR", consent_status: "optout", last_service: "Corte", last_visit_date: "2026-10-01" },
  ],
  { today: TODAY, segment: "Barbearia" },
);
assert.equal(listaBarbearia.length, 1);
assert.equal(listaBarbearia[0].ret.status, "vencido");
const msgBarbearia = serviceReturnMessage(
  listaBarbearia[0].contact,
  listaBarbearia[0].ret,
  { business_name: "Barbearia Douglas Santos", segment: "Barbearia" },
);
assert.match(msgBarbearia, /João/);
assert.match(msgBarbearia, /corte com Douglas/);
assert.match(msgBarbearia, /próximo corte/);

// Pet: mensagem cita o pet pelo nome quando houver
const thor = {
  id: "p1", name: "Maria", pet_name: "Thor", consent_status: "autorizado",
  last_service: "Banho", last_visit_date: "2026-11-30", professional_name: "Rafael",
};
const thorRet = serviceReturnStatus(thor, TODAY, "Pet shop");
assert.equal(thorRet.status, "vencido");
const msgPet = serviceReturnMessage(thor, thorRet, { business_name: "Pet Feliz", segment: "Pet shop" });
assert.match(msgPet, /banho do Thor/);
assert.doesNotMatch(msgPet, /seu pet/);

// ---- Busca de cliente por nome/telefone + validação do registro ----
const clientesBusca = [
  { id: "m1", name: "Maria Silva", phone: "5581999998888", consent_status: "autorizado" },
  { id: "m2", name: "Maria Silva", phone: "5581988887777", consent_status: "autorizado" },
  { id: "j1", name: "João Pedro", phone: "5581977776666", consent_status: "pendente" },
  { id: "x1", name: "Maria Saiu", phone: "5581966665555", consent_status: "optout" },
];
// Busca por parte do nome, sem acento; opt-out nunca aparece
assert.deepEqual(searchServiceClients(clientesBusca, "maria").map((c) => c.id), ["m1", "m2"]);
assert.deepEqual(searchServiceClients(clientesBusca, "joao").map((c) => c.id), ["j1"]);
// Busca por trecho do telefone
assert.deepEqual(searchServiceClients(clientesBusca, "99999").map((c) => c.id), ["m1"]);
assert.deepEqual(searchServiceClients(clientesBusca, "99998888").map((c) => c.id), ["m1"]);
// Rótulo desambigua homônimos pelo telefone
assert.equal(serviceClientLabel(clientesBusca[0]), "Maria Silva — (81) 99999-8888");
// Nome repetido sem telefone: não adivinha, pede escolha
const homonima = resolveServiceClient(clientesBusca, "Maria Silva");
assert.equal(homonima.contact, null);
assert.match(homonima.error, /mais de um cliente/);
assert.equal(homonima.candidates.length, 2);
// Rótulo completo e telefone resolvem para o cliente certo
assert.equal(resolveServiceClient(clientesBusca, "Maria Silva — (81) 98888-7777").contact.id, "m2");
assert.equal(resolveServiceClient(clientesBusca, "81999998888").contact.id, "m1");
assert.equal(resolveServiceClient(clientesBusca, "", "j1").contact.id, "j1");
// Texto que não corresponde a ninguém: erro claro
assert.match(resolveServiceClient(clientesBusca, "Zuleica").error, /Não achei nenhum cliente/);
assert.match(resolveServiceClient(clientesBusca, "").error, /Digite o nome/);
// Valor com vírgula/ponto
assert.equal(parseServiceValueCents("35,50").cents, 3550);
assert.equal(parseServiceValueCents("1.234,56").cents, 123456);
assert.equal(parseServiceValueCents("35.50").cents, 3550);
assert.equal(parseServiceValueCents("").cents, 0);
assert.match(parseServiceValueCents("-10").error, /negativo/);
assert.match(parseServiceValueCents("abc").error, /inválido/);
// Validação completa: sucesso e erros por campo
const registroOk = validateServiceRegistration({
  contacts: clientesBusca, clientQuery: "Maria Silva — (81) 99999-8888",
  serviceName: "Progressiva", professionalName: "Ana",
  performedAt: "2026-12-16", value: "180,00", today: TODAY,
});
assert.equal(registroOk.ok, true);
assert.equal(registroOk.contact.id, "m1");
assert.equal(registroOk.valueCents, 18000);
const registroRuim = validateServiceRegistration({
  contacts: clientesBusca, clientQuery: "Maria Silva",
  serviceName: "  ", performedAt: "2026-12-20", value: "-5", today: TODAY,
});
assert.equal(registroRuim.ok, false);
assert.match(registroRuim.errors.client, /mais de um cliente/);
assert.match(registroRuim.errors.service, /Informe o serviço/);
assert.match(registroRuim.errors.date, /futuro/);
assert.match(registroRuim.errors.value, /negativo/);
assert.match(validateServiceRegistration({
  contacts: clientesBusca, clientQuery: "João Pedro", serviceName: "Corte",
  performedAt: "2026-02-31", value: "", today: TODAY,
}).errors.date, /inválida/);

// ---- Receita de serviços: registro real soma uma única vez --------------
// Caso Bio: banco recusou 'realizado', fallback gravou 'atendido'. Com o
// valor preservado e serviço real (sem reply_id), entra em Receita de
// serviços — e o espelho no service_history não duplica.
const fallbackBio = { contact_id: "c1", service_name: "Corte degrader", status: "atendido", revenue_cents: 3000 };
assert.equal(isServiceRegistrationAppointment(fallbackBio), true);
assert.deepEqual(
  serviceRevenueMetrics([fallbackBio], [{ contact_id: "c1", service_name: "Corte degrader", value_cents: 3000 }]),
  { revenue: 3000, count: 1 },
);
// Fallback antigo atendido/0: o valor vem do service_history
assert.deepEqual(
  serviceRevenueMetrics([{ ...fallbackBio, revenue_cents: 0 }], [{ contact_id: "c1", service_name: "Corte degrader", value_cents: 3000 }]),
  { revenue: 3000, count: 1 },
);
// Status certo + espelho: conta uma vez, com profissional no nome
assert.deepEqual(
  serviceRevenueMetrics(
    [{ contact_id: "c1", service_name: "Progressiva — com Ana", status: "realizado", revenue_cents: 18000 }],
    [{ contact_id: "c1", service_name: "Progressiva", value_cents: 18000 }],
  ),
  { revenue: 18000, count: 1 },
);
// Atendimento de campanha não é receita de serviços
const campanha = { contact_id: "c1", service_name: "Retorno Retenly", status: "atendido", revenue_cents: 11500, reply_id: "r1" };
assert.equal(isServiceRegistrationAppointment(campanha), false);
assert.deepEqual(serviceRevenueMetrics([campanha], []), { revenue: 0, count: 0 });
// Dois registros iguais de verdade contam duas vezes (espelhos idem)
assert.deepEqual(
  serviceRevenueMetrics([fallbackBio, { ...fallbackBio }], [
    { contact_id: "c1", service_name: "Corte degrader", value_cents: 3000 },
    { contact_id: "c1", service_name: "Corte degrader", value_cents: 3000 },
  ]),
  { revenue: 6000, count: 2 },
);

// ---- Comanda fechada contabiliza (caso Bio 17/12) ------------------------
// Confirmado/agendado sem fechamento é valor previsto: não conta.
assert.equal(isClosedAppointment({ status: "confirmado", revenue_cents: 3000 }), false);
assert.equal(isClosedAppointment({ status: "agendado", revenue_cents: 3000 }), false);
assert.deepEqual(
  revenueMetrics([{ contact_id: "c1", service_name: "Retorno Retenly", status: "confirmado", revenue_cents: 3000, reply_id: "r1" }], [], []),
  { recoveredRevenue: 0, recoveredCount: 0, attendedCount: 0, serviceRevenue: 0, serviceCount: 0, unassignedRevenue: 0, unassignedCount: 0 },
);
// Confirmado COM carimbo de fechamento já é comanda fechada: conta.
assert.equal(isClosedAppointment({ status: "confirmado", sale_confirmed_at: "2026-12-17T10:00:00Z" }), true);
assert.deepEqual(
  revenueMetrics([{ contact_id: "c1", service_name: "Retorno Retenly", status: "confirmado", revenue_cents: 3000, reply_id: "r1", sale_confirmed_at: "2026-12-17T10:00:00Z" }], [], []),
  { recoveredRevenue: 3000, recoveredCount: 1, attendedCount: 1, serviceRevenue: 0, serviceCount: 0, unassignedRevenue: 0, unassignedCount: 0 },
);
// Atendido e realizado de campanha contam como recuperada (realizado com
// reply_id antes não caía em receita nenhuma).
assert.equal(revenueMetrics([{ contact_id: "c1", service_name: "Retorno Retenly", status: "atendido", revenue_cents: 3000, reply_id: "r1" }], [], []).recoveredRevenue, 3000);
assert.equal(revenueMetrics([{ contact_id: "c1", service_name: "Retorno Retenly", status: "realizado", revenue_cents: 3000, reply_id: "r1" }], [], []).recoveredRevenue, 3000);
// Serviço fechado conta em serviços, sem duplicar o espelho do histórico.
assert.deepEqual(
  revenueMetrics(
    [{ contact_id: "c1", service_name: "Corte degrader", status: "confirmado", revenue_cents: 3000, completed_at: "2026-12-17T10:00:00Z" }],
    [],
    [{ contact_id: "c1", service_name: "Corte degrader", value_cents: 3000 }],
  ),
  { recoveredRevenue: 0, recoveredCount: 0, attendedCount: 0, serviceRevenue: 3000, serviceCount: 1, unassignedRevenue: 0, unassignedCount: 0 },
);
// Painel × Resultados, mesma conta: recuperada + serviços, legado sem duplicar.
assert.deepEqual(
  revenueMetrics(
    [
      { contact_id: "c1", service_name: "Retorno Retenly", status: "atendido", revenue_cents: 11500, reply_id: "r1" },
      { contact_id: "c2", service_name: "Corte", status: "realizado", revenue_cents: 3000 },
      { contact_id: "c3", service_name: "Retorno Retenly", status: "agendado", revenue_cents: 99900, reply_id: "r3" },
    ],
    [
      { contact_id: "c1", returned_at: "2026-12-16T10:00:00Z", revenue_cents: 11500 },
      { contact_id: "c9", returned_at: "2026-12-16T10:00:00Z", revenue_cents: 5000 },
    ],
    [{ contact_id: "c2", service_name: "Corte", value_cents: 3000 }],
  ),
  { recoveredRevenue: 16500, recoveredCount: 2, attendedCount: 1, serviceRevenue: 3000, serviceCount: 1, unassignedRevenue: 0, unassignedCount: 0 },
);

// ---- Métricas do print do Bio (17/12): registros reais -------------------
// Antes: fechar a comanda tirava ela de Agendamentos (0), Atendidos contava
// cliente único (fechar várias do mesmo não mexia) e a taxa usava clientes
// únicos (dezenas de respostas do mesmo número = 5%).
{
  const sends = Array.from({ length: 20 }, (_, i) => ({ contact_id: "c" + i, status: "enviado" }));
  const replies = Array.from({ length: 49 }, () => ({ contact_id: "teste" }));
  const appts = [
    { contact_id: "teste", service_name: "Retorno Retenly", status: "atendido", revenue_cents: 3000, reply_id: "r1" },
    { contact_id: "teste", service_name: "Retorno Retenly", status: "confirmado", revenue_cents: 3000, sale_confirmed_at: "2026-12-17T10:00:00Z" },
    { contact_id: "teste", service_name: "Corte", status: "realizado", revenue_cents: 3000 },
    { contact_id: "c2", service_name: "Retorno Retenly", status: "confirmado", revenue_cents: 3000 },
    { contact_id: "c3", service_name: "Retorno Retenly", status: "cancelado", revenue_cents: 3000 },
  ];
  const act = activityMetrics(appts, sends, replies);
  assert.equal(act.appointments, 1); // só aberta/confirmada por acontecer
  assert.equal(act.attended, 3); // comandas fechadas, mesmo sendo 1 cliente
  assert.equal(act.appointments + act.attended, 4); // uma comanda, um lugar (cancelada fora)
  assert.equal(act.attendedClients, 1);
  assert.equal(act.sent, 20);
  assert.equal(act.replies, 49);
  assert.equal(act.responseRate, 0); // 49 respostas do número de teste, nenhum envio ligado: taxa honesta 0, sem teto mascarando
  assert.equal(act.unlinkedReplies, 49);
  assert.equal(act.linkedReplyClients, 0);
  // Caso normal: 2 clientes responderam de 10 que receberam = 20%
  // (3 eventos de resposta não viram 30%).
  const normal = activityMetrics([], Array.from({length:10},(_,i)=>({contact_id:"c"+i,status:"respondido"})), [{contact_id:"c1"},{contact_id:"c1"},{contact_id:"c2"}]);
  assert.equal(normal.responseRate, 20);
  assert.equal(normal.linkedReplies, 3);
  assert.equal(normal.linkedReplyClients, 2);
  // Sem envio, taxa zero (sem dividir por zero).
  assert.equal(activityMetrics([], [], [{ contact_id: "c1" }]).responseRate, 0);
}

// Dedupe por telefone: cadastro duplicado (com/sem 55 e nono dígito) é a
// mesma pessoa — legado e espelho não contam duas vezes.
{
  const contacts = [
    { id: "orig", phone: "81979050902" },
    { id: "dup", phone: "+55 81 97905-0902" },
    { id: "dup2", phone: "8179050902" },
  ];
  // Fechada no duplicado + legado no original: recuperada uma vez só.
  assert.equal(revenueMetrics(
    [{ contact_id: "dup", service_name: "Retorno Retenly", status: "atendido", revenue_cents: 3000, reply_id: "r1" }],
    [{ contact_id: "orig", returned_at: "2026-12-17T10:00:00Z", revenue_cents: 3000 }],
    [], contacts).recoveredRevenue, 3000);
  // Espelho do histórico no duplicado sem nono dígito: serviços uma vez só.
  assert.equal(revenueMetrics(
    [{ contact_id: "orig", service_name: "Corte", status: "realizado", revenue_cents: 3000 }],
    [], [{ contact_id: "dup2", service_name: "Corte", value_cents: 3000 }], contacts).serviceRevenue, 3000);
  // Comanda criada já fechada: pedidos em aberto 0, concluídos 1 — nunca os dois.
  const act2 = activityMetrics([{ contact_id: "orig", status: "atendido", revenue_cents: 3000 }], [], []);
  assert.equal(act2.appointments, 0);
  assert.equal(act2.attended, 1);
  assert.equal("appointmentsTotal" in act2, false);
}

// ---- Esperando resposta (Bio 17/12): não só cliente quente -------------
// Antes o card do Painel só contava quer_agendar+novo: preço/dúvida/
// saudação/áudio pendente chegavam e o card não mexia.
{
  const replies = [
    { id: "1", status: "novo", intent: "quer_agendar" },
    { id: "2", status: "novo", intent: "preco" },
    { id: "3", status: "nova", intent: "duvida" },
    { id: "4", status: "pendente", intent: "pendente_transcricao" },
    { id: "5", status: "novo", intent: "saudacao" },
    { id: "6", status: "novo", intent: "sair" },
    { id: "7", status: "respondido", intent: "quer_agendar", handled_at: "2026-12-17T09:00:00Z" },
    { id: "8", status: "agendado", intent: "quer_agendar" },
    { id: "9", status: "novo", intent: "quer_agendar", handled_at: "2026-12-17T09:00:00Z" },
  ];
  const m = waitingReplyMetrics(replies);
  assert.equal(m.waiting, 5); // quente + preço + dúvida + áudio + saudação
  assert.equal(m.hot, 1);
  // Banner sem exceção (Bio 17/12): SAIR entra no banner como aviso,
  // mas nunca em "Esperando resposta" (não se responde SAIR).
  assert.equal(m.banner, 6);
  assert.equal(m.optout, 1);
  assert.equal(isBannerReply({ status: "novo", intent: "sair" }), true);
  assert.equal(isWaitingReply({ status: "novo", intent: "sair" }), false);
  assert.equal(isBannerReply({ status: "respondido", intent: "sair", handled_at: "2026-12-17T09:00:00Z" }), false);
  assert.equal(isWaitingReply({ status: "novo", intent: "preco" }), true);
  assert.equal(isWaitingReply({ status: "respondido", intent: "preco" }), false);
  // Intent efetiva manda: texto "tem vaga" gravado como dúvida é quente.
  const eff = waitingReplyMetrics([{ id: "x", status: "novo", intent: "duvida" }], () => "quer_agendar");
  assert.deepEqual([eff.waiting, eff.hot], [1, 1]);
  // Polling: resposta nova de preço sobe a conta na hora.
  assert.equal(waitingReplyMetrics([...replies, { id: "10", status: "novo", intent: "preco" }]).waiting, 6);
}

// ---- Selo "perdido" antigo x comanda fechada (Bio 17/12) ----------------
// 11 perdidos e 11 concluídos ao mesmo tempo: a marcação antiga vencia a
// comanda fechada. Comanda fechada recente é o fato novo que manda.
{
  const now = "2026-12-17T09:30:00Z";
  const closedToday = { contact_id: "c1", service_name: "Retorno Retenly", status: "atendido", revenue_cents: 3000, reply_id: "r1", completed_at: "2026-12-17T09:00:00Z", created_at: "2026-12-10T09:00:00Z" };
  assert.equal(hasRecentClosedAppointment([closedToday], "c1", now), true);
  // Confirmado com carimbo de fechamento também é comanda fechada recente.
  assert.equal(hasRecentClosedAppointment([{ contact_id: "c1", status: "confirmado", sale_confirmed_at: "2026-12-16T09:00:00Z" }], "c1", now), true);
  // Legado atendido sem carimbo: vale created/updated recente.
  assert.equal(hasRecentClosedAppointment([{ contact_id: "c1", status: "atendido", created_at: "2026-12-15T09:00:00Z" }], "c1", now), true);
  // Comanda fechada antiga (>30 dias) NÃO ressuscita: perdido continua.
  assert.equal(hasRecentClosedAppointment([{ contact_id: "c1", status: "atendido", completed_at: "2026-10-01T09:00:00Z", created_at: "2026-10-01T09:00:00Z" }], "c1", now), false);
  // Agendado/confirmado sem fechamento não é comanda fechada.
  assert.equal(hasRecentClosedAppointment([{ contact_id: "c1", status: "agendado", created_at: now }], "c1", now), false);
  assert.equal(hasRecentClosedAppointment([{ contact_id: "c1", status: "confirmado", created_at: now }], "c1", now), false);
  // Registro de serviço retroativo: created_at é do registro, não do
  // serviço — sem carimbo, não conta como recente por si só.
  assert.equal(hasRecentClosedAppointment([{ contact_id: "c1", service_name: "Corte", status: "realizado", revenue_cents: 3000, created_at: now }], "c1", now), false);
  // Outro cliente não interfere; lista vazia não quebra.
  assert.equal(hasRecentClosedAppointment([closedToday], "c2", now), false);
  assert.equal(hasRecentClosedAppointment([], "c1", now), false);
  assert.equal(hasRecentClosedAppointment(null, "c1", now), false);
}

// ---- Selo "perdido" antigo x horário marcado/resposta (Bio 17/12) -------
// Confirmou horário para testar e o relatório contou em perdidos: fato
// novo (agendamento ativo recente ou resposta recente) vence a marcação
// antiga -> em acompanhamento, sem receita/recuperado antes de fechar.
{
  const now = "2026-12-17T09:30:00Z";
  assert.equal(hasRecentActiveAppointment([{ contact_id: "c1", status: "agendado", created_at: now }], "c1", now), true);
  assert.equal(hasRecentActiveAppointment([{ contact_id: "c1", status: "confirmado", created_at: "2026-12-16T09:00:00Z" }], "c1", now), true);
  // Marcado para o futuro conta mesmo se criado há mais tempo.
  assert.equal(hasRecentActiveAppointment([{ contact_id: "c1", status: "agendado", created_at: "2026-10-01T09:00:00Z", scheduled_for: "2026-12-20" }], "c1", now), true);
  // Agendamento velho, cancelado ou já fechado não é "ativo recente".
  assert.equal(hasRecentActiveAppointment([{ contact_id: "c1", status: "agendado", created_at: "2026-10-01T09:00:00Z" }], "c1", now), false);
  assert.equal(hasRecentActiveAppointment([{ contact_id: "c1", status: "cancelado", created_at: now }], "c1", now), false);
  assert.equal(hasRecentActiveAppointment([{ contact_id: "c1", status: "confirmado", sale_confirmed_at: now, created_at: now }], "c1", now), false);
  assert.equal(hasRecentActiveAppointment([{ contact_id: "c1", status: "atendido", created_at: now }], "c1", now), false);
  assert.equal(hasRecentActiveAppointment([{ contact_id: "c2", status: "agendado", created_at: now }], "c1", now), false);
  assert.equal(hasRecentActiveAppointment(null, "c1", now), false);
  // Resposta recente conta (inclusive já tratada); SAIR e antiga, não.
  assert.equal(hasRecentReplyEngagement([{ contact_id: "c1", intent: "preco", created_at: now }], "c1", now), true);
  assert.equal(hasRecentReplyEngagement([{ contact_id: "c1", intent: "quer_agendar", created_at: "2026-12-10T09:00:00Z", handled_at: now }], "c1", now), true);
  assert.equal(hasRecentReplyEngagement([{ contact_id: "c1", intent: "sair", created_at: now }], "c1", now), false);
  assert.equal(hasRecentReplyEngagement([{ contact_id: "c1", intent: "preco", created_at: "2026-10-01T09:00:00Z" }], "c1", now), false);
  assert.equal(hasRecentReplyEngagement([{ contact_id: "c1", intent: "duvida", raw_text: "tem vaga", created_at: now }], "c1", now, 30, () => "quer_agendar"), true);
  assert.equal(hasRecentReplyEngagement(null, "c1", now), false);
}

// ---- Selo perdido sem carimbo + duplicidade (Bio 17/12, .7) ------------
// Receita subia mas selo não saía: serviço fechado sem carimbo (coluna
// ausente derrubava o patch). updated_at >> created_at = fechamento.
{
  const now = "2026-12-17T09:30:00Z";
  const fechadaSemCarimbo = { contact_id: "c1", service_name: "Corte", status: "atendido", revenue_cents: 3000, created_at: "2026-12-10T09:00:00Z", updated_at: "2026-12-17T09:00:00Z" };
  assert.equal(hasRecentClosedAppointment([fechadaSemCarimbo], "c1", now), true);
  // Nascida fechada (registro, possivelmente retroativo): não ressuscita.
  assert.equal(hasRecentClosedAppointment([{ ...fechadaSemCarimbo, created_at: now, updated_at: now }], "c1", now), false);
  assert.equal(hasRecentClosedAppointment([{ ...fechadaSemCarimbo, created_at: "2026-12-17T09:00:00Z", updated_at: "2026-12-17T09:00:30Z" }], "c1", now), false);
  // Fechamento antigo sem carimbo também não ressuscita.
  assert.equal(hasRecentClosedAppointment([{ ...fechadaSemCarimbo, created_at: "2026-09-01T09:00:00Z", updated_at: "2026-10-01T09:00:00Z" }], "c1", now), false);
  // Duplicidade: fato novo no cadastro duplicado vale para o original.
  assert.equal(hasRecentClosedAppointment([fechadaSemCarimbo], ["c-original", "c1"], now), true);
  assert.equal(hasRecentActiveAppointment([{ contact_id: "c1", status: "agendado", created_at: now }], ["c-original", "c1"], now), true);
  assert.equal(hasRecentReplyEngagement([{ contact_id: "c1", intent: "preco", created_at: now }], ["c-original", "c1"], now), true);
  assert.equal(hasRecentClosedAppointment([fechadaSemCarimbo], ["c-original", "c2"], now), false);
}

// ---- 1A fonte única: origem/atribuição janela 30 dias -------------------
{
  const reply = { id: "r1", contact_id: "c1", created_at: "2026-12-17T10:00:00Z" };
  const dentro = attributionDecision({ origin: "resposta", contactId: "c1", reply, at: "2026-12-17T11:00:00Z",
    sends: [{ id: "s1", contact_id: "c1", status: "enviado", created_at: "2026-11-17T10:00:00Z" }] });
  assert.equal(dentro.attribution_status, "atribuida");
  assert.equal(dentro.attribution_send_id, "s1");
  assert.equal(dentro.attribution_window_days, 30);
  assert.equal(dentro.attribution_evidence.reply_id, "r1");
  const fora = attributionDecision({ origin: "resposta", contactId: "c1", reply, at: "2026-12-17T11:00:00Z",
    sends: [{ id: "s0", contact_id: "c1", status: "enviado", created_at: "2026-11-16T09:59:59Z" }] });
  assert.equal(fora.attribution_status, "pendente");
  assert.equal(fora.attribution_send_id, null);
  const outroCliente = attributionDecision({ origin: "registro_manual", contactId: "c1", at: "2026-12-17T11:00:00Z",
    sends: [{ id: "s2", contact_id: "c2", status: "enviado", created_at: "2026-12-16T10:00:00Z" }] });
  assert.equal(outroCliente.attribution_status, "pendente");
  const servico = attributionDecision({ origin: "registro_servico", contactId: "c1", at: "2026-12-17T11:00:00Z", sends: [] });
  assert.equal(servico.attribution_status, "nao_atribuida");
  assert.equal(appointmentOrigin({ reply_id: "r1" }), "resposta");
  // Receita: atribuída entra, pendente fica fora, legado mantém conta.
  const base = { contact_id: "c1", service_name: "Retorno Retenly", status: "atendido", revenue_cents: 3000, reply_id: "r1", origin: "resposta" };
  assert.equal(revenueMetrics([{ ...base, attribution_status: "atribuida" }], [], []).recoveredRevenue, 3000);
  const pend = revenueMetrics([{ ...base, attribution_status: "pendente" }], [], []);
  assert.equal(pend.recoveredRevenue, 0);
  assert.equal(pend.unassignedRevenue, 3000);
  assert.equal(revenueMetrics([{ ...base, attribution_status: "legado" }], [], []).recoveredRevenue, 3000);
  assert.equal(revenueMetrics([{ ...base }], [], []).recoveredRevenue, 3000);
  // Serviço por origem mesmo com nome Retorno Retenly: gaveta de serviços.
  const svc = revenueMetrics([{ contact_id: "c1", service_name: "Retorno Retenly", status: "realizado", revenue_cents: 4500, origin: "registro_servico", attribution_status: "nao_atribuida" }], [], []);
  assert.equal(svc.serviceRevenue, 4500);
  assert.equal(svc.recoveredRevenue, 0);
}


// ---- 1B ficha individual: histórico real + intervalo pessoal ----------
{
  const contact={id:"c1",name:"João",phone:"5581999998888"};
  const dup={id:"c1-dup",name:"João",phone:"81999998888"};
  const appts=[
    {id:"a1",contact_id:"c1",status:"realizado",service_name:"Corte — com Douglas",revenue_cents:3000,completed_at:"2026-10-20T12:00:00Z",origin:"registro_servico"},
    {id:"a2",contact_id:"c1-dup",status:"atendido",service_name:"Corte",professional_name:"Douglas",revenue_cents:3500,completed_at:"2026-11-10T12:00:00Z"},
    {id:"a3",contact_id:"c1",status:"atendido",service_name:"Barba",revenue_cents:2000,completed_at:"2026-12-01T12:00:00Z"},
    {id:"a4",contact_id:"c1",status:"agendado",service_name:"Corte",revenue_cents:9999,created_at:"2026-12-16T12:00:00Z"},
    {id:"a5",contact_id:"c2",status:"atendido",service_name:"Corte",revenue_cents:9999,completed_at:"2026-12-15T12:00:00Z"},
  ];
  const history=[
    // espelho de a1: não duplica
    {id:"h1",contact_id:"c1",service_name:"Corte",professional_name:"Douglas",value_cents:3000,performed_at:"2026-10-20T12:00:00Z"},
    {id:"h2",contact_id:"c1",service_name:"Sobrancelha",value_cents:1500,performed_at:"2026-09-29T12:00:00Z"},
  ];
  const prof=clientProfile(contact,appts,history,[contact,dup],{today:"2026-12-17"});
  assert.equal(prof.eventCount,4);
  assert.equal(prof.visitCount,4);
  assert.equal(prof.lastVisitDate,"2026-12-01");
  assert.equal(prof.lastValueCents,2000);
  assert.equal(prof.lastService,"Barba");
  assert.equal(prof.totalCents,10000);
  assert.deepEqual(prof.intervals,[21,21,21]);
  assert.equal(prof.intervalDays,21);
  assert.equal(prof.intervalConfidence,"consolidado");
  assert.equal(prof.nextExpectedDate,"2026-12-22");
  assert.equal(prof.topService,"Corte");
  assert.equal(prof.topProfessional,"Douglas");
  // Uma visita só: sem padrão inventado.
  const one=clientProfile(contact,[appts[0]],[],[contact],{today:"2026-12-17"});
  assert.equal(one.intervalDays,null);
  assert.equal(one.returnStatus,"sem_padrao");
  // Sem histórico: ficha vazia honesta.
  const none=clientProfile(contact,[],[],[contact],{today:"2026-12-17"});
  assert.equal(none.visitCount,0);
  assert.equal(none.returnStatus,"sem_historico");
}


// ---- P2 recorrência individual: ritmo pessoal antes do ciclo ----------
{
  const contact={id:"p1",name:"João",phone:"5581999998888",consent_status:"autorizado",last_service:"Corte",last_visit_date:"2026-11-26"};
  const dup={...contact,id:"p1-dup",phone:"81999998888"};
  const appts=[
    {id:"p-a1",contact_id:"p1",status:"realizado",service_name:"Corte",revenue_cents:3000,completed_at:"2026-10-15T12:00:00Z"},
    {id:"p-a2",contact_id:"p1",status:"realizado",service_name:"Corte",revenue_cents:3000,completed_at:"2026-11-05T12:00:00Z"},
    {id:"p-a3",contact_id:"p1",status:"realizado",service_name:"Corte",revenue_cents:3000,completed_at:"2026-11-26T12:00:00Z"},
  ];
  // Ritmo 21d, margem 4: em 17/12 faz 21d = vencendo (na época), mesmo
  // que o ciclo do segmento do corte seja maior.
  const rows=buildServiceReturns([contact,dup],{today:"2026-12-17",segment:"barbearia",appointments:appts,history:[]});
  assert.equal(rows.length,1); // duplicado não repete na lista
  assert.equal(rows[0].ret.source,"ritmo_pessoal");
  assert.equal(rows[0].ret.cycleDays,21);
  assert.equal(rows[0].ret.marginDays,4);
  assert.equal(rows[0].ret.status,"vencendo");
  // Depois da janela (26/12 = 30d > 21+4): vencido pelo ritmo.
  const late=buildServiceReturns([contact],{today:"2026-12-26",segment:"barbearia",appointments:appts,history:[]});
  assert.equal(late[0].ret.status,"vencido");
  assert.equal(late[0].ret.overdueDays,5);
  // Antes da janela (10/12 = 14d < 21-4): em dia.
  const early=buildServiceReturns([contact],{today:"2026-12-10",segment:"barbearia",appointments:appts,history:[]});
  assert.equal(early[0].ret.status,"em_dia");
  // Mensagem cita o ritmo dele, na linguagem do segmento.
  const msg=serviceReturnMessage(contact,rows[0].ret,{segment:"barbearia",business_name:"Barbearia Douglas Santos"});
  assert.match(msg,/costuma voltar a cada 21 dias/);
  assert.match(msg,/SAIR/);
  // Sem histórico: cai no ciclo do segmento.
  const semHist=buildServiceReturns([{...contact,id:"p2",phone:"5581988887777"}],{today:"2026-12-17",segment:"barbearia",appointments:[],history:[]});
  assert.equal(semHist[0].ret.source,"ciclo_segmento");
  // Margem mínima de 3 dias em ritmo curto (10d -> margem 3, não 2).
  const curto={id:"p3",name:"Ana",phone:"5581977776666",consent_status:"autorizado",last_service:"Unhas",last_visit_date:"2026-12-07"};
  const apptsCurto=[
    {id:"c-a1",contact_id:"p3",status:"realizado",service_name:"Unhas",revenue_cents:4000,completed_at:"2026-11-17T12:00:00Z"},
    {id:"c-a2",contact_id:"p3",status:"realizado",service_name:"Unhas",revenue_cents:4000,completed_at:"2026-11-27T12:00:00Z"},
    {id:"c-a3",contact_id:"p3",status:"realizado",service_name:"Unhas",revenue_cents:4000,completed_at:"2026-12-07T12:00:00Z"},
  ];
  const rowsCurto=buildServiceReturns([curto],{today:"2026-12-17",segment:"salao",appointments:apptsCurto,history:[]});
  assert.equal(rowsCurto[0].ret.cycleDays,10);
  assert.equal(rowsCurto[0].ret.marginDays,3);
  assert.equal(rowsCurto[0].ret.status,"vencendo");
}


// P3 — leitura inteligente: sugestão estruturada, nunca compra automática.
{
  const now="2026-12-17T10:00:00"; // quinta-feira
  const full=extractConversationSuggestion("Quero corte e barba com o Douglas amanhã às 14h30, fica R$ 65?",{segment:"Barbearia",now});
  assert.equal(full.service,"Corte e barba");
  assert.equal(full.professional,"Douglas");
  assert.equal(full.date,"2026-12-18");
  assert.equal(full.time,"14:30");
  assert.equal(full.valueCents,6500);
  // Catálogo manda no serviço e sugere o preço cadastrado.
  const cat=extractConversationSuggestion("tem vaga pra progressiva sábado de manhã?",{segment:"Salão de beleza",now,catalog:[{name:"Progressiva",price_cents:18000}]});
  assert.equal(cat.service,"Progressiva");
  assert.equal(cat.valueCents,18000);
  assert.equal(cat.valueFromCatalog,true);
  assert.equal(cat.date,"2026-12-19");
  // Profissional conhecido da base, data dd/mm e valor em reais.
  const known=extractConversationSuggestion("marca unha com a Juliana dia 22/12, são 45 reais né?",{segment:"Manicure/Unhas",now,professionals:["Juliana"]});
  assert.equal(known.professional,"Juliana");
  assert.equal(known.date,"2026-12-22");
  assert.equal(known.valueCents,4500);
  // Sem evidência: nada inventado.
  const empty=extractConversationSuggestion("oi, tudo bem?",{segment:"Barbearia",now});
  assert.deepEqual(empty.fields,[]);
  assert.equal(empty.service,"");
  assert.equal(empty.valueCents,0);
  // Número solto não vira valor nem hora.
  const loose=extractConversationSuggestion("meu numero novo termina em 1234",{segment:"Barbearia",now});
  assert.equal(loose.valueCents,0);
}


// P4 — oportunidades automáticas: fila por prioridade, aprovação humana,
// SAIR/pendente fora, anti-ban bloqueia com motivo, descartada some.
{
  const contacts=[
    {id:"o1",name:"Quente",phone:"5581991110001",consent_status:"autorizado"},
    {id:"o2",name:"Orcamento",phone:"5581991110002",consent_status:"autorizado"},
    {id:"o3",name:"Vencido",phone:"5581991110003",consent_status:"autorizado"},
    {id:"o4",name:"Saiu",phone:"5581991110004",consent_status:"optout"},
    {id:"o5",name:"Pendente",phone:"5581991110005",consent_status:"pendente"},
    {id:"o6",name:"Recente",phone:"5581991110006",consent_status:"autorizado"},
  ];
  const input={
    contacts, todayKey:"2026-12-17",
    replies:[
      {id:"r1",contact_id:"o1",intent:"quer_agendar",status:"novo",created_at:"2026-12-17T09:00:00"},
      {id:"r2",contact_id:"o4",intent:"quer_agendar",status:"novo",created_at:"2026-12-17T09:00:00"},
      {id:"r3",contact_id:"o1",intent:"preco",status:"novo",created_at:"2026-12-17T09:30:00"},
      {id:"r4",contact_id:"o1",intent:"quer_agendar",status:"novo",handled_at:"2026-12-17T10:00:00",created_at:"2026-12-17T08:00:00"},
    ],
    scheduledCalls:[
      {id:"s1",contact_id:"o2",status:"pendente",subject:"o Corolla 2022",budget_cents:5000000,budget_valid_until:"2026-12-18"},
      {id:"s2",contact_id:"o2",status:"pendente",subject:"longe",budget_valid_until:"2026-12-25"},
      {id:"s3",contact_id:"o5",status:"pendente",budget_valid_until:"2026-12-17"},
    ],
    returns:[
      {contact:contacts[2],ret:{status:"vencido",serviceName:"Corte",cycleDays:21,source:"ritmo_pessoal",overdueDays:4,lastDate:"2026-11-20"}},
      {contact:contacts[0],ret:{status:"vencendo",serviceName:"Barba",cycleDays:14,source:"ciclo_segmento",lastDate:"2026-12-05"}},
      {contact:contacts[5],ret:{status:"vencido",serviceName:"Corte",cycleDays:21,source:"ritmo_pessoal",overdueDays:2,lastDate:"2026-11-22"}},
      {contact:contacts[3],ret:{status:"vencido",serviceName:"Corte",cycleDays:21,source:"ritmo_pessoal",overdueDays:9,lastDate:"2026-11-10"}},
    ],
    eligibility:(c)=>c.id==="o6"
      ? {ok:false,reason:"recente",message:"Chamado há 3 dia(s) — espera 12 dia(s)."}
      : {ok:true},
  };
  const rows=buildOpportunities(input);
  // Prioridade: quente, orçamento, vencidos. SAIR/pendente fora.
  assert.deepEqual(rows.map(r=>r.type),["cliente_quente","orcamento","vencido","vencido"]);
  assert.deepEqual(rows.map(r=>r.contact.id),["o1","o2","o3","o6"]);
  // Mesma pessoa não repete: vencendo do quente vira "também".
  assert.deepEqual(rows[0].also,["vencendo"]);
  // Orçamento vence amanhã, com valor e assunto.
  assert.match(rows[1].title,/vence amanhã/);
  assert.equal(rows[1].budgetCents,5000000);
  // Anti-ban: recente aparece bloqueado com motivo, sem aprovar.
  assert.equal(rows[3].blockedReason,"recente");
  assert.match(rows[3].blockedMessage,/espera 12/);
  assert.equal(rows[0].blockedReason,undefined);
  // Descartada some da fila.
  const after=buildOpportunities({...input,dismissedKeys:[rows[1].key]});
  assert.equal(after.some(r=>r.type==="orcamento"),false);
  // Sem nada: fila vazia, sem inventar oportunidade.
  assert.deepEqual(buildOpportunities({contacts,todayKey:"2026-12-17"}),[]);
}


// P5 — relatórios: período, três gavetas de receita, retorno pelo ritmo.
{
  const contacts=[
    {id:"p1",name:"Atribuido",phone:"5581992220001",consent_status:"autorizado"},
    {id:"p2",name:"Servico",phone:"5581992220002",consent_status:"autorizado"},
    {id:"p3",name:"Pendente",phone:"5581992220003",consent_status:"autorizado"},
    {id:"p1b",name:"Atribuido dup",phone:"5581992220001",consent_status:"autorizado"},
  ];
  const appts=[
    {id:"a1",contact_id:"p1",reply_id:"r1",status:"atendido",service_name:"Corte",revenue_cents:5000,origin:"resposta",attribution_status:"atribuida",completed_at:"2026-12-15T10:00:00",created_at:"2026-12-15T09:00:00"},
    {id:"a2",contact_id:"p2",status:"realizado",service_name:"Barba",revenue_cents:3000,origin:"registro_servico",attribution_status:"nao_atribuida",completed_at:"2026-12-16T10:00:00",created_at:"2026-12-16T09:00:00"},
    {id:"a3",contact_id:"p3",reply_id:"r3",status:"atendido",service_name:"Corte",revenue_cents:7000,origin:"resposta",attribution_status:"pendente",completed_at:"2026-12-16T11:00:00",created_at:"2026-12-16T09:00:00"},
    {id:"a4",contact_id:"p1",reply_id:"r0",status:"atendido",service_name:"Corte",revenue_cents:9000,origin:"resposta",attribution_status:"atribuida",completed_at:"2026-10-01T10:00:00",created_at:"2026-10-01T09:00:00"},
    {id:"a5",contact_id:"p1",status:"realizado",service_name:"Corte",revenue_cents:5000,completed_at:"2026-11-24T10:00:00",created_at:"2026-11-24T09:00:00"},
  ];
  const input={contacts,appointments:appts,sends:[{id:"s1",contact_id:"p1",status:"enviado",created_at:"2026-12-14T09:00:00"}],replies:[{id:"r1",contact_id:"p1",intent:"quer_agendar",created_at:"2026-12-14T10:00:00"}],serviceHistory:[],now:"2026-12-17T12:00:00"};
  const r30=commercialReport({...input,days:30});
  assert.equal(r30.periodLabel,"Últimos 30 dias");
  assert.equal(r30.attributedRevenue,5000); // fora do período não entra
  assert.equal(r30.serviceRevenue,8000); // barba + corte serviço 24/11
  assert.equal(r30.pendingRevenue,7000);
  assert.equal(r30.totalRevenue,20000);
  assert.equal(r30.responseRate,100);
  assert.equal(r30.topService,"Corte");
  const all=commercialReport({...input,days:0});
  assert.equal(all.attributedRevenue,14000);
  assert.equal(all.periodLabel,"Todo o período");
  // Ritmo: p1 visitas 01/10,24/11,15/12 -> mediana ~37d, em dia; duplicado não repete.
  const rhythmTotal=Object.values(r30.rhythm).reduce((a,b)=>a+b,0);
  assert.equal(rhythmTotal,3);
  const empty=commercialReport({contacts:[],days:7,now:"2026-12-17T12:00:00"});
  assert.equal(empty.totalRevenue,0);
  assert.equal(empty.averageTicketCents,0);
}


// Comanda multi-itens: total detalhado, receita uma vez só.
{
  const items=normalizeAppointmentItems([
    {name:'Corte',category:'corte',quantity:1,unit_value_cents:3500},
    {name:'Barba',category:'barba',quantity:1,unit_value_cents:2500},
    {name:'Pomada',category:'produto',quantity:2,unit_value_cents:1500},
    {name:'',category:'outros',quantity:1,unit_value_cents:9999},
    {name:'Extra',category:'invalida',quantity:0,unit_value_cents:-5},
  ]);
  assert.equal(items.length,4);
  assert.equal(items[3].category,'servico');
  assert.equal(appointmentItemsTotalCents(items),9000);
  const appointment={revenue_cents:9000,items};
  assert.equal(appointmentRevenueCents(appointment),9000); // nunca 18000
}


// Planos/franquia: manual 49,90; automação 99,90/150; pacotes; nunca ilimitado.
{
  assert.equal(RETENLY_PLANS[0].amountCents,4990);
  assert.equal(RETENLY_PLANS[1].amountCents,9990);
  assert.equal(RETENLY_PLANS[1].includedMessages,150);
  assert.deepEqual(MESSAGE_PACKAGES.map(p=>[p.messages,p.amountCents]),[[100,4990],[200,8990]]);
  assert.equal(subscriptionPlan({amount_cents:4990}).code,'manual');
  assert.equal(subscriptionPlan({plan_code:'automacao'}).code,'automacao');
  const b=messageBalance({plan_code:'automacao',automation_extra_balance:100,automation_used_cycle:240});
  assert.equal(b.total,250); assert.equal(b.remaining,10); assert.equal(b.unlimited,false);
  assert.equal(canSendAutomation({plan_code:'automacao',automation_used_cycle:150},1),false);
  assert.equal(canSendAutomation({plan_code:'manual'},1),false);
}
console.log("service-cycles: todos os testes passaram");


// Contagens 8-14 (.30)
{
  const contacts=[
    {id:"c1",name:"Ana",phone:"5581999998888",consent_status:"autorizado"},
    {id:"c1b",name:"Ana sem DDD",phone:"999998888",consent_status:"autorizado"},
    {id:"c2",name:"Beto",phone:"5581988887777",consent_status:"autorizado"},
  ];
  // 9: comanda manual "Corte" atribuída é recuperada, não serviço.
  const manual={id:"m1",contact_id:"c1",status:"atendido",service_name:"Corte",revenue_cents:5000,origin:"registro_manual",attribution_status:"atribuida",completed_at:"2026-12-16T10:00:00"};
  assert.equal(isServiceRegistrationAppointment(manual),false);
  assert.equal(revenueMetrics([manual],[],[],contacts).recoveredRevenue,5000);
  assert.equal(revenueMetrics([manual],[],[],contacts).serviceRevenue,0);
  // 11: serviço no cadastro sem DDD + espelho no completo = uma vez só.
  const svc={id:"s1",contact_id:"c1b",status:"realizado",service_name:"Corte",revenue_cents:4000,origin:"registro_servico",attribution_status:"nao_atribuida",completed_at:"2026-12-16T10:00:00"};
  const mirror=[{id:"h1",contact_id:"c1",service_name:"Corte",value_cents:4000,performed_at:"2026-12-16T10:00:00"}];
  assert.equal(serviceRevenueMetrics([svc],mirror,contacts).revenue,4000);
  // 10+11: resposta antes do envio não liga; envio no duplicado sem DDD liga.
  const act=activityMetrics([],[
    {id:"e1",contact_id:"c1b",status:"enviado",sent_at:"2026-12-10T09:00:00",created_at:"2026-12-10T09:00:00"},
    {id:"e2",contact_id:"c2",status:"enviado",sent_at:"2026-12-10T09:00:00",created_at:"2026-12-10T09:00:00"},
  ],[
    {id:"r1",contact_id:"c1",created_at:"2026-12-10T10:00:00"},
    {id:"r2",contact_id:"c2",created_at:"2026-12-09T10:00:00"},
  ],contacts);
  assert.equal(act.sentClients,2);
  assert.equal(act.linkedReplyClients,1);
  assert.equal(act.responseRate,50);
  // 13: sent_at manda (fila criada 40d antes, enviada há 2d) e duplicado vale.
  const dec=attributionDecision({origin:"resposta",contactId:"c1",contacts,
    reply:{id:"r1",contact_id:"c1",created_at:"2026-12-16T10:00:00"},
    sends:[{id:"e9",contact_id:"c1b",status:"enviado",created_at:"2026-11-06T09:00:00",sent_at:"2026-12-14T09:00:00"}],
    at:"2026-12-16T10:00:00"});
  assert.equal(dec.attribution_status,"atribuida");
  assert.equal(dec.attribution_evidence.sent_at,"2026-12-14T09:00:00");
  // 12: editar comanda antiga não move a data nem entra no relatório de 7d;
  // ticket médio mistura só o mesmo universo (75+75)/2=75, não 150.
  const old={id:"o1",contact_id:"c1",status:"atendido",service_name:"Corte",revenue_cents:7500,origin:"registro_manual",attribution_status:"atribuida",completed_at:"2026-11-01T10:00:00",sale_confirmed_at:"2026-12-16T10:00:00",updated_at:"2026-12-16T10:00:00",created_at:"2026-11-01T09:00:00"};
  assert.equal(new Date(closedAppointmentAt(old)).toISOString().slice(0,10),"2026-11-01");
  const rep7=commercialReport({contacts,appointments:[old],sends:[],replies:[],serviceHistory:[],days:7,now:"2026-12-17T12:00:00"});
  assert.equal(rep7.totalRevenue,0);
  const repAll=commercialReport({contacts,appointments:[{...old,completed_at:"2026-12-16T10:00:00"}],sends:[],replies:[],
    serviceHistory:[{id:"h2",contact_id:"c2",service_name:"Barba",value_cents:7500,performed_at:"2026-12-16T11:00:00"}],
    days:30,now:"2026-12-17T12:00:00"});
  assert.equal(repAll.totalRevenue,15000);
  assert.equal(repAll.averageTicketCents,7500);
  console.log("contagens-8-14-lib: ok");
}

// Fluxos .31: negação não gera sugestão; duplicado recente e horário
// marcado não aparecem como retorno vencido.
assert.equal(extractConversationSuggestion("não quero corte amanhã", { segment: "Barbearia" }).fields.length, 0);
assert.ok(extractConversationSuggestion("quero corte amanhã", { segment: "Barbearia" }).fields.length > 0);
{
  const oldDup = { id: "d1", name: "João", phone: "5581999990000", consent_status: "autorizado", last_service: "Corte", last_visit_date: "2026-10-01" };
  const newDup = { id: "d2", name: "João", phone: "81999990000", consent_status: "autorizado", last_service: "Corte", last_visit_date: "2026-12-12" };
  const rows = buildServiceReturns([oldDup, newDup], { today: "2026-12-17", segment: "Barbearia", appointments: [], history: [] });
  assert.equal(rows.length, 1);
  assert.notEqual(rows[0].ret.status, "vencido", "visita há 5 dias no duplicado não é vencido");
  const booked = buildServiceReturns([oldDup], { today: "2026-12-17", segment: "Barbearia", history: [], appointments: [{ id: "a1", contact_id: "d1", status: "confirmado", service_name: "Corte", created_at: "2026-12-16T12:00:00Z" }] });
  assert.notEqual(booked[0].ret.status, "vencido", "horário marcado não é retorno vencido");
}
console.log("service-cycles: fluxos .31 ok");
