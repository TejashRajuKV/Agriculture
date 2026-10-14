import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

let t;
let ravi;
let lakshmi;
let hotel;
let retail;
let tomato;
let onion;
before(async () => {
  t = await startTestApp();
  ravi = await t.login('ravi@agriloop.demo');
  lakshmi = await t.login('lakshmi@agriloop.demo');
  hotel = await t.login('buyer.hotel@agriloop.demo');
  retail = await t.login('buyer.retail@agriloop.demo');
  const crops = (await t.api('GET', '/crops', ravi)).data;
  tomato = crops.find((c) => c.name === 'Tomato');
  onion = crops.find((c) => c.name === 'Onion');
});
after(async () => { await t.stop(); });

const day = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const request = (token, over = {}) => t.api('POST', '/wanted', token, { cropId: tomato.id, quantityKg: 500, maxPricePerKg: 30, neededBy: day(7), deliveryAddress: 'Hotel Annapoorna, 12 MG Road, Bengaluru', ...over });
const listing = async (token, over = {}) => (await t.api('POST', '/marketplace/listings', token, { cropId: tomato.id, quantity: 400, pricePerUnit: 25, minOrderQuantity: 20, qualityGrade: 'A', ...over })).data;

test('seeded requests are visible to sellers', async () => {
  const open = (await t.api('GET', '/wanted', ravi)).data;
  assert.ok(open.length >= 2);
  assert.ok(open.every((w) => w.status === 'OPEN' && w.offers.length === 0));
  assert.ok(open.some((w) => w.crop.name === 'Tomato'));
});

test('only buyers post requests, with sensible dates and amounts', async () => {
  assert.equal((await request(ravi)).status, 403);
  assert.equal((await request(hotel, { quantityKg: 0 })).status, 400);
  assert.equal((await request(hotel, { neededBy: '2020-01-01' })).status, 400);
  assert.equal((await request(hotel, { neededBy: day(400) })).status, 400);
  assert.equal((await request(hotel, { deliveryAddress: 'x' })).status, 400);
  const ok = await request(hotel);
  assert.equal(ok.status, 201);
  assert.equal(ok.data.remainingKg, 500);
  assert.equal(ok.data.mine, true);
});

test('offers: own active listing of the same crop, within the price ceiling and stock; one offer each', async () => {
  const w = (await request(hotel, { quantityKg: 300, maxPricePerKg: 28 })).data;
  const mine = await listing(ravi);
  const wrongCrop = await listing(ravi, { cropId: onion.id });
  const pricey = await listing(ravi, { pricePerUnit: 40 });
  const offer = (token, body) => t.api('POST', `/wanted/${w.id}/offers`, token, body);

  assert.equal((await offer(hotel, { listingId: mine.id, quantityKg: 100 })).status, 403, 'buyers cannot offer');
  assert.equal((await offer(lakshmi, { listingId: mine.id, quantityKg: 100 })).status, 404, "not someone else's listing");
  assert.equal((await offer(ravi, { listingId: wrongCrop.id, quantityKg: 100 })).status, 400);
  assert.equal((await offer(ravi, { listingId: pricey.id, quantityKg: 100 })).status, 400, 'above the buyer ceiling');
  assert.equal((await offer(ravi, { listingId: mine.id, quantityKg: 1000 })).status, 400, 'more than is wanted');
  assert.equal((await offer(ravi, { listingId: mine.id, quantityKg: 10 })).status, 400, 'below the listing minimum');
  const ok = await offer(ravi, { listingId: mine.id, quantityKg: 100, message: 'Fresh this morning' });
  assert.equal(ok.status, 201);
  assert.equal(ok.data.offers.length, 1);
  assert.equal(ok.data.offers[0].pricePerKg, 25);
  assert.equal((await offer(ravi, { listingId: mine.id, quantityKg: 50 })).status, 409, 'one open offer per seller');

  // privacy: the buyer sees all offers, another seller sees none, another buyer sees none
  assert.equal((await t.api('GET', '/wanted?mine=true', hotel)).data.find((x) => x.id === w.id).offers.length, 1);
  assert.equal((await t.api('GET', '/wanted', lakshmi)).data.find((x) => x.id === w.id).offers.length, 0);
  assert.equal((await t.api('GET', '/wanted', retail)).data.find((x) => x.id === w.id).offers.length, 0);

  // withdraw, then offer again
  assert.equal((await t.api('DELETE', `/wanted/${w.id}/offers/mine`, ravi)).status, 200);
  assert.equal((await t.api('DELETE', `/wanted/${w.id}/offers/mine`, ravi)).status, 404);
  assert.equal((await offer(ravi, { listingId: mine.id, quantityKg: 100 })).status, 201);
});

