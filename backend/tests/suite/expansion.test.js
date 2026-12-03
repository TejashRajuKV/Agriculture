import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, tomorrow } from './helpers.js';
import { todayIST } from '../../utils/dates.js';
import { matchesDemand, netProceeds, toPricePerKg } from '../../services/harvestService.js';
import { seedExpansion } from '../../scripts/seedExpansion.js';

let app, farmer, other, buyer, fpo, admin, tomato;
before(async () => {
  app = await startTestApp();
  await seedExpansion();
  [farmer, other, buyer, fpo, admin] = await Promise.all(
    ['ravi', 'lakshmi', 'buyer.hotel', 'fpo.mandya', 'admin'].map((name) => app.login(`${name}@agriloop.demo`))
  );
  tomato = (await app.api('GET', '/crops', farmer)).data.find((crop) => crop.name === 'Tomato');
});
after(async () => { if (app) await app.stop(); });

test('sale maths converts units, distinguishes explicit zero from unknown, and uses exact district matching', () => {
  assert.equal(toPricePerKg(2400, 'quintal'), 24);
  assert.equal(toPricePerKg(38000, 'ton'), 38);
  assert.equal(toPricePerKg(null, 'kg'), null);
  assert.equal(netProceeds(150, 24, 200, 0), 3400);
  assert.equal(netProceeds(150, 24, null, 0), null);
  const plan = { crop: 'tomato', startsOn: '2027-01-02', district: 'Mandya' };
  const request = { crop: 'tomato', status: 'OPEN', neededBy: '2027-01-02', remainingKg: 200, place: 'Mandya, Karnataka' };
  assert.equal(matchesDemand(plan, request, '2027-01-01'), true);
  assert.equal(matchesDemand(plan, { ...request, place: 'North Mandya' }, '2027-01-01'), false);
  assert.equal(matchesDemand(plan, { ...request, neededBy: '2027-01-01' }, '2027-01-01'), false);
});

test('harvest plans are private, retry safely, and feed sale comparison and buyer demand', async () => {
  const body = { cropId: tomato.id, expectedKg: 150, startsOn: tomorrow(), endsOn: tomorrow(), district: 'Mandya', creationKey: 'expansion-harvest-test' };
  const [a, b] = await Promise.all([app.api('POST', '/harvest', farmer, body), app.api('POST', '/harvest', farmer, body)]);
  assert.equal(a.status, 201, JSON.stringify(a.data));
  assert.equal(b.status, 201);
  assert.equal(a.data._id, b.data._id);
  const path = `/harvest/${a.data._id}`;
  assert.equal((await app.api('GET', path, other)).status, 404);
  assert.equal((await app.api('GET', path, buyer)).status, 403);
  const result = await app.api('POST', `${path}/compare`, farmer, {});
  assert.equal(result.status, 200);
  assert.ok(result.data.matches.some((match) => match.place === 'Mandya, Karnataka'));
  assert.ok(result.data.options.every((option) => option.net === null));
  const option = result.data.options.find((candidate) => candidate.pricePerKg > 0);
  const compared = await app.api('POST', `${path}/compare`, farmer, { costs: { [option.id]: { transport: 50, fees: 0 } } });
  assert.equal(compared.data.options[0].net, netProceeds(150, option.pricePerKg, 50, 0));
  assert.equal((await app.api('PUT', path, other, body)).status, 404);
  assert.equal((await app.api('PUT', path, farmer, { ...body, expectedKg: 171 })).data.expectedKg, 171);
  const today = await app.api('GET', '/dashboard/today', farmer);
  assert.ok(today.data.items.some((item) => item.link?.harvestId === a.data._id));
  assert.equal((await app.api('DELETE', path, farmer)).status, 200);
});

