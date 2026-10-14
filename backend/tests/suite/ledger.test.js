import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

let t;
let ravi;
let lakshmi;
let hotel;
let onion;
before(async () => {
  t = await startTestApp();
  ravi = await t.login('ravi@agriloop.demo');
  lakshmi = await t.login('lakshmi@agriloop.demo');
  hotel = await t.login('buyer.hotel@agriloop.demo');
  const crops = (await t.api('GET', '/crops', ravi)).data;
  onion = crops.find((c) => c.name === 'Onion');
});
after(async () => { await t.stop(); });

const day = (offset) => new Date(Date.now() + offset * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

test('only farmers and FPOs have a ledger', async () => {
  assert.equal((await t.api('GET', '/ledger/seasons', hotel)).status, 403);
  assert.equal((await t.api('GET', '/ledger/seasons', null)).status, 401);
});

test('the seeded season adds up costs, and money AgriLoop already paid counts as income without being typed in', async () => {
  const seasons = (await t.api('GET', '/ledger/seasons', ravi)).data;
  const s = seasons.find((x) => x.crop.name === 'Tomato');
  assert.equal(s.totals.cost, 25300);
  assert.equal(s.costByCategory.LABOUR, 9000);
  assert.ok(s.agriloopIncome.length >= 1, 'a paid procurement lot is included');
  assert.ok(s.agriloopIncome.every((i) => i.source === 'PROCUREMENT' || i.source === 'ORDER'));
  assert.equal(s.totals.income, s.totals.incomeFromAgriloop, 'nothing typed in yet');
  assert.equal(s.totals.profit, Math.round((s.totals.income - 25300) * 100) / 100);
  assert.equal(s.totals.profitPerAcre, Math.round((s.totals.profit / 2) * 100) / 100);
});

test('other people cannot see or change your seasons', async () => {
  const mine = (await t.api('GET', '/ledger/seasons', ravi)).data[0];
  assert.equal((await t.api('GET', '/ledger/seasons', lakshmi)).data.length, 0);
  assert.equal((await t.api('POST', `/ledger/seasons/${mine.id}/entries`, lakshmi, { kind: 'EXPENSE', category: 'SEED', amount: 5 })).status, 404);
  assert.equal((await t.api('DELETE', `/ledger/seasons/${mine.id}`, lakshmi)).status, 404);
  assert.equal((await t.api('POST', `/ledger/seasons/${mine.id}/close`, lakshmi, {})).status, 404);
});

test('season and entry validation', async () => {
  const body = { cropId: onion.id, acres: 1.5, startDate: day(-10) };
  assert.equal((await t.api('POST', '/ledger/seasons', ravi, { ...body, acres: 0 })).status, 400);
  assert.equal((await t.api('POST', '/ledger/seasons', ravi, { ...body, startDate: day(90) })).status, 400);
  assert.equal((await t.api('POST', '/ledger/seasons', ravi, { ...body, cropId: 'nope' })).status, 400);
  const created = await t.api('POST', '/ledger/seasons', ravi, body);
  assert.equal(created.status, 201);
  const add = (b) => t.api('POST', `/ledger/seasons/${created.data.id}/entries`, ravi, b);

  assert.equal((await add({ kind: 'EXPENSE', category: 'SALE', amount: 10 })).status, 400, 'category must match the type');
  assert.equal((await add({ kind: 'EXPENSE', category: 'SEED', amount: -5 })).status, 400);
  assert.equal((await add({ kind: 'EXPENSE', category: 'SEED', amount: 10, date: day(5) })).status, 400, 'no future dates');
  assert.equal((await add({ kind: 'EXPENSE', category: 'SEED', amount: 10, kg: 5 })).status, 400, 'weight is for sales');
  assert.equal((await add({ kind: 'GIFT', category: 'SEED', amount: 10 })).status, 400);
});

test('manual entries: profit, price per kg and cost per kg come only from what was entered', async () => {
  const season = (await t.api('POST', '/ledger/seasons', ravi, { cropId: onion.id, acres: 2, startDate: day(-30) })).data;
  const add = (b) => t.api('POST', `/ledger/seasons/${season.id}/entries`, ravi, b);
  assert.equal((await add({ kind: 'EXPENSE', category: 'SEED', amount: 4000, date: day(-29) })).status, 201);
  assert.equal((await add({ kind: 'EXPENSE', category: 'LABOUR', amount: 6000, date: day(-20), note: 'Weeding' })).status, 201);
  let r = (await t.api('GET', '/ledger/seasons', ravi)).data.find((s) => s.id === season.id);
  assert.equal(r.totals.cost, 10000);
  assert.equal(r.totals.income, 0);
  assert.equal(r.totals.profit, -10000);
  assert.equal(r.totals.realisedPricePerKg, null, 'no sales, so no price per kg');

  const sale = await add({ kind: 'INCOME', category: 'SALE', amount: 30000, kg: 1500, date: day(-2) });
  assert.equal(sale.status, 201);
  r = sale.data.season;
  assert.equal(r.totals.profit, 20000);
  assert.equal(r.totals.profitPerAcre, 10000);
  assert.equal(r.totals.realisedPricePerKg, 20);
  assert.equal(r.totals.costPerKgSold, 6.67);

  const entry = r.entries.find((e) => e.category === 'LABOUR');
  const after = await t.api('DELETE', `/ledger/seasons/${season.id}/entries/${entry.id}`, ravi);
  assert.equal(after.data.season.totals.cost, 4000);
  assert.equal((await t.api('DELETE', `/ledger/seasons/${season.id}/entries/${entry.id}`, ravi)).status, 404);
});

test('closing a season freezes it; deleting removes it and its entries', async () => {
  const season = (await t.api('POST', '/ledger/seasons', ravi, { cropId: onion.id, acres: 1, startDate: day(-5) })).data;
  assert.equal((await t.api('POST', `/ledger/seasons/${season.id}/close`, ravi, { endDate: day(-9) })).status, 400, 'end before start');
  const closed = await t.api('POST', `/ledger/seasons/${season.id}/close`, ravi, {});
  assert.equal(closed.data.status, 'CLOSED');
  assert.equal((await t.api('POST', `/ledger/seasons/${season.id}/close`, ravi, {})).status, 409);
  assert.equal((await t.api('POST', `/ledger/seasons/${season.id}/entries`, ravi, { kind: 'EXPENSE', category: 'SEED', amount: 10 })).status, 409);
  assert.equal((await t.api('DELETE', `/ledger/seasons/${season.id}`, ravi)).status, 200);
  assert.ok(!(await t.api('GET', '/ledger/seasons', ravi)).data.some((s) => s.id === season.id));
});
