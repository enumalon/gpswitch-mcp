import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expandShortLink, parseShortLink, USER_AGENT } from '../src/expand.js';

function fakeFetch(routes, calls = []) {
  return async (url, init) => {
    calls.push({ url, init });
    const [status, location] = routes[url] || [404, null];
    return { status, headers: new Headers(location ? { location } : {}), body: null };
  };
}

const FULL = 'https://www.google.com/maps/place/X/@48.8583701,2.2944813,17z';

test('follows a short link to the full Google Maps address', async () => {
  const calls = [];
  const r = await expandShortLink('https://maps.app.goo.gl/AbC', { fetchImpl: fakeFetch({ 'https://maps.app.goo.gl/AbC': [302, FULL] }, calls) });
  assert.deepEqual(r, { ok: true, url: FULL });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.redirect, 'manual');
  assert.equal(calls[0].init.headers['user-agent'], USER_AGENT);
});

test('unwraps the Google consent page', async () => {
  const consent = `https://consent.google.com/m?continue=${encodeURIComponent(FULL)}`;
  const r = await expandShortLink('https://goo.gl/maps/AbC', { fetchImpl: fakeFetch({ 'https://goo.gl/maps/AbC': [302, consent] }) });
  assert.deepEqual(r, { ok: true, url: FULL });
});

test('never follows a redirect outside Google', async () => {
  const calls = [];
  const r = await expandShortLink('https://maps.app.goo.gl/AbC', { fetchImpl: fakeFetch({ 'https://maps.app.goo.gl/AbC': [302, 'https://evil.example/x'] }, calls) });
  assert.equal(r.error, 'UNEXPECTED_HOST');
  assert.equal(calls.length, 1);
});

test('refuses plain http and lookalike hosts after a hop', async () => {
  const http = await expandShortLink('https://maps.app.goo.gl/A', { fetchImpl: fakeFetch({ 'https://maps.app.goo.gl/A': [302, 'http://www.google.com/maps'] }) });
  assert.equal(http.error, 'UNEXPECTED_HOST');
  const lookalike = await expandShortLink('https://maps.app.goo.gl/A', { fetchImpl: fakeFetch({ 'https://maps.app.goo.gl/A': [302, 'https://google.com.evil.example/'] }) });
  assert.equal(lookalike.error, 'UNEXPECTED_HOST');
});

test('only short Google links are accepted as input', async () => {
  for (const bad of ['http://www.google.com/maps', 'https://goo.gl/other', 'https://evil.example/maps', 'not a url', FULL]) {
    assert.equal(parseShortLink(bad), null, bad);
  }
  // A short link typed with http:// is taken, and followed over https:// only.
  assert.equal(parseShortLink('http://maps.app.goo.gl/A').href, 'https://maps.app.goo.gl/A');
  const calls = [];
  const r = await expandShortLink('https://evil.example/maps', { fetchImpl: fakeFetch({}, calls) });
  assert.equal(r.error, 'NOT_A_SHORT_LINK');
  assert.equal(calls.length, 0);
});

test('reports dead links, loops and network failures', async () => {
  const dead = await expandShortLink('https://maps.app.goo.gl/A', { fetchImpl: fakeFetch({}) });
  assert.equal(dead.error, 'NO_REDIRECT');
  const loop = await expandShortLink('https://maps.app.goo.gl/A', { fetchImpl: fakeFetch({ 'https://maps.app.goo.gl/A': [302, 'https://maps.app.goo.gl/A'] }) });
  assert.equal(loop.error, 'TOO_MANY_REDIRECTS');
  const down = await expandShortLink('https://maps.app.goo.gl/A', { fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(down.error, 'NETWORK_ERROR');
});