test('accepting an offer places a real order, takes stock, and fulfils the request when nothing is left to buy', async () => {
  const w = (await request(hotel, { quantityKg: 200 })).data;
  const l = await listing(ravi, { quantity: 300 });
  const o = (await t.api('POST', `/wanted/${w.id}/offers`, ravi, { listingId: l.id, quantityKg: 200 })).data.offers[0];

  assert.equal((await t.api('POST', `/wanted/${w.id}/offers/${o.id}/accept`, retail)).status, 403, 'only the requesting buyer');
  assert.equal((await t.api('POST', `/wanted/${w.id}/offers/${o.id}/accept`, ravi)).status, 403);
  const accepted = await t.api('POST', `/wanted/${w.id}/offers/${o.id}/accept`, hotel);
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data));
  assert.equal(accepted.data.request.status, 'FULFILLED');
  assert.equal(accepted.data.request.remainingKg, 0);
  assert.equal(accepted.data.order.quantity, 200);
  assert.equal(accepted.data.order.seller.name, 'Ravi Kumar');
  assert.match(accepted.data.order.orderNumber, /^OD-/);
  assert.equal((await t.api('GET', `/marketplace/listings/${l.id}`, ravi)).data.quantityAvailable, 100, 'stock reduced by the order');
  assert.equal((await t.api('POST', `/wanted/${w.id}/offers/${o.id}/accept`, hotel)).status, 409, 'cannot accept twice');
  assert.ok((await t.api('GET', '/orders?as=buyer', hotel)).data.some((x) => x.id === accepted.data.order.id));
});

test('a partly filled request stays open; offers larger than what is left cannot be accepted', async () => {
  const w = (await request(hotel, { quantityKg: 300 })).data;
  const a = await listing(ravi, { quantity: 400 });
  const b = await listing(lakshmi, { quantity: 400 });
  const oa = (await t.api('POST', `/wanted/${w.id}/offers`, ravi, { listingId: a.id, quantityKg: 200 })).data.offers[0];
  const ob = (await t.api('POST', `/wanted/${w.id}/offers`, lakshmi, { listingId: b.id, quantityKg: 250 })).data.offers[0];

  const first = await t.api('POST', `/wanted/${w.id}/offers/${oa.id}/accept`, hotel);
  assert.equal(first.data.request.status, 'OPEN');
  assert.equal(first.data.request.remainingKg, 100);
  const second = await t.api('POST', `/wanted/${w.id}/offers/${ob.id}/accept`, hotel);
  assert.equal(second.status, 409, 'only 100 kg still needed');
  assert.equal((await t.api('POST', `/wanted/${w.id}/offers/${ob.id}/reject`, hotel)).status, 200);
  assert.equal((await t.api('POST', `/wanted/${w.id}/offers/${ob.id}/reject`, hotel)).status, 409);
});

test('a failed order puts the request back as it was', async () => {
  const w = (await request(hotel, { quantityKg: 100 })).data;
  const l = await listing(ravi, { quantity: 150 });
  const o = (await t.api('POST', `/wanted/${w.id}/offers`, ravi, { listingId: l.id, quantityKg: 100 })).data.offers[0];
  // the seller sells the stock elsewhere before the buyer accepts
  assert.equal((await t.api('POST', '/orders', retail, { listingId: l.id, quantity: 120, deliveryAddress: 'FreshMart DC, Mysuru' })).status, 201);
  const r = await t.api('POST', `/wanted/${w.id}/offers/${o.id}/accept`, hotel);
  assert.equal(r.status, 409);
  const after = (await t.api('GET', '/wanted?mine=true', hotel)).data.find((x) => x.id === w.id);
  assert.equal(after.remainingKg, 100, 'nothing was reserved');
  assert.equal(after.offers[0].status, 'PENDING', 'the offer is still there');
});

test('the buyer can close a request; sellers cannot, and no new offers after that', async () => {
  const w = (await request(hotel)).data;
  assert.equal((await t.api('POST', `/wanted/${w.id}/cancel`, ravi)).status, 403);
  const l = await listing(ravi);
  assert.equal((await t.api('POST', `/wanted/${w.id}/cancel`, hotel)).data.status, 'CANCELLED');
  assert.equal((await t.api('POST', `/wanted/${w.id}/cancel`, hotel)).status, 409);
  assert.equal((await t.api('POST', `/wanted/${w.id}/offers`, ravi, { listingId: l.id, quantityKg: 50 })).status, 409);
  assert.ok(!(await t.api('GET', '/wanted', ravi)).data.some((x) => x.id === w.id), 'closed requests leave the board');
});

test('sellers with that crop listed are told about a new request', async () => {
  await listing(lakshmi);
  await request(hotel, { quantityKg: 640 });
  // notifications are sent in the background, so give them a moment
  let found = false;
  for (let i = 0; i < 20 && !found; i++) {
    const text = JSON.stringify((await t.api('GET', '/notifications', lakshmi)).data);
    found = text.includes('Buyer wants Tomato') && text.includes('640 kg');
    if (!found) await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(found, 'a seller with a Tomato listing is told');
});
