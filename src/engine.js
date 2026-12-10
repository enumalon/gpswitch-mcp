// Offline conversion: wraps the GPSwitch website engine (vendor/) without changing it.
import { createRequire } from 'node:module';
import { parseShortLink } from './expand.js';
import { hemispheresAfter } from './hemisphere.js';

const require = createRequire(import.meta.url);

// The vendored browser files read these two names as globals; they are set once, before use.
globalThis.GeoCodecs = globalThis.GeoCodecs || require('../vendor/geo-codecs.cjs');
globalThis.InputDetector = globalThis.InputDetector || require('../vendor/detector.cjs');
const GPSConverter = require('../vendor/converter.cjs');
const GeoErrors = require('../vendor/geo-errors.cjs');

export const MAX_INPUT_LENGTH = 2000;

const MESSAGES = {
  INPUT_EMPTY: 'Empty input: paste a map link or coordinates.',
  INPUT_TOO_LONG: `Input too long: ${MAX_INPUT_LENGTH} characters at most.`,
  SHORT_URL_DETECTED: 'Short Google link: this tool does not follow it; expand_map_link does.',
  LINK_WITHOUT_POSITION: 'This link names a place without giving its position, so it cannot be converted. A link copied from the map view, or the coordinates, can be.',
  HEMISPHERE_NOT_READ: 'The hemispheres in this text cannot be matched safely to the numbers. Write the position as 33.5S 70.5W, or with signs: -33.5, -70.5.',
  AMBIGUOUS_NUMBERS: 'Several numbers in this text could be the position. Send only the latitude and the longitude.',
  MINUTES_NOT_READ: 'Degrees and minutes cannot be read in this form. Write them as 48°51.5\'N 2°17.7\'E, or as decimal degrees (48.8583, 2.295).',
  SEVERAL_POSITIONS: 'This text holds more than one position. Send them one at a time.',
  EXPANDED_TOO_LONG: `The short link leads to a Google address longer than ${MAX_INPUT_LENGTH} characters, which is not read.`,
  ADDRESS_NOT_SUPPORTED: 'This looks like a street address. This tool works offline and only reads coordinates and map links that contain a position.',
  DETECTION_FAILED: 'Format not recognised: paste a latitude and a longitude (e.g. 48.8584, 2.2945) or a map link.'
};

const INVERTED_NOTE = 'Read as longitude, latitude: the first number is above 90, so it cannot be a latitude.';

export function errorResult(code) {
  const message = MESSAGES[code] || GeoErrors.message(code, 'en') || MESSAGES.DETECTION_FAILED;
  return { ok: false, error: code, message };
}

function pickFormats(formats) {
  const byId = Object.fromEntries(formats.map((f) => [f.id, f.copyValue]));
  return {
    decimal: byId.decimal,
    decimalLngLat: byId.decimal_inverted,
    dms: byId.dms,
    ddm: byId.ddm,
    utm: byId.utm,
    plusCode: byId.plus_code,
    geoUri: byId.geouri
  };
}

function pickLinks(links) {
  const byId = Object.fromEntries(links.map((l) => [l.id, l.url]));
  return { googleMaps: byId.google, waze: byId.waze, appleMaps: byId.apple };
}

function shape(result) {
  const location = {
    ok: true,
    latitude: Number(result.lat.toFixed(6)),
    longitude: Number(result.lng.toFixed(6)),
    detectedFormat: result.type,
    source: result.source || null,
    formats: pickFormats(result.formats),
    links: pickLinks(result.links)
  };
  return result.type === 'decimal_inverted' ? { ...location, note: INVERTED_NOTE } : location;
}

// Guards for inputs the website engine misreads. Each one can go once the engine itself handles the case.

// A long run of digits once took the Waze patterns of the engine about 4 s at 2,000 characters.
// The engine no longer backtracks there; the cap stays, since no supported format has 31 digits in a row.
const LONG_DIGIT_RUN = /\d{31}/;
function decodedForGuard(input) {
  try { return decodeURIComponent(input); } catch { return input; }
}

// The engine takes text holding one clear decimal pair for a street address
// ("Rendez-vous: 48.8584, 2.2945 devant la tour"). Such a pair is read on its own,
// unless a hemisphere letter stands in the text.
const PAIR_IN_TEXT = /(?<![\d.])(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})(?![\d.])/g;
const LONE_HEMISPHERE_LETTER = /(?<![a-z])[NSEWO](?![a-z])/i;
function pairInText(text) {
  const pairs = [...text.matchAll(PAIR_IN_TEXT)];
  if (pairs.length !== 1 || LONE_HEMISPHERE_LETTER.test(text) || HEMISPHERE_WORD.test(text)) return null;
  return `${pairs[0][1]}, ${pairs[0][2]}`;
}

