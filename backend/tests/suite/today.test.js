import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

let t;
let ravi;
let lakshmi;
let harpreet;
let hotel;
let tomato;
before(async () => {
  t = await startTestApp();
  ravi = await t.login('ravi@agriloop.demo');
  lakshmi = await t.login('lakshmi@agriloop.demo');
  harpreet = await t.login('harpreet@agriloop.demo');
  hotel = await t.login('buyer.hotel@agriloop.demo');
  tomato = (await t.api('GET', '/crops', ravi)).data.find((c) => c.name === 'Tomato');
});
after(async () => { await t.stop(); });

const today = async (token) => (await t.api('GET', '/dashboard/today', token)).data;
const titles = (d) => d.items.map((i) => i.title).join(' | ');
const day = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

test('only farmers and FPOs get a Today list', async () => {
  assert.equal((await t.api('GET', '/dashboard/today', hotel)).status, 403);
  assert.equal((await t.api('GET', '/dashboard/today', null)).status, 401);
});

test('a failed payment is the first thing a farmer sees, with what to do about it', async () => {
  const d = await today(harpreet);
  assert.equal(d.items[0].severity, 'HIGH');
  assert.match(d.items[0].title, /held up/);
  assert.match(d.items[0].detail, /bank|account|centre/i);
  assert.equal(d.items[0].tab, 'procurement');
});

test('machine requests waiting for an owner show up for the owner only', async () => {
  assert.match(titles(await today(lakshmi)), /machine rental request/);
  assert.doesNotMatch(titles(await today(harpreet)), /machine rental request/);
});

test('upcoming slot, due reminder, buyer request for a listed crop and a new order each appear', async () => {
  // a slot tomorrow
  const centers = (await t.api('GET', '/procurement-centers', ravi)).data;
  const mandya = centers.find((c) => c.code === 'M01');
  const day5 = new Date(Date.now() + 6 * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const slot = (await t.api('GET', `/procurement-centers/${mandya.id}/slots?date=${day5}`, ravi)).data.slots.find((s) => s.available);
  const booked = await t.api('POST', '/procurement/bookings', ravi, { slotId: slot.id, cropId: mandya.crops.find((c) => c.name === 'Tomato').id, estimatedQuantity: 300 });
  assert.equal(booked.status, 201);
  // a reminder two days out
  assert.equal((await t.api('POST', '/schemes/reminders', ravi, { schemeId: 'kcc', remindOn: day(2), note: 'Visit the bank' })).status, 201);
  // a tomato listing, which the seeded hotel request matches
  const listing = (await t.api('POST', '/marketplace/listings', ravi, { cropId: tomato.id, quantity: 400, pricePerUnit: 24, minOrderQuantity: 20 })).data;
  const before = await today(ravi);
  assert.match(titles(before), /buyer request/);
  assert.match(titles(before), /Slot /);
  assert.match(titles(before), /KCC|Kisan Credit Card|reminder/i);
  // then an order arrives
  assert.equal((await t.api('POST', '/orders', hotel, { listingId: listing.id, quantity: 50, deliveryAddress: 'Hotel Annapoorna, Bengaluru' })).status, 201);
  const after = await today(ravi);
  assert.match(after.items[0].title, /new order/);
  assert.equal(after.items[0].severity, 'HIGH');
  // once Ravi has offered on the buyer request, it stops nagging about it
  const wanted = (await t.api('GET', '/wanted', ravi)).data.find((w) => w.crop.name === 'Tomato');
  assert.equal((await t.api('POST', `/wanted/${wanted.id}/offers`, ravi, { listingId: listing.id, quantityKg: 100 })).status, 201);
  assert.doesNotMatch(titles(await today(ravi)), /buyer request/);
});

test('items are ordered by urgency and capped', async () => {
  const d = await today(ravi);
  const rank = { HIGH: 0, MEDIUM: 1, INFO: 2 };
  assert.deepEqual(d.items.map((i) => rank[i.severity]), [...d.items.map((i) => rank[i.severity])].sort());
  assert.ok(d.items.length <= 8);
  assert.ok(d.total >= d.items.length);
});
