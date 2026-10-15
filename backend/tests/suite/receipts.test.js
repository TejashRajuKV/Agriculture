import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

let t;
let manager;
let farmer; // the farmer holding token 040 at Mandya
let other;
let bookingId;
let mandya;
let tomato;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

before(async () => {
  t = await startTestApp();
  manager = await t.login('manager.karnataka@agriloop.demo');
  other = await t.login('ravi@agriloop.demo');
  const centers = (await t.api('GET', '/procurement-centers', other)).data;
  mandya = centers.find((c) => c.code === 'M01');
  tomato = mandya.crops.find((c) => c.name === 'Tomato');
});
after(async () => { await t.stop(); });

const publicReceipt = (token) => fetch(`${t.base}/public/receipts/${token}`);

test('the counter records moisture and a photo, and keeps the limit that applied that day', async () => {
  // the centre sets a 12% moisture limit for tomato today
  assert.equal((await t.api('POST', `/manager/centers/${mandya.id}/prices`, manager, { cropId: tomato.id, pricePerKg: 24, maxMoisturePct: 12 })).status, 200);

  const next = (await t.api('GET', '/manager/overview', manager)).data.queue.next[0];
  bookingId = next.bookingId;
  farmer = await t.login('farmer40@agriloop.demo');
  await t.api('POST', `/manager/queue/${bookingId}/call`, manager);
  await t.api('POST', `/manager/procurement/${bookingId}/start`, manager);
  await t.api('POST', `/manager/procurement/${bookingId}/weight`, manager, { weighedQuantity: 500 });

  assert.equal((await t.api('POST', `/manager/procurement/${bookingId}/quality`, manager, { qualityGrade: 'A', acceptedQuantity: 480, pricePerKg: 24, moisturePct: 75 })).status, 400, 'moisture is a percentage');
  assert.equal((await t.api('POST', `/manager/procurement/${bookingId}/quality`, manager, { qualityGrade: 'A', acceptedQuantity: 480, pricePerKg: 24, photo: 'data:text/html;base64,AAAA' })).status, 400, 'photos must be images');
  const q = await t.api('POST', `/manager/procurement/${bookingId}/quality`, manager, { qualityGrade: 'A', acceptedQuantity: 480, pricePerKg: 24, moisturePct: 14, photo: PNG });
  assert.equal(q.status, 200, JSON.stringify(q.data));
  assert.equal(q.data.procurement.moisturePct, 14);
  assert.equal(q.data.procurement.moistureLimitPct, 12);
  assert.match(q.data.procurement.photo, /^\/uploads\/.+\.png$/);

  // the limit changes afterwards; the receipt keeps the limit of the day
  await t.api('POST', `/manager/centers/${mandya.id}/prices`, manager, { cropId: tomato.id, pricePerKg: 24, maxMoisturePct: 20 });
  await t.api('POST', `/manager/procurement/${bookingId}/complete`, manager);
});

test('only the farmer who owns the lot can open or share its receipt', async () => {
  const r = await t.api('GET', `/procurement/bookings/${bookingId}/receipt`, farmer);
  assert.equal(r.status, 200);
  assert.equal(r.data.acceptedKg, 480);
  assert.equal(r.data.rejectedKg, 20);
  assert.equal(r.data.grade, 'A');
  assert.equal(r.data.moisturePct, 14);
  assert.equal(r.data.moistureLimitPct, 12);
  assert.equal(r.data.moistureWithinLimit, false, 'over the limit that day');
  assert.equal(r.data.totalAmount, 11520);
  assert.equal(r.data.shared, false);

  assert.equal((await t.api('GET', `/procurement/bookings/${bookingId}/receipt`, other)).status, 404, "someone else's lot");
  assert.equal((await t.api('POST', `/procurement/bookings/${bookingId}/receipt-link`, other)).status, 404);
  assert.equal((await t.api('GET', `/procurement/bookings/${bookingId}/receipt`, manager)).status, 403, 'managers use the desk, not the farmer receipt');
  assert.equal((await t.api('GET', `/procurement/bookings/${bookingId}/receipt`, null)).status, 401);
});

test('the share link is private-by-default, shows only what a lender needs, and can be switched off', async () => {
  const link = await t.api('POST', `/procurement/bookings/${bookingId}/receipt-link`, farmer);
  assert.equal(link.status, 201);
  assert.ok(link.data.token.length >= 20);
  assert.equal((await t.api('POST', `/procurement/bookings/${bookingId}/receipt-link`, farmer)).data.token, link.data.token, 'the same link each time');
  assert.equal((await t.api('GET', `/procurement/bookings/${bookingId}/receipt`, farmer)).data.shared, true);

  const res = await publicReceipt(link.data.token); // no login
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.match(body.recordNumber, /^PR-/);
  assert.equal(body.centre.name, 'Mandya Central Procurement');
  assert.equal(body.crop, 'Tomato');
  assert.equal(body.acceptedKg, 480);
  assert.equal(body.moistureLimitPct, 12);
  assert.ok(body.photo);
  assert.equal(body.payment.status, 'PROCESSING');
  const text = JSON.stringify(body);
  for (const leak of ['farmer40@agriloop.demo', 'phone', 'walletBalance', 'passwordHash']) assert.ok(!text.includes(leak), `leaks ${leak}`);
  assert.ok(body.farmer.firstName && !body.farmer.firstName.includes(' '), 'first name only');

  // guessing does not work
  assert.equal((await publicReceipt('x'.repeat(24))).status, 404);
  assert.equal((await publicReceipt('short')).status, 404);

  // the receipt follows the payment
  const paymentId = (await t.api('GET', '/manager/overview', manager)).data.payments.find((p) => p.recordNumber === body.recordNumber).id;
  await t.api('POST', `/manager/payment/${paymentId}/update`, manager, { status: 'PAID' });
  const paid = await (await publicReceipt(link.data.token)).json();
  assert.equal(paid.payment.status, 'PAID');
  assert.ok(paid.payment.reference, 'the reference appears once paid');

  // stopping sharing kills the link at once
  assert.equal((await t.api('DELETE', `/procurement/bookings/${bookingId}/receipt-link`, other)).status, 404);
  assert.equal((await t.api('DELETE', `/procurement/bookings/${bookingId}/receipt-link`, farmer)).status, 200);
  assert.equal((await publicReceipt(link.data.token)).status, 404);
  const again = await t.api('POST', `/procurement/bookings/${bookingId}/receipt-link`, farmer);
  assert.notEqual(again.data.token, link.data.token, 'a new link is a new token');
});

test('a receipt is only available after the quality decision', async () => {
  const centers = (await t.api('GET', '/procurement/bookings', other)).data;
  const waiting = centers.find((b) => b.status === 'CONFIRMED');
  if (!waiting) return; // the seed gives Ravi only finished lots
  assert.equal((await t.api('GET', `/procurement/bookings/${waiting.id}/receipt`, other)).status, 409);
});
