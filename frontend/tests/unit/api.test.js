import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { api, getToken, setToken, setUnauthorizedHandler } from '../../utils/apiClient.js';
import { currentUser } from '../../utils/authService.js';

beforeEach((t) => {
  const storage = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) }
  });
  t.mock.method(globalThis, 'fetch');
});

afterEach(() => {
  setUnauthorizedHandler(null);
});

test('a successful HTML fallback is treated as a connection error', async () => {
  fetch.mock.mockImplementation(async () => new Response('<html></html>'));
  await assert.rejects(api('/health'), /unexpected response/);
});

test('a temporary outage preserves the token, but a confirmed 401 clears it', async () => {
  setToken('saved-session');
  fetch.mock.mockImplementation(async () => Response.json({ error: 'Unavailable' }, { status: 503 }));
  await assert.rejects(currentUser(), { status: 503 });
  assert.equal(getToken(), 'saved-session');

  fetch.mock.mockImplementation(async () => Response.json({ error: 'Expired' }, { status: 401 }));
  assert.equal(await currentUser(), null);
  assert.equal(getToken(), null);
});

test('a stale 401 cannot clear a replacement token or trigger sign-out', async () => {
  setToken('old-session');
  setUnauthorizedHandler(() => assert.fail('Signed out the newer session'));
  let respond;
  fetch.mock.mockImplementation(() => new Promise((resolve) => { respond = resolve; }));
  const pending = currentUser();
  setToken('new-session');
  respond(Response.json({ error: 'Expired' }, { status: 401 }));
  assert.equal(await pending, null);
  assert.equal(getToken(), 'new-session');
});
