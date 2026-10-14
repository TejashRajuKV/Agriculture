import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';
import { rainForecast, clearWeatherCache } from '../../services/weatherService.js';

let t;
const realFetch = globalThis.fetch;
before(async () => { t = await startTestApp(); });
after(async () => {
  globalThis.fetch = realFetch;
  process.env.DISABLE_WEATHER = '1';
  await t.stop();
});
beforeEach(() => { clearWeatherCache(); process.env.DISABLE_WEATHER = '0'; });

const days = (n) => Array.from({ length: 8 }, (_, i) => new Date(Date.now() + i * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })).slice(0, n);
const fakeForecast = (pct, counter = { calls: 0 }) => {
  globalThis.fetch = (url, opts) => {
    if (!String(url).includes('api.open-meteo.com')) return realFetch(url, opts);
    counter.calls += 1;
    return Promise.resolve(new Response(JSON.stringify({ daily: { time: days(8), precipitation_probability_max: Array(8).fill(pct), precipitation_sum: Array(8).fill(pct / 10) } }), { status: 200 }));
  };
  return counter;
};

test('forecast: returns the chance for a day, caches per place, and says nothing when unavailable', async () => {
  const c = fakeForecast(70);
  const day = days(2)[1];
  const a = await rainForecast(12.52, 76.89, day);
  assert.equal(a.rainChancePercent, 70);
  await rainForecast(12.52, 76.89, days(3)[2]);
  assert.equal(c.calls, 1, 'one call serves every day for the same place');
  assert.equal(await rainForecast(12.52, 76.89, '2031-01-01'), null, 'a day outside the forecast');
  assert.equal(await rainForecast(null, 76.89, day), null);

  clearWeatherCache();
  globalThis.fetch = (url, opts) => (String(url).includes('open-meteo') ? Promise.reject(new Error('offline')) : realFetch(url, opts));
  assert.equal(await rainForecast(12.52, 76.89, day), null, 'a failed lookup is no forecast, not a guess');
  globalThis.fetch = (url, opts) => (String(url).includes('open-meteo') ? Promise.resolve(new Response('{}', { status: 500 })) : realFetch(url, opts));
  assert.equal(await rainForecast(13.1, 77.1, day), null);
  process.env.DISABLE_WEATHER = '1';
  assert.equal(await rainForecast(14.2, 78.3, day), null, 'switched off');
});

test('Today warns about likely rain on a booked slot day, and stays quiet when rain is unlikely', async () => {
  const lakshmi = await t.login('lakshmi@agriloop.demo'); // has a booking tomorrow in the seed
  fakeForecast(80);
  const rainy = (await t.api('GET', '/dashboard/today', lakshmi)).data;
  const item = rainy.items.find((i) => i.code === 'rain');
  assert.ok(item, JSON.stringify(rainy.items.map((i) => i.code)));
  assert.equal(item.severity, 'MEDIUM');
  assert.equal(item.params.pct, 80);
  assert.match(item.detail, /Cover your produce/);

  clearWeatherCache();
  fakeForecast(20);
  const dry = (await t.api('GET', '/dashboard/today', lakshmi)).data;
  assert.ok(!dry.items.some((i) => i.code === 'rain'));
});
