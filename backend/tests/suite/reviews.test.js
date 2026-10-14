import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

let t;
let ravi;
let hotel;
let retail;
let tomato;
before(async () => {
  t = await startTestApp();
  ravi = await t.login('ravi@agriloop.demo');
  hotel = await t.login('buyer.hotel@agriloop.demo');
  retail = await t.login('buyer.retail@agriloop.demo');
  tomato = (await t.api('GET', '/crops', ravi)).data.find((c) => c.name === 'Tomato');
});
after(async () => { await t.stop(); });

// An order from a fresh listing, moved by the seller up to just before delivery
const order = async (buyer, { deliver = false } = {}) => {
  const listing = (await t.api('POST', '/marketplace/listings', ravi, { cropId: tomato.id, quantity: 300, pricePerUnit: 20, minOrderQuantity: 10 })).data;
  const o = (await t.api('POST', '/orders', buyer, { listingId: listing.id, quantity: 50, deliveryAddress: 'Hotel Annapoorna, 12 MG Road, Bengaluru' })).data;
  for (const status of ['CONFIRMED', 'PROCESSING', 'READY_FOR_PICKUP', 'PICKED_UP', 'IN_TRANSIT']) assert.equal((await t.api('PATCH', `/orders/${o.id}/status`, ravi, { status })).status, 200);
  if (deliver) assert.equal((await t.api('PATCH', `/orders/${o.id}/status`, buyer, { status: 'DELIVERED' })).status, 200);
  return { listing, order: o };
};

test('only the buyer of a delivered and paid order can review it, and only once', async () => {
  const { order: o } = await order(hotel);
  const review = (token, body) => t.api('POST', `/orders/${o.id}/review`, token, body);

  assert.equal((await review(hotel, { rating: 5 })).status, 409, 'not delivered yet');
  assert.equal((await t.api('GET', `/orders/${o.id}`, hotel)).data.canReview, false);

  assert.equal((await t.api('PATCH', `/orders/${o.id}/status`, hotel, { status: 'DELIVERED' })).status, 200);
  assert.equal((await t.api('GET', `/orders/${o.id}`, hotel)).data.canReview, true);
  assert.equal((await t.api('GET', `/orders/${o.id}`, ravi)).data.canReview, false, 'the seller cannot review');

  assert.equal((await review(ravi, { rating: 5 })).status, 403, 'sellers cannot rate themselves');
  assert.equal((await review(retail, { rating: 1 })).status, 404, "another buyer's order");
  for (const bad of [0, 6, 2.5, 'great', undefined]) assert.equal((await review(hotel, { rating: bad })).status, 400, `rating ${bad}`);
  assert.equal((await review(hotel, { rating: 4, comment: 'x'.repeat(300) })).status, 400, 'comment too long');

  const ok = await review(hotel, { rating: 4, comment: 'Fresh and on time' });
  assert.equal(ok.status, 201);
  assert.equal(ok.data.rating, 4);
  assert.equal((await review(hotel, { rating: 5 })).status, 409, 'once per order');

  const after = (await t.api('GET', `/orders/${o.id}`, hotel)).data;
  assert.equal(after.canReview, false);
  assert.deepEqual(after.review, { rating: 4, comment: 'Fresh and on time' });
});

test('seller average appears on listings and the public page; reviews show first names only', async () => {
  const before = (await t.api('GET', '/marketplace/listings?mine=true', ravi)).data[0].seller.rating;
  const a = await order(hotel, { deliver: true });
  const b = await order(retail, { deliver: true });
  await t.api('POST', `/orders/${a.order.id}/review`, hotel, { rating: 5, comment: 'Great' });
  await t.api('POST', `/orders/${b.order.id}/review`, retail, { rating: 3 });

  const seller = (await t.api('GET', `/marketplace/listings/${a.listing.id}`, hotel)).data.seller;
  assert.ok(seller.rating.count >= 2);
  assert.ok(seller.rating.average >= 1 && seller.rating.average <= 5);
  assert.ok(seller.rating.count >= before.count + 2);

  const pub = await (await fetch(`${t.base}/public/listings/${a.listing.id}`)).json();
  assert.equal(pub.seller.rating.count, seller.rating.count);

  const sellerId = (await t.api('GET', `/marketplace/listings/${a.listing.id}`, hotel)).data.seller.id;
  const list = (await t.api('GET', `/marketplace/sellers/${sellerId}/reviews`, hotel)).data;
  assert.ok(list.reviews.length >= 2);
  const text = JSON.stringify(list);
  assert.ok(!text.includes('buyer.hotel@agriloop.demo') && !text.includes('Annapoorna'), 'no surnames or contact details');
  assert.equal((await t.api('GET', '/marketplace/sellers/bad/reviews', hotel)).status, 400);
});