test('repeated produce submissions create one listing and repeat checkout refreshes stock', async () => {
  const body = { cropId: tomato.id, title: 'Expansion listing', quantity: 100, pricePerUnit: 22, creationKey: 'expansion-listing-test' };
  const [a, b] = await Promise.all([app.api('POST', '/marketplace/listings', farmer, body), app.api('POST', '/marketplace/listings', farmer, body)]);
  assert.equal(a.status, 201);
  assert.equal(a.data.id, b.data.id);
  const stale = await app.api('POST', '/orders', buyer, { listingId: a.data.id, quantity: 20, deliveryAddress: 'Example Mandya delivery address', expectedUnitPrice: 21 });
  assert.equal(stale.status, 409);
  assert.match(stale.data.error, /price changed/);
  const order = await app.api('POST', '/orders', buyer, { listingId: a.data.id, quantity: 20, deliveryAddress: 'Example Mandya delivery address' });
  assert.equal(order.status, 201);
  const path = `/orders/${order.data.id}`;
  assert.equal((await app.api('GET', `${path}/reorder`, buyer)).data.current.available, 80);
  await app.api('DELETE', `/marketplace/listings/${a.data.id}`, farmer);
  const draft = await app.api('GET', `${path}/reorder`, buyer);
  assert.equal(draft.data.current, null);
  assert.ok(draft.data.alternatives.length);
  assert.equal((await app.api('POST', `${path}/issue`, other, {})).status, 404);
  assert.equal((await app.api('POST', `${path}/issue`, buyer, { kind: 'QUALITY', description: 'Crate was damaged' })).status, 201);
  assert.equal((await app.api('POST', `${path}/issue`, farmer, { kind: 'QUALITY', description: 'Duplicate' })).status, 409);
  assert.equal((await app.api('GET', '/admin/order-issues', buyer)).status, 403);
  assert.equal((await app.api('POST', `/admin/order-issues/${order.data.id}/resolve`, admin, { resolution: 'Parties notified' })).data.status, 'RESOLVED');
  assert.equal((await app.api('GET', path, farmer)).data.issue.resolution, 'Parties notified');
});

test('published lot trace is revocable and exposes only the public fields', async () => {
  const result = await app.api('GET', '/fpo/supply-board', fpo);
  assert.equal(result.status, 200);
  assert.ok(result.data.some((item) => item.crop === 'Tomato' && item.supplyKg > 0));
  const lot = (await app.api('GET', '/fpo/lots', fpo)).data.find((item) => item.status === 'LISTED');
  const endpoint = `/fpo/lots/${lot.id}/trace-link`;
  assert.equal((await app.api('POST', endpoint, farmer)).status, 403);
  const { token } = (await app.api('POST', endpoint, fpo)).data;
  const path = `/public/lots/${token}`;
  const trace = await app.api('GET', path, null);
  assert.equal(trace.status, 200);
  assert.deepEqual(Object.keys(trace.data).sort(), ['crop', 'district', 'events', 'grade', 'lotId']);
  assert.equal(trace.data.events[0].label, 'Published');
  await app.api('DELETE', endpoint, fpo);
  assert.equal((await app.api('GET', path, null)).status, 404);
});

test('scheduled pickup can be rescheduled and confirmation is one-time and role-restricted', async () => {
  const pool = (await app.api('GET', '/pools', fpo)).data.find((item) => item.name === 'Mandya reschedule pickup demo');
  const path = `/pools/${pool.id}/pickup`;
  const original = pool.pickup.date;
  assert.equal(original, tomorrow());
  const reschedule = await app.api('PUT', path, fpo, { date: todayIST(), from: '10:00', to: '11:00', collector: 'BIDDER' });
  assert.equal(reschedule.status, 200, JSON.stringify(reschedule.data));
  assert.equal((await app.api('POST', `/pools/${pool.id}/complete`, fpo)).status, 409);
  const proof = { measuredKg: 3600, destination: 'Test biomass hub' };
  assert.equal((await app.api('POST', `${path}/weigh`, fpo, proof)).status, 403);
  assert.equal((await app.api('POST', `${path}/weigh`, buyer, proof)).status, 200);
  assert.equal((await app.api('POST', `${path}/confirm`, buyer)).status, 403);
  const confirmed = await Promise.all([app.api('POST', `${path}/confirm`, fpo), app.api('POST', `${path}/confirm`, fpo)]);
  assert.deepEqual(confirmed.map((item) => item.status).sort(), [200, 409]);
  const report = await app.api('GET', '/pools/circularity', fpo);
  assert.ok(report.data.some((row) => row.confirmedKg === 3600 && row.pendingPayment === 1));
  assert.equal((await app.api('GET', '/pools/circularity', farmer)).status, 403);
  const csv = await fetch(`${app.base}/pools/circularity?format=csv`, { headers: { Authorization: `Bearer ${admin}` } });
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(await csv.text(), /Test biomass hub/);
  const settled = await app.api('POST', `/pools/${pool.id}/complete`, fpo);
  assert.equal(settled.status, 200, JSON.stringify(settled.data));
  const paid = await app.api('GET', '/pools/circularity', fpo);
  assert.ok(paid.data.some((row) => row.confirmedKg === 3600 && row.paid === 1 && row.pendingPayment === 0));
});
