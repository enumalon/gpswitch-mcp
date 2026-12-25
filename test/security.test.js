import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expandShortLink, parseShortLink } from '../src/expand.js';
import { convertLocation } from '../src/engine.js';

function chain(locations, calls = []) {
  let i = 0;
  return async (url) => { calls.push(url); const location = locations[i++]; return { status: location ? 302 : 200, headers: new Headers(location ? { location } : {}), body: null }; };
}
const S = 'https://maps.app.goo.gl/A';

test('third-party lookalikes of Google are refused as destinations', async () => {
  for (const bad of ['https://www.google.com.se/maps/@1,2,3z', 'https://www.google.zz/maps/@1,2,3z', 'https://google.com.de/maps/@1,2,3z', 'https://google.co.no/maps/@1,2,3z']) {
    assert.equal((await expandShortLink(S, { fetchImpl: chain([bad]) })).error, 'UNEXPECTED_HOST', bad);
  }
  for (const good of ['https://www.google.com/maps/@1,2,3z', 'https://www.google.fr/maps/@1,2,3z', 'https://maps.google.co.uk/maps?q=1,2', 'https://www.google.cat/maps/@1,2,3z']) {
    assert.equal((await expandShortLink(S, { fetchImpl: chain([good]) })).ok, true, good);
  }
});

test('ports and credentials are refused, at input and after a hop', async () => {
  for (const bad of ['https://maps.app.goo.gl:8443/A', 'https://g.page:1/A', 'https://u:p@maps.app.goo.gl/A', 'https://evil.example@maps.app.goo.gl/A']) assert.equal(parseShortLink(bad), null, bad);
  const calls = [];
  assert.equal((await expandShortLink(S, { fetchImpl: chain(['https://maps.app.goo.gl:444/B'], calls) })).error, 'UNEXPECTED_HOST');
  assert.equal(calls.length, 1);
});

test('the consent page is unwrapped only on a Google host', async () => {
  const fake = 'https://consent.evil.example/?continue=' + encodeURIComponent('https://www.google.com/maps/@1,2,3z');
  assert.equal((await expandShortLink(S, { fetchImpl: chain([fake]) })).error, 'UNEXPECTED_HOST');
});

test('a redirect loop stops after exactly five requests', async () => {
  const calls = [];
  assert.equal((await expandShortLink(S, { fetchImpl: chain(Array(50).fill(S), calls) })).error, 'TOO_MANY_REDIRECTS');
  assert.equal(calls.length, 5);
});

// An older engine took 4.8 s on the first ones. A point is read again in five languages: the last two are the slowest of that kind.
// Alone they answer in under 300 ms; the margin covers the four test files running in parallel.
test('crafted 2,000-character inputs answer in under 1.5 s', async () => {
  const fill = (p, u) => { let b = ''; while ((p + b + u + 'x').length <= 2000) b += u; return p + b + 'x'; };
  for (const input of [fill('waze.com/navigate', '9'), fill('waze.com/?lat=', '1'), fill('waze://?lat=', '1'), fill('waze.com/', 'lat=' + '9'.repeat(30) + 'x'),
    fill('48.8584 N 2.2945 E ', '1 '), fill('lat 48.8584 lon 2.2945 ', '1A')]) {
    const t = performance.now(); await convertLocation(input);
    assert.ok(performance.now() - t < 1500, input.slice(0, 30));
  }
});