test('a seller with no reviews shows no average, and the seller is told about a new rating', async () => {
  const lakshmi = await t.login('lakshmi@agriloop.demo');
  const l = (await t.api('POST', '/marketplace/listings', lakshmi, { cropId: tomato.id, quantity: 100, pricePerUnit: 22 })).data;
  const view = (await t.api('GET', `/marketplace/listings/${l.id}`, hotel)).data;
  assert.deepEqual(view.seller.rating, { average: null, count: 0 });

  const { order: o } = await order(hotel, { deliver: true });
  await t.api('POST', `/orders/${o.id}/review`, hotel, { rating: 2, comment: 'Late delivery' });
  let found = false;
  for (let i = 0; i < 20 && !found; i++) {
    found = JSON.stringify((await t.api('GET', '/notifications', ravi)).data).includes('New rating: 2 of 5');
    if (!found) await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(found, 'the seller gets a notification');
});

test('admins can hide and restore a review; the seller average and public list follow; every step is audited', async () => {
  const admin = await t.login('admin@agriloop.demo');
  const { listing, order: o } = await order(hotel, { deliver: true });
  await t.api('POST', `/orders/${o.id}/review`, hotel, { rating: 1, comment: 'Abusive words here' });
  const sellerId = (await t.api('GET', `/marketplace/listings/${listing.id}`, hotel)).data.seller.id;
  const avgBefore = (await t.api('GET', `/marketplace/sellers/${sellerId}/reviews`, hotel)).data;

  assert.equal((await t.api('GET', '/admin/reviews', hotel)).status, 403, 'buyers cannot moderate');
  assert.equal((await t.api('GET', '/admin/reviews', ravi)).status, 403, 'nor sellers');
  const low = (await t.api('GET', '/admin/reviews?maxRating=1', admin)).data;
  const mine = low.find((r) => r.comment === 'Abusive words here');
  assert.ok(mine, 'low ratings can be filtered');

  assert.equal((await t.api('POST', `/admin/reviews/${mine.id}/hide`, admin, { hidden: true })).status, 400, 'a reason is required');
  assert.equal((await t.api('POST', `/admin/reviews/${mine.id}/hide`, hotel, { hidden: true, reason: 'x' })).status, 403);
  assert.equal((await t.api('POST', `/admin/reviews/${mine.id}/hide`, admin, { hidden: true, reason: 'Abusive language' })).status, 200);

  const during = (await t.api('GET', `/marketplace/sellers/${sellerId}/reviews`, hotel)).data;
  assert.equal(during.count, avgBefore.count - 1, 'the hidden review stops counting');
  assert.ok(!JSON.stringify(during).includes('Abusive words here'), 'and is not listed');
  assert.equal((await t.api('GET', '/admin/reviews?hidden=true', admin)).data.find((r) => r.id === mine.id).hiddenReason, 'Abusive language');
  assert.equal((await t.api('GET', `/orders/${o.id}`, hotel)).data.review.rating, 1, 'the buyer still sees their own');

  assert.equal((await t.api('POST', `/admin/reviews/${mine.id}/hide`, admin, { hidden: false })).status, 200);
  assert.equal((await t.api('GET', `/marketplace/sellers/${sellerId}/reviews`, hotel)).data.count, avgBefore.count);

  const log = (await t.api('GET', '/admin/audit', admin)).data;
  assert.deepEqual(log.slice(0, 2).map((r) => r.action), ['REVIEW_RESTORED', 'REVIEW_HIDDEN']);
});
