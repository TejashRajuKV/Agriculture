import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

let t;
let fpo;
let ravi;
let lakshmi;
let outsider;
let hotel;
let retail;
let tomato;
before(async () => {
  t = await startTestApp();
  fpo = await t.login('fpo.mandya@agriloop.demo');
  ravi = await t.login('ravi@agriloop.demo');
  lakshmi = await t.login('lakshmi@agriloop.demo');
  outsider = await t.login('harpreet@agriloop.demo'); // a farmer of another FPO
  hotel = await t.login('buyer.hotel@agriloop.demo');
  retail = await t.login('buyer.retail@agriloop.demo');
  tomato = (await t.api('GET', '/crops', fpo)).data.find((c) => c.name === 'Tomato');
});
after(async () => { await t.stop(); });

const me = async (token) => (await t.api('GET', '/auth/me', token)).data.user;
const members = async () => (await t.api('GET', '/fpo/overview', fpo)).data.members;

// buyer orders, FPO ships, buyer confirms: the order is delivered and paid
const sell = async (buyer, listingId, quantity) => {
  const o = (await t.api('POST', '/orders', buyer, { listingId, quantity, deliveryAddress: 'Hotel Annapoorna, 12 MG Road, Bengaluru' })).data;
  for (const status of ['CONFIRMED', 'PROCESSING', 'READY_FOR_PICKUP', 'PICKED_UP', 'IN_TRANSIT']) assert.equal((await t.api('PATCH', `/orders/${o.id}/status`, fpo, { status })).status, 200);
  assert.equal((await t.api('PATCH', `/orders/${o.id}/status`, buyer, { status: 'DELIVERED' })).status, 200);
  return o;
};

test('only the FPO administrator manages lots; the seeded draft is visible', async () => {
  assert.equal((await t.api('GET', '/fpo/lots', ravi)).status, 403);
  assert.equal((await t.api('POST', '/fpo/lots', ravi, { cropId: tomato.id })).status, 403);
  const lots = (await t.api('GET', '/fpo/lots', fpo)).data;
  const seeded = lots.find((l) => l.status === 'DRAFT' && l.contributions.length === 2);
  assert.ok(seeded);
  assert.equal(seeded.totalKg, 500);
  assert.equal(seeded.grade, 'A', 'the grade with most kilograms');
  assert.equal(seeded.contributions.find((c) => c.name === 'Ravi Kumar').sharePercent, 60);
});

test('contributions: members only, valid weights, one line each, locked after listing', async () => {
  const lot = (await t.api('POST', '/fpo/lots', fpo, { cropId: tomato.id })).data;
  const add = (b) => t.api('POST', `/fpo/lots/${lot.id}/contributions`, fpo, b);
  const ravId = (await members()).find((m) => m.name === 'Ravi Kumar').id;
  const lakId = (await members()).find((m) => m.name === 'Lakshmi Devi').id;
  const outId = (await t.api('GET', '/auth/me', outsider)).data.user.id;

  assert.equal((await add({ farmerId: outId, kg: 100 })).status, 400, 'not a member');
  assert.equal((await add({ farmerId: ravId, kg: 0 })).status, 400);
  assert.equal((await add({ farmerId: ravId, kg: 100, grade: 'Z' })).status, 400);
  assert.equal((await add({ farmerId: ravId, kg: 100, grade: 'A' })).status, 200);
  const again = await add({ farmerId: ravId, kg: 250, grade: 'A' });
  assert.equal(again.data.contributions.length, 1, 'adding again replaces the line');
  assert.equal(again.data.totalKg, 250);
  assert.equal((await add({ farmerId: lakId, kg: 150, grade: 'B' })).data.totalKg, 400);
  assert.equal((await t.api('POST', `/fpo/lots/${lot.id}/list`, lakshmi, { pricePerKg: 20 })).status, 403);
  assert.equal((await t.api('DELETE', `/fpo/lots/${lot.id}/contributions/${lakId}`, fpo)).data.totalKg, 250);
  assert.equal((await t.api('POST', `/fpo/lots/${lot.id}/list`, fpo, { pricePerKg: 0 })).status, 400);
  assert.equal((await t.api('POST', `/fpo/lots/${lot.id}/cancel`, fpo)).data.status, 'CANCELLED');

  const empty = (await t.api('POST', '/fpo/lots', fpo, { cropId: tomato.id })).data;
  assert.equal((await t.api('POST', `/fpo/lots/${empty.id}/list`, fpo, { pricePerKg: 20 })).status, 400, 'nothing pooled yet');
});

