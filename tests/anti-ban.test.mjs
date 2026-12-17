import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const AB = require('../assets/anti-ban.js');
const now = new Date('2026-12-16T12:00:00').getTime();
const day = 86400000;
const iso = (t) => new Date(t).toISOString();

// configurações com teto
assert.deepEqual(AB.normalizeSettings({ dailyLimit: 999, cooldownDays: 1, batchLimit: 999 }),
  { dailyLimit: 100, cooldownDays: 7, batchLimit: 25 });
assert.deepEqual(AB.normalizeSettings(null), { dailyLimit: 50, cooldownDays: 15, batchLimit: 10 });

// pendente e SAIR nunca entram; autorizado entra
const ctx = { now, cooldownDays: 15, pendingIds: new Set(), lastContact: new Map() };
assert.equal(AB.contactEligibility({ id: '1', consent_status: 'pendente' }, ctx).ok, false);
assert.equal(AB.contactEligibility({ id: '2', consent_status: 'optout' }, ctx).reason, 'sair');
assert.equal(AB.contactEligibility({ id: '3', consent_status: 'autorizado' }, ctx).ok, true);

// chamado há 3 dias espera o intervalo de 15
const recent = { ...ctx, lastContact: new Map([['3', now - 3 * day]]) };
const blocked = AB.contactEligibility({ id: '3', consent_status: 'autorizado' }, recent);
assert.equal(blocked.ok, false);
assert.equal(blocked.reason, 'recente');
assert.equal(blocked.waitDays, 12);
const old = { ...ctx, lastContact: new Map([['3', now - 16 * day]]) };
assert.equal(AB.contactEligibility({ id: '3', consent_status: 'autorizado' }, old).ok, true);

// aquecimento: negócio novo teto 10; maduro usa o configurado
const novo = AB.effectiveLimits({ dailyLimit: 50 }, { created_at: iso(now - day) }, [], [], now);
assert.equal(novo.dailyLimit, 10);
const sends150 = Array.from({ length: 150 }, (_, i) => ({ id: 's' + i, contact_id: 'c' + i, status: 'enviado', sent_at: iso(now - 20 * day) }));
const maduro = AB.effectiveLimits({ dailyLimit: 50 }, { created_at: iso(now - 60 * day) }, sends150, [], now);
assert.equal(maduro.dailyLimit, 50);
assert.equal(maduro.batchLimit, 10);

// limite diário: enviados hoje + pendentes reservam vaga; atingiu, pausa
const todaySends = [
  ...Array.from({ length: 8 }, (_, i) => ({ id: 't' + i, contact_id: 'x' + i, status: 'enviado', sent_at: iso(now) })),
  { id: 'p1', contact_id: 'y1', status: 'pendente', created_at: iso(now) },
  { id: 'p2', contact_id: 'y2', status: 'pendente', created_at: iso(now) },
];
const usage = AB.dailyUsage(todaySends, now);
assert.equal(usage.sentToday, 8);
assert.equal(usage.reserved, 10);
const allowance = AB.queueAllowance(novo, usage, { paused: false });
assert.equal(allowance.allowed, 0);
assert.equal(allowance.paused, true);
assert.match(allowance.message, /proteger seu número/);

// pausa de segurança: 3 SAIR, taxa >2% e 3 negativas seguidas
const repliesSair = [1, 2, 3].map((i) => ({ intent: 'sair', created_at: iso(now - i * 1000) }));
assert.equal(AB.safetyPause(repliesSair, [], {}).paused, true);
const repliesRate = [
  { intent: 'sair', created_at: iso(now) },
  ...Array.from({ length: 24 }, (_, i) => ({ intent: 'quer_agendar', created_at: iso(now - (i + 1) * 1000) })),
];
assert.equal(AB.safetyPause(repliesRate, [], {}).paused, true);
const repliesStreak = ['nao_agora', 'motivo', 'nao_agora'].map((intent, i) => ({ intent, created_at: iso(now - i * 1000) }));
assert.equal(AB.safetyPause(repliesStreak, [], {}).paused, true);
const repliesOk = [{ intent: 'quer_agendar', created_at: iso(now) }, { intent: 'preco', created_at: iso(now - 1000) }];
assert.equal(AB.safetyPause(repliesOk, [], {}).paused, false);
// revisão confirmada zera a conta antiga
assert.equal(AB.safetyPause(repliesSair, [], { acknowledgedAt: iso(now + 1000) }).paused, false);

// negativas antigas (100 dias) não pausam para sempre
const repliesOld = ['nao_agora', 'motivo', 'sair'].map((intent, i) => ({ intent, created_at: iso(now - (100 + i) * day) }));
assert.equal(AB.safetyPause(repliesOld, [], { now }).paused, false);
const repliesOldSair = [0, 1, 2].map((i) => ({ intent: 'sair', created_at: iso(now - (40 + i) * day) }));
assert.equal(AB.safetyPause(repliesOldSair, [], { now }).paused, false);

console.log('anti-ban: todos os testes passaram');