// A decimal reading is kept only when nothing in the text could change it. Otherwise it would give a
// false point: a hemisphere the engine did not apply (after hemispheresAfter has rewritten what it can),
// minutes or seconds it dropped, a choice between several positions, numbers that do not follow each
// other ("48.8584, 2.2945, alt 35" gives 48.8584, 35), or two whole numbers picked out of text that
// holds no coordinates ("8FW4V75V" gives 8, 4; "N48 51;;;;x" gives 48, 51).
// "est" is also the French "is": it counts as a hemisphere only between a number and another number,
// a separator or the end ("2.2945 Est 48.8584"), not in "48.8584, 2.2945 est la tour".
const HEMISPHERE_WORD = /(?<![a-z])(?:nord|sud|ouest|north|south|east|west)(?![a-z])|\d\s*est(?=\s*(?:[\d,;]|$))/i;
const HEMISPHERE_LETTER = /(?<![a-z])[NSEWO](?![a-z])/gi;
// "it's", "O'Brien": a letter joined to a word by an apostrophe is not a hemisphere.
const CONTRACTED_WORD = /(?<![a-z])[a-z]+(?:['’][a-z]+)+/gi;
function hemisphereUnread(text, type) {
  if (HEMISPHERE_WORD.test(text)) return true;
  const letters = (text.replace(CONTRACTED_WORD, ' ').match(HEMISPHERE_LETTER) || []).map((l) => l.toUpperCase());
  if (type !== 'decimal_with_direction') return letters.length > 0;
  return !(letters.length === 2 && 'NS'.includes(letters[0]) && 'EWO'.includes(letters[1]));
}

// The pair read must be two numbers that follow each other, with no other decimal number in the text
// ("Point 4: 0.5, 0.5" gives 4, 0.5) and no number joined to it by a space only ("48 51.8584 N, 2.2945 E"
// gives 51.8584, 2.2945: degrees, then minutes).
const NUMBER_IN_TEXT = /\d+(?:[.,]\d+)?/g;
function isCleanPair(text, result) {
  const numbers = [...text.matchAll(NUMBER_IN_TEXT)]
    .map((m) => ({ value: Number(m[0].replace(',', '.')), start: m.index, end: m.index + m[0].length }));
  const is = (n, v) => Math.abs(n.value - Math.abs(v)) < 1e-9;
  const i = numbers.findIndex((n, k) => k + 1 < numbers.length
    && ((is(n, result.lat) && is(numbers[k + 1], result.lng)) || (is(n, result.lng) && is(numbers[k + 1], result.lat))));
  if (i < 0) return false;
  if (numbers.some((n, k) => k !== i && k !== i + 1 && !Number.isInteger(n.value))) return false;
  const joined = (a, b) => Boolean(a && b) && /^\s+$/.test(text.slice(a.end, b.start));
  return !joined(numbers[i - 1], numbers[i]) && !joined(numbers[i + 1], numbers[i + 2]);
}

const MINUTES_AFTER_NUMBER = /\d\s*['′"″]/;
const DECIMAL_NUMBER = /\d+\.\d+/g;
const COORDINATE_WORDS = /(?<![a-z])(?:lat(?:itude)?|lng|lon(?:g(?:itude)?)?|[NSEWO])(?![a-z])/gi;
function isStrayNumberPair(text, result) {
  if (!Number.isInteger(result.lat) || !Number.isInteger(result.lng)) return false;
  return /[a-z]/i.test(text.replace(COORDINATE_WORDS, ''));
}
function misreadCode(text, result) {
  // "N 48 E 2, 35": the number after the comma would be read as minutes.
  if (String(result.type).startsWith('hemisphere_') && /\d\s*[,;]\s*-?\d/.test(text)) return 'AMBIGUOUS_NUMBERS';
  // "S12E34W" is hemispheres, not a geohash.
  if (result.type === 'geohash' && /^[\dnsew]+$/i.test(text.trim())) return 'HEMISPHERE_NOT_READ';
  if (!String(result.type).startsWith('decimal')) return null;
  if (hemisphereUnread(text, result.type)) return 'HEMISPHERE_NOT_READ';
  if (MINUTES_AFTER_NUMBER.test(text)) return 'MINUTES_NOT_READ';
  if ((text.match(DECIMAL_NUMBER) || []).length > 2) return 'SEVERAL_POSITIONS';
  if (!isCleanPair(text, result)) return 'AMBIGUOUS_NUMBERS';
  return isStrayNumberPair(text, result) ? 'DETECTION_FAILED' : null;
}

function refusalCode(input) {
  if (typeof input !== 'string') return 'INPUT_EMPTY';
  if (input.length > MAX_INPUT_LENGTH) return 'INPUT_TOO_LONG';
  if (!input.trim()) return 'INPUT_EMPTY';
  if (LONG_DIGIT_RUN.test(decodedForGuard(input))) return 'DETECTION_FAILED';
  return null;
}

// The engine flags a Google link without a position as "short", and finds no pattern in another one
// or in a text holding two positions. Only a real short link, alone or inside a sentence, is sent on
// to expand_map_link.
const SHORT_LINK_IN_TEXT = /(?:^|[^\w.-])(?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.page)\//i;
const LINK = /^\s*https?:\/\//i;

// Text the engine could not read at all: says why when the reason is clear, otherwise null.
// "2.2945 Est 48.8584", "48.85, 2.29 S": a hemisphere it could not place. "A6 48.8, 2.3",
// "Point 4: 0.5, 0.5": a decimal pair among other numbers.
function unreadCode(text) {
  if (LINK.test(text)) return 'LINK_WITHOUT_POSITION';
  if ([...text.matchAll(PAIR_IN_TEXT)].length > 1) return 'SEVERAL_POSITIONS';
  const decimals = (text.match(DECIMAL_NUMBER) || []).length;
  const hemisphere = HEMISPHERE_WORD.test(text) || LONE_HEMISPHERE_LETTER.test(text);
  if (decimals >= 2 && hemisphere) return 'HEMISPHERE_NOT_READ';
  const numbers = (text.match(NUMBER_IN_TEXT) || []).length;
  return numbers > 2 && decimals > 0 ? 'AMBIGUOUS_NUMBERS' : null;
}

function errorCode(error, input) {
  const code = error && error.message ? error.message : 'DETECTION_FAILED';
  if (code === 'NO_PATTERN_MATCH') return unreadCode(input) || code;
  if (code !== 'SHORT_URL_DETECTED' || parseShortLink(input)) return code;
  return SHORT_LINK_IN_TEXT.test(input) ? code : 'LINK_WITHOUT_POSITION';
}

/** Reads a position with the website engine; returns the result and the text it was read from. */
async function readPosition(text) {
  const result = await new GPSConverter().convert(text);
  if (!result.requiresGeocoding) return { result, text };
  if (LINK.test(text)) throw new Error('LINK_WITHOUT_POSITION');
  const pair = pairInText(text);
  const fromPair = pair ? await new GPSConverter().convert(pair) : null;
  // The pair is judged within the whole text: in "Point 48 51.8584, 2.2945", 51.8584 is minutes.
  if (fromPair && !fromPair.requiresGeocoding && isCleanPair(text, fromPair)) return { result: fromPair, text: pair };
  throw new Error(unreadCode(text) || 'ADDRESS_NOT_SUPPORTED');
}

/** Converts a map link or coordinates. Never throws, never touches the network. */
export async function convertLocation(input) {
  const refused = refusalCode(input);
  if (refused) return errorResult(refused);
  try {
    const { result, text } = await readPosition(hemispheresAfter(input));
    const misread = misreadCode(text, result);
    if (misread === 'AMBIGUOUS_NUMBERS') return await clearPairOr(text, misread);
    return misread ? errorResult(misread) : shape(result);
  } catch (error) {
    return errorResult(errorCode(error, input));
  }
}

// Whole numbers around one clear decimal pair ("Point 3: 48.8584, 2.2945", "48.8584, 2.2945, alt 35"):
// the pair is the position. Without such a pair, or with a number joined to it ("Point 48 51.8584, 2.2945"),
// the refusal stands.
async function clearPairOr(text, code) {
  const pair = pairInText(text);
  if (!pair) return errorResult(code);
  const result = await new GPSConverter().convert(pair);
  const refused = result.requiresGeocoding || misreadCode(pair, result) || !isCleanPair(text, result);
  return refused ? errorResult(code) : shape(result);
}
