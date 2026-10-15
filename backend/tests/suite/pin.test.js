import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, PASSWORD } from './helpers.js';
import { resetAllThrottles } from '../../utils/throttle.js';

let t;
let ravi;
let lakshmi;
before(async () => {
  t = await startTestApp();
  ravi = await t.login('ravi@agriloop.demo');
  lakshmi = await t.login('lakshmi@agriloop.demo');
});
after(async () => { await t.stop(); });
beforeEach(() => resetAllThrottles());

const RAVI = '9800000001';
const setPin = (token, body) => t.api('PUT', '/auth/pin', token, body);
const loginPin = (phone, pin) => t.api('POST', '/auth/pin/login', null, { phone, pin });

test('setting a PIN needs the account password and a PIN that is not easy to guess', async () => {
  assert.equal((await t.api('PUT', '/auth/pin', null, { pin: '482915', password: PASSWORD })).status, 401);
  assert.equal((await setPin(ravi, { pin: '482915' })).status, 401, 'no password');
  assert.equal((await setPin(ravi, { pin: '482915', password: 'wrong-password' })).status, 401);
  for (const weak of ['123456', '111111', '000000', '654321']) assert.equal((await setPin(ravi, { pin: weak, password: PASSWORD })).status, 400, weak);
  for (const bad of ['12345', '1234567', 'abcdef', '12 456', 482915]) {
    const r = await setPin(ravi, { pin: bad, password: PASSWORD });
    if (typeof bad === 'number') assert.equal(r.status, 200); // a number that is six digits is fine
    else assert.equal(r.status, 400, String(bad));
  }
  const ok = await setPin(ravi, { pin: '482915', password: PASSWORD });
  assert.equal(ok.status, 200);
  assert.equal((await t.api('GET', '/auth/me', ravi)).data.user.pinSet, true);
  assert.equal(JSON.stringify((await t.api('GET', '/auth/me', ravi)).data).includes('pinHash'), false, 'the hash is never sent');
});

test('phone and PIN log in; the same answer for every kind of failure', async () => {
  await setPin(ravi, { pin: '482915', password: PASSWORD });
  const ok = await loginPin(RAVI, '482915');
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.email, 'ravi@agriloop.demo');
  assert.equal((await t.api('GET', '/auth/me', ok.data.token)).status, 200);
  assert.equal((await loginPin(`+91 ${RAVI}`, '482915')).status, 200, 'a country code and spaces are fine');

  const wrong = await loginPin(RAVI, '111222');
  const unknown = await loginPin('9000000000', '482915');
  const noPin = await loginPin('9800000002', '482915'); // Lakshmi never set one
  for (const r of [wrong, unknown, noPin]) assert.equal(r.status, 401);
  assert.equal(wrong.data.error, unknown.data.error);
  assert.equal(wrong.data.error, noPin.data.error, 'nothing reveals which numbers exist');
  assert.equal((await loginPin(RAVI, '12')).status, 400);
});

test('five wrong PINs lock the number, even for the right PIN', async () => {
  await setPin(ravi, { pin: '482915', password: PASSWORD });
  for (let i = 0; i < 5; i++) assert.equal((await loginPin(RAVI, '999111')).status, 401);
  const locked = await loginPin(RAVI, '482915');
  assert.equal(locked.status, 429);
  assert.match(locked.data.error, /Too many wrong PINs/);
  // another number is not affected, and the password still works
  assert.equal((await t.api('POST', '/auth/login', null, { email: 'ravi@agriloop.demo', password: PASSWORD })).status, 200);
  resetAllThrottles();
  assert.equal((await loginPin(RAVI, '482915')).status, 200, 'the lock ends');
});

test('a correct login clears earlier mistakes', async () => {
  await setPin(ravi, { pin: '482915', password: PASSWORD });
  for (let i = 0; i < 4; i++) await loginPin(RAVI, '999111');
  assert.equal((await loginPin(RAVI, '482915')).status, 200);
  for (let i = 0; i < 4; i++) assert.equal((await loginPin(RAVI, '999111')).status, 401, 'the count started again');
});

test('changing the PIN needs the old PIN or the password; removing needs the password', async () => {
  await setPin(ravi, { pin: '482915', password: PASSWORD });
  assert.equal((await setPin(ravi, { pin: '736402', currentPin: '000999' })).status, 401);
  assert.equal((await setPin(ravi, { pin: '736402', currentPin: '482915' })).status, 200);
  assert.equal((await loginPin(RAVI, '482915')).status, 401, 'the old PIN stops working');
  assert.equal((await loginPin(RAVI, '736402')).status, 200);

  assert.equal((await t.api('DELETE', '/auth/pin', ravi, {})).status, 401);
  assert.equal((await t.api('DELETE', '/auth/pin', ravi, { password: PASSWORD })).status, 200);
  assert.equal((await loginPin(RAVI, '736402')).status, 401);
  assert.equal((await t.api('GET', '/auth/me', ravi)).data.user.pinSet, false);
});

test('a number shared by two accounts cannot use PIN login, and a suspended account cannot log in', async () => {
  await setPin(lakshmi, { pin: '305817', password: PASSWORD });
  assert.equal((await loginPin('9800000002', '305817')).status, 200);

  // someone else registers the same number
  const suresh = await t.login('suresh@agriloop.demo');
  await t.api('PATCH', '/auth/me', suresh, { phone: '9800000002' });
  assert.equal((await loginPin('9800000002', '305817')).status, 401, 'two accounts, so no PIN login');
  assert.equal((await setPin(suresh, { pin: '618204', password: PASSWORD })).status, 400);
  await t.api('PATCH', '/auth/me', suresh, { phone: '9800000003' });
  assert.equal((await loginPin('9800000002', '305817')).status, 200);

  const admin = await t.login('admin@agriloop.demo');
  const id = (await t.api('GET', '/auth/me', lakshmi)).data.user.id;
  await t.api('POST', `/admin/users/${id}/suspend`, admin, { suspended: true, reason: 'test' });
  assert.equal((await loginPin('9800000002', '305817')).status, 403);
});
