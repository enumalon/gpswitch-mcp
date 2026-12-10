// Follows a short Google Maps link to its full address. Only Google hosts are ever contacted.
import { GOOGLE_DOMAINS } from './google-domains.js';

export const USER_AGENT = 'gpswitch-mcp (+https://gpswitch.app)';
const SHORT_HOSTS = new Set(['maps.app.goo.gl', 'goo.gl', 'g.page']);
const GOOGLE_PREFIX = /^(?:www|maps|consent)\./;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

const isGoogleHost = (hostname) => GOOGLE_DOMAINS.has(hostname.replace(GOOGLE_PREFIX, ''));
/** HTTPS on the default port, with no user name or password in the address. */
const plainHttps = (url) => url.protocol === 'https:' && url.port === '' && !url.username && !url.password;

function isShortLink(url) {
  if (!plainHttps(url) || !SHORT_HOSTS.has(url.hostname)) return false;
  return url.hostname !== 'goo.gl' || url.pathname.startsWith('/maps/');
}

function isAllowedHop(url) {
  return plainHttps(url) && (SHORT_HOSTS.has(url.hostname) || isGoogleHost(url.hostname));
}

/** Google's consent page carries the real destination in its "continue" parameter. */
function unwrapConsent(url) {
  if (!url.hostname.startsWith('consent.') || !isGoogleHost(url.hostname)) return url;
  const next = url.searchParams.get('continue');
  return next ? new URL(next) : url;
}

export function parseShortLink(input) {
  let url;
  try {
    url = new URL(String(input).trim());
  } catch {
    return null;
  }
  // A short link typed with http:// is followed over https://; no request ever goes out in plain http.
  if (url.protocol === 'http:' && SHORT_HOSTS.has(url.hostname)) url.protocol = 'https:';
  return isShortLink(url) ? url : null;
}

async function nextLocation(url, fetchImpl, timeoutMs) {
  const response = await fetchImpl(url.href, {
    method: 'GET',
    redirect: 'manual',
    headers: { 'user-agent': USER_AGENT },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (response.body && typeof response.body.cancel === 'function') await response.body.cancel();
  const location = response.headers.get('location');
  if (!REDIRECTS.has(response.status) || !location) return null;
  return unwrapConsent(new URL(location, url));
}

const fail = (error, message) => ({ ok: false, error, message });

/**
 * Returns { ok: true, url } with the full Google Maps address, or { ok: false, error, message }.
 * At most `maxHops` requests, each to a Google host over HTTPS.
 */
export async function expandShortLink(input, { fetchImpl = fetch, maxHops = 5, timeoutMs = 8000 } = {}) {
  let current = parseShortLink(input);
  if (!current) return fail('NOT_A_SHORT_LINK', 'Not a short Google Maps link (maps.app.goo.gl, goo.gl/maps or g.page). Full map links and coordinates are handled by convert_location.');
  for (let hop = 0; hop < maxHops; hop += 1) {
    let next;
    try {
      next = await nextLocation(current, fetchImpl, timeoutMs);
    } catch {
      return fail('NETWORK_ERROR', 'Could not reach Google to follow the short link.');
    }
    if (!next) return fail('NO_REDIRECT', 'The short link did not lead to a map address (expired or invalid link).');
    if (!isAllowedHop(next)) return fail('UNEXPECTED_HOST', 'The short link leads outside Google; it was not followed.');
    if (!SHORT_HOSTS.has(next.hostname)) return { ok: true, url: next.href };
    current = next;
  }
  return fail('TOO_MANY_REDIRECTS', 'The short link redirects too many times.');
}