test('selling and settling: one listing, buyers pay, members are paid per kilogram, fee kept, nothing paid twice', async () => {
  const lot = (await t.api('POST', '/fpo/lots', fpo, { cropId: tomato.id })).data;
  const ravId = (await members()).find((m) => m.name === 'Ravi Kumar').id;
  const lakId = (await members()).find((m) => m.name === 'Lakshmi Devi').id;
  await t.api('POST', `/fpo/lots/${lot.id}/contributions`, fpo, { farmerId: ravId, kg: 300, grade: 'A' });
  await t.api('POST', `/fpo/lots/${lot.id}/contributions`, fpo, { farmerId: lakId, kg: 200, grade: 'B' });

  const listed = await t.api('POST', `/fpo/lots/${lot.id}/list`, fpo, { pricePerKg: 20, minOrderKg: 50 });
  assert.equal(listed.status, 200);
  assert.equal(listed.data.status, 'LISTED');
  assert.equal((await t.api('POST', `/fpo/lots/${lot.id}/list`, fpo, { pricePerKg: 20 })).status, 409, 'cannot list twice');
  assert.equal((await t.api('POST', `/fpo/lots/${lot.id}/contributions`, fpo, { farmerId: ravId, kg: 10 })).status, 409, 'locked');

  // it is a normal FPO listing of 500 kg
  const listing = (await t.api('GET', `/marketplace/listings/${listed.data.listingId}`, hotel)).data;
  assert.equal(listing.quantityAvailable, 500);
  assert.equal(listing.seller.type, 'FPO');
  assert.equal(listing.pricePerUnit, 20);

  // nothing paid yet, nothing to settle
  assert.equal((await t.api('POST', `/fpo/lots/${lot.id}/settle`, fpo, {})).status, 409);

  // buyers take 400 kg: 8,000 rupees arrive in the FPO wallet
  const walletBefore = { fpo: (await me(fpo)).walletBalance, ravi: (await me(ravi)).walletBalance, lak: (await me(lakshmi)).walletBalance };
  await sell(hotel, listed.data.listingId, 250);
  await sell(retail, listed.data.listingId, 150);
  const mid = (await t.api('GET', '/fpo/lots', fpo)).data.find((l) => l.id === lot.id);
  assert.equal(mid.soldKg, 400);
  assert.equal(mid.received, 8000);
  assert.equal(mid.waitingToPay, 8000);
  assert.equal((await me(fpo)).walletBalance, walletBefore.fpo + 8000);

  // fee limits and wallet rules
  assert.equal((await t.api('POST', `/fpo/lots/${lot.id}/settle`, fpo, { feePercent: 50 })).status, 400, 'fee is capped');
  assert.equal((await t.api('POST', `/fpo/lots/${lot.id}/settle`, ravi, {})).status, 403);

  const s1 = await t.api('POST', `/fpo/lots/${lot.id}/settle`, fpo, { feePercent: 5 });
  assert.equal(s1.status, 200, JSON.stringify(s1.data));
  assert.equal(s1.data.feeKept, 400);
  assert.equal(s1.data.paidOut, 7600);
  const payouts = s1.data.lot.payouts.filter((p) => p.round === 1);
  assert.equal(payouts.find((p) => p.name === 'Ravi Kumar').amount, 4560, '60% of 7,600');
  assert.equal(payouts.find((p) => p.name === 'Lakshmi Devi').amount, 3040, '40% of 7,600');
  assert.equal(Math.round(payouts.reduce((s, p) => s + p.amount, 0) * 100) / 100, 7600, 'shares add up exactly');
  assert.equal((await me(ravi)).walletBalance, walletBefore.ravi + 4560);
  assert.equal((await me(lakshmi)).walletBalance, walletBefore.lak + 3040);
  assert.equal((await me(fpo)).walletBalance, walletBefore.fpo + 400, 'the FPO keeps only its fee');

  assert.equal((await t.api('POST', `/fpo/lots/${lot.id}/settle`, fpo, { feePercent: 5 })).status, 409, 'not paid twice');

  // a later order is settled on its own, with no fee this time
  await sell(hotel, listed.data.listingId, 100);
  const s2 = await t.api('POST', `/fpo/lots/${lot.id}/settle`, fpo, {});
  assert.equal(s2.data.paidOut, 2000);
  assert.equal(s2.data.lot.rounds, 2);
  assert.equal((await me(ravi)).walletBalance, walletBefore.ravi + 4560 + 1200);

  // a member sees only their own line, never the other members' money
  const mine = (await t.api('GET', '/fpo/my-lots', ravi)).data.find((l) => l.id === lot.id);
  assert.equal(mine.mine.kg, 300);
  assert.equal(mine.mine.paid, 5760);
  assert.equal(JSON.stringify(mine).includes('Lakshmi'), false);
  assert.equal((await t.api('GET', '/fpo/my-lots', outsider)).data.some((l) => l.id === lot.id), false);

  // a lot with paid orders cannot simply be cancelled
  assert.equal((await t.api('POST', `/fpo/lots/${lot.id}/cancel`, fpo)).status, 409);
});

test('a payout shows up as income in the member\'s farm notebook', async () => {
  const seasons = (await t.api('GET', '/ledger/seasons', ravi)).data;
  const tomatoSeason = seasons.find((s) => s.crop.name === 'Tomato');
  assert.ok(tomatoSeason.agriloopIncome.some((i) => i.source === 'FPO'), 'FPO payout counted automatically');
  assert.equal(tomatoSeason.agriloopIncome.filter((i) => i.source === 'FPO').reduce((s, i) => s + i.amount, 0), 5760);
});
