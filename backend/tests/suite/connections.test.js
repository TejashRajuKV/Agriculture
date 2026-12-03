import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../../app.js';

test('database outages leave CSV prices and static routing available', async (t) => {
  const server = createApp().listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;

  const health = await fetch(`${origin}/api/health`);
  assert.equal(health.status, 503);
  assert.equal((await health.json()).mongodb, 'disconnected');

  const account = await fetch(`${origin}/api/auth/me`);
  assert.equal(account.status, 503);
  assert.match((await account.json()).error, /database is temporarily unavailable/);

  const market = await fetch(`${origin}/api/market/crops`);
  assert.equal(market.status, 200);
  const { source, data } = await market.json();
  assert.equal(source, 'agmarknet-csv');
  assert.ok(data.length > 0);

  const image = await fetch(`${origin}/uploads/missing-connection-test.png`);
  assert.equal(image.status, 404);
  assert.deepEqual(await image.json(), { error: 'Photo not found' });
});
