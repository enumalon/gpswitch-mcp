// Offline conversion: wraps the GPSwitch website engine (vendor/) without changing it.
import { createRequire } from 'node:module';
import { parseShortLink } from './expand.js';
import { hasHemisphere, hemisphereDropped, nameReadAsDirection } from './hemisphere.js';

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
  LINK_WITHOUT_POSITION: 'This link names a place without giving its position, and this tool works offline. Open the link in a maps app, then send the coordinates of the place.',
  // The three codes below come from the engine; the website keeps their messages outside the vendored files.
  invalidLink: 'This link gives no place this tool can read. Send the coordinates of the place.',
  invalidWaze: 'This Waze link has no clear destination. Send the link of the place or its coordinates.',
  multipleLinks: 'This text holds several links. Send them one at a time.',
  HEMISPHERE_NOT_READ: 'The hemispheres in this text cannot be matched safely to the numbers. Check the signs (south and west are negative), then send the position alone: -33.5, -70.5 or 33.5S 70.5W.',
  DEPENDS_ON_LANGUAGE: 'A letter or word in this text changes the position from one language to another (O is west in French or Spanish, east in German). Write N, S, E or W, or use signs: -33.5, -70.5.',
  AMBIGUOUS_NUMBERS: 'The position in this text cannot be told apart safely. Send only the latitude and the longitude, e.g. 48.8584, 2.2945.',
  MINUTES_NOT_READ: 'Degrees and minutes cannot be read in this form. Write them as 48°51.5\'N 2°17.7\'E, or as decimal degrees (48.8583, 2.295).',
  SEVERAL_POSITIONS: 'This text holds more than one position. Send them one at a time.',
  STREET_OR_DEGREES: 'Whole numbers with N, S, E or W can be a street address ("55 N 100 E, Logan" is in Utah), which this tool does not read. If the person names a town, it is an address: do not add degree signs. If they are degrees, write the sign: 55° N, 100° E.',
  EXPANDED_TOO_LONG: `The short link leads to a Google address longer than ${MAX_INPUT_LENGTH} characters, which is not read.`,
  ADDRESS_NOT_SUPPORTED: 'This looks like a street address. This tool works offline and only reads coordinates and map links that contain a position.',
  DETECTION_FAILED: 'Format not recognised: paste a latitude and a longitude (e.g. 48.8584, 2.2945) or a map link.'
};

const INVERTED_NOTE = 'Read as longitude, latitude: the first number is above 90, so it cannot be a latitude.';

export function errorResult(code) {
  const message = MESSAGES[code] || GeoErrors.message(code, 'en');
  return message ? { ok: false, error: code, message } : errorResult('DETECTION_FAILED'); // an exception that is not a refusal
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

// The engine names the app of most links, but not of every Google Maps and Apple Maps one.
const APPS = { google: 'Google Maps', apple: 'Apple Maps' };

function shape(result) {
  const location = {
    ok: true,
    latitude: Number(result.lat.toFixed(6)),
    longitude: Number(result.lng.toFixed(6)),
    detectedFormat: result.type,
    source: result.source || APPS[result.type.split('_')[0]] || null,
    formats: pickFormats(result.formats),
    links: pickLinks(result.links)
  };
  return result.type === 'decimal_inverted' ? { ...location, note: INVERTED_NOTE } : location;
}

// Guards for inputs the website engine misreads. Each one can go once the engine itself handles the case.

// The website knows the language of its page; this tool does not. "O" is west in French or Spanish and east in
// German, "w" is west in English and "in" in Polish: a point that changes with the language is not given.
const LANGUAGES = ['de', 'es', 'pl', 'pt', 'tr'];
async function languageCode(input, { lat, lng }) {
  for (const lang of LANGUAGES) {
    const converter = new GPSConverter();
    converter.detector.lang = lang;
    const other = await converter.convert(input).catch(() => ({}));
    if (other.lat !== lat || other.lng !== lng) return 'DEPENDS_ON_LANGUAGE';
  }
  return null;
}

// Degrees, then minutes, then seconds, beside a decimal number: the engine keeps one of them ("48 51.8584 N, 2.2945 E" gives
// 51.8584, "48:51:30.2 N, 2° E" gives 30.2, "lat 48.8584, lon 2 deg 17" gives 2, "lat 48 51.5, lon 2:17:40" gives 48, 51.5), or
// takes the minutes for degrees ("40Â° 42.768' N, 74Â° 0.360' W"), or drops the seconds ("N48° 51' E2° 17 40.2").
// The degree sign can be damaged by a copy ("40Â° 42.768'") or written "gr." or "$^\circ$".
const DEGREES_THEN_MINUTES = /(?<![\d.:/-]|(?<!\.\d{1,20}|\D),)(\d{1,3})(?=(?: ?(?:[^\s\d.,;:]{0,5}°|[do][.,:-]?|(?:deg|dg|gr)\p{L}*\.?|[$^{\\]{1,4}circ[}$]{0,2}) ?| )([0-5]?\d(?:[.,]\d+)?)(?![\d.,:/]*\d)(?: (?!l(?:ng|on)))?(['"]|[^\p{L}\d]{1,4}(?=l(?:ng|on))|)(?: ?([0-5]?\d(?:[.,]\d+)?)(?![:/h-]?\d))?)/giu;
// "48:51:30.2 N, 2° E", "6-12-30.5 S, 106° E", not the number of a list ("1:48.8584 N") nor "24/7". "N40°42'46.1\", W74/30" is read 74.
const JOINED = /(?<![\d.,:/-])(\d{2,3}(?=[:-])|\d{1,3}(?=[:/-][0-5]?\d[:/-]))[:/-]([0-5]?\d(?:[.,]\d+)?)()(?:[:/-]([0-5]?\d(?:[.,]\d+)?))?(?![\d:/])/g;
const JOINED_DEGREES = /(?<![\d.,:/-])(\d{1,3})[:/-][0-5]?\d/g;
const toNumber = (written = '0') => Number(written.replace(',', '.'));

function minutesDropped(text, { type, lat, lng }) {
  const isDecimal = String(type).startsWith('decimal');
  if (!isDecimal && type !== 'hemisphere_words') return false;
  const isNear = (number, margin) => [lat, lng].some((value) => Math.abs(Math.abs(value) - number) <= margin);
  const isRead = (written) => Boolean(written) && isNear(toNumber(written), 0);
  if (!isDecimal && [...text.matchAll(JOINED_DEGREES)].some(([, degrees]) => isRead(degrees))) return true;
  const groups = [...text.matchAll(DEGREES_THEN_MINUTES), ...(type === 'decimal_with_direction' ? text.matchAll(JOINED) : [])];
  return groups.some(([, degrees, minutes, mark, seconds]) => {
    if (isDecimal && isRead(degrees)) return !isRead(minutes) || Boolean(mark);
    const inMinutes = toNumber(degrees) + toNumber(minutes) / 60;
    if (isNear(inMinutes + toNumber(seconds) / 3600, 0.0001)) return false; // read whole
    return !isRead(degrees) && (isRead(minutes) || isRead(seconds) || (/^\d+$/.test(minutes) && isNear(inMinutes, 0.0001)));
  });
}

// "N 48 E 2, 35" and "40 31,1' N,74 01,5' W": the number after a comma read as minutes or as seconds of the one before it.
const ACROSS_COMMA = /(?:(\d{1,3})\D{1,4})?(?<!\d)(\d{1,3}) ?[,;] ?(\d{1,2}(?:[.,]\d+)?)(?!\d)/g;
function commaCrossed(text, { type, lat, lng }) {
  if (!type.startsWith('hemisphere_')) return false;
  const isRead = (number) => [lat, lng].some((value) => Math.abs(Math.abs(value) - number) < 0.00001);
  return [...text.matchAll(ACROSS_COMMA)].some(([, degrees, before, after]) => toNumber(after) > 0
    && (isRead(toNumber(before) + toNumber(after) / 60) || isRead(toNumber(degrees) + toNumber(before) / 60 + toNumber(after) / 3600)));
}

// Numbers that are no pair, or a pair in another order: "(48,85)" is one number in most of Europe, "GPS 48 51,2", "48 deg 51,2°" and "« 48°51 »" are
// one coordinate, "81,5 cm, 43,3 cm" and "81,5 x 43,3 cm" are sizes (but not "48.8584, 2.2945 M. Dupont", nor a "$" that closes a
// formula), and GeoJSON and SQL write the longitude first.
const ONE_NUMBER = /(?<![\d.,])(\d{1,3})(,|[ °]{1,2}| ?d(?:eg)?\.? )(\d{1,3}(?:[.,]\d+)?)(?![.,]?\d)( ?(?:°|d(?:eg)?(?!\p{L})))?/giu;
const MEASURE = /(?<![\d.,$])(\d{1,3}(?:[.,]\d+)?)(?: ?[x×] ?(\d{1,3}(?:[.,]\d+)?))?(?: ?[x×] ?(\d{1,3}(?:[.,]\d+)?))? ?(?:[cmk]?m|ha|kg|px|[€$£%])(?![\p{L}\d])/giu;
const LONGITUDE_FIRST = /coordinates["']? ?[:=] ?\[|ST_(?:Make)?Point ?\(/i;
function isNoPair(text, { type, lat, lng }) {
  if (!type.startsWith('decimal')) return false;
  const isRead = (written, values) => values.includes(toNumber(written));
  const sizes = [...text.matchAll(MEASURE)].flatMap(([, ...numbers]) => numbers.filter(Boolean).map(toNumber));
  if (sizes.includes(Math.abs(lat)) && sizes.includes(Math.abs(lng))) return true;
  if (type !== 'decimal_standard') return false;
  return LONGITUDE_FIRST.test(text) || [...text.matchAll(ONE_NUMBER)].some(([, first, between, second, sign]) =>
    isRead(first, [lat]) && isRead(second, [lng]) && (/[°d]/i.test(between) ? !sign || !Number.isInteger(lng) : (between === ',') === Number.isInteger(lng)));
}

// Two positions ("48.8584 N 2.2945 E, 45.4642 N 9.19 E"): the engine reads the first and says nothing of the other.
// "N48 51.504" holds minutes, "10:00:00.123" a time. One position can be written twice, in decimal degrees then in minutes.
const LATITUDES = [/(?<![\p{L}/]['’]?)[NS](?![\p{L}°])/giu, /(?<!\p{L})lat(?:itude)?(?!\p{L})/giu];
const WRITTEN_DEGREES = /(?<![\d.]|(?<!\.\d{1,20}),|\d:|\d' ?|(?<![\d.,])\d{1,3}(?:°| deg\p{L}*)? ?)(\d{1,3})(?:[.,](\d+)|° ?(\d{1,2}(?:[.,]\d+)?)'(?: ?(\d{1,2}(?:[.,]\d+)?) ?")?|(?=°? ?[NSEW](?![\p{L}\d])))/gu;

/** The value of a number written in degrees, and how far from it the engine can have read it. */
function valueOf([, degrees, decimals, minutes, seconds]) {
  if (decimals) return [toNumber(`${degrees}.${decimals}`), Math.max(0.001, 0.6 / 10 ** decimals.length)];
  const inWords = /^\d+$/.test(minutes) && !seconds; // 51' 30 seconds
  return [toNumber(degrees) + toNumber(minutes) / 60 + toNumber(seconds) / 3600, inWords ? 0.017 : 0.0001];
}

function severalPositions(text, { type, lat, lng }) {
  if (!/^(?:decimal|dms|ddm|hemisphere)/.test(type)) return false;
  const written = [...text.matchAll(WRITTEN_DEGREES)];
  const isOther = written.map((match) => {
    const [value, margin] = valueOf(match);
    return [lat, lng].every((read) => Math.abs(Math.abs(read) - value) > margin);
  });
  // Another pair: "… and 45.4642, 9.19", "POINT(9.19 45.4642)".
  const gapAfter = (match, i) => text.slice(match.index + match[0].length, written[i + 1]?.index);
  if (written.some((match, i) => isOther[i] && isOther[i + 1] && /^[^\p{L}\d]{1,4}$/u.test(gapAfter(match, i)))) return true;
  // Another latitude, and two numbers that are not in the point read, or one among four.
  const { words } = GeoCodecs.plainWords(text);
  if (!LATITUDES.some((mark) => (words.match(mark) || []).length > 1)) return false;
  return isOther.filter(Boolean).length > (written.length > 3 ? 0 : 1);
}

// "55 N 100 E" is a position in whole degrees, or a street of a numbered grid ("55 N 100 E, Logan, UT 84321"), and an assistant
// often sends the numbers without the town. Only their own degree sign, or "lat" and "lon" beside each of them, tells them apart:
// "What is the latitude and longitude of 55 N 100 E, Logan?" and "75 N 100 W, Logan. High of 75°F today" are streets.
const OWN_NAMES = ['lat(?:itudes?)?', 'l(?:ng|on|ong|ongitudes?)'].map((name) =>
  new RegExp(`(?<!\\p{L})${name}[^\\p{L}\\d]{1,4}(?:[NSEWO] ?)?\\d|\\d ?[NSEWO]\\p{L}{0,9} ${name}(?!\\p{L})`, 'iu'));
const DIRECTION = '(?:[NSEWO]|north|nord|south|sud|east|est|west|ouest)(?!\\p{L})';
function isStreetGrid(text, { type, lat, lng }) {
  if (!/^(?:decimal_with_direction|hemisphere_words)$/.test(type)) return false;
  const { words } = GeoCodecs.plainWords(text); // "33 degrees" and "33 Grad" are "33°" there
  const whole = words.match(/(?<!\d[.,]?)\d+(?![.,]?\d)/g) || []; // not "48.0"
  const values = [lat, lng].map((value) => String(Math.abs(value)));
  const isSigned = (value) => new RegExp(`(?<!\\d)${value} ?° ?${DIRECTION}|(?<!\\p{L})${DIRECTION} ?${value} ?°`, 'iu').test(words);
  if (!values.every((value) => whole.includes(value)) || values.every(isSigned)) return false;
  return !OWN_NAMES.every((name) => name.test(words) || name.test(text)); // "48 N latitude" is "48 N" there
}

function misreadCode(text, result) {
  if (severalPositions(text, result)) return 'SEVERAL_POSITIONS';
  if (commaCrossed(text, result) || isNoPair(text, result)) return 'AMBIGUOUS_NUMBERS';
  // "S12E34W" is hemispheres, not a geohash.
  if (result.type === 'geohash' && /^[\dnsew]+$/i.test(text.trim())) return 'HEMISPHERE_NOT_READ';
  if (minutesDropped(text, result)) return 'MINUTES_NOT_READ';
  if (isStreetGrid(text, result)) return 'STREET_OR_DEGREES';
  return hemisphereDropped(text, result) ? 'HEMISPHERE_NOT_READ' : null;
}

function refusalCode(input) {
  if (typeof input !== 'string') return 'INPUT_EMPTY';
  if (input.length > MAX_INPUT_LENGTH) return 'INPUT_TOO_LONG';
  if (!input.trim()) return 'INPUT_EMPTY';
  return null;
}

// Text the engine could not read: says why when the reason is clear, otherwise null. It never gives a point.
const PAIR_IN_TEXT = /(?<![\d.])-?\d{1,2}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}(?![\d.])/g;
const DECIMAL_NUMBER = /\d+[.,]\d+/g;
function unreadCode(text) {
  if ((text.match(PAIR_IN_TEXT) || []).length > 1) return 'SEVERAL_POSITIONS';
  if ((text.match(DECIMAL_NUMBER) || []).length < 2) return null;
  return hasHemisphere(text) ? 'HEMISPHERE_NOT_READ' : 'AMBIGUOUS_NUMBERS';
}

// The engine also calls "short" the links of maps.apple, share.google or g.co, which expand_map_link does not follow.
const SHORT_LINK_IN_TEXT = /(?:^|[^\w.-])(?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.page)\//i;
function errorCode(error, input, text) {
  const code = error && error.message ? error.message : 'DETECTION_FAILED';
  if (code === 'NO_PATTERN_MATCH') return unreadCode(text) || code;
  if (code !== 'SHORT_URL_DETECTED' || parseShortLink(input)) return code;
  return SHORT_LINK_IN_TEXT.test(input) ? code : 'LINK_WITHOUT_POSITION';
}

// What the website would look up online: the town of a short Plus Code, the place a link names, or an address. "55 N 100 E, Logan" and
// "cyclone near 15 S 100 E" can be a street or degrees.
const GRID = new RegExp(`(?<![\\d.,])\\d{1,3} ?${DIRECTION}[ ,]{1,3}\\d{1,3} ?${DIRECTION}`, 'iu');
function lookupCode(result, text) {
  if (result.localCode) return 'shortPlusCode';
  if (result.placeLabel || result.placeId) return 'LINK_WITHOUT_POSITION';
  return unreadCode(text) || (GRID.test(text) ? 'STREET_OR_DEGREES' : 'ADDRESS_NOT_SUPPORTED');
}

// The text that the checks read: the digits and marks of every script as the engine reads them, "Ｗ" and "𝐖" as W, and none of the
// invisible characters of a copied page: a soft hyphen or a joiner stands inside a word, the others between two.
function plainText(input, detector) {
  return detector.normalize(input.replace(/[\u00AD\u200C\u200D\u2060]/g, '').replace(/\p{Cf}/gu, ' '))
    .replace(/[Ａ-Ｚａ-ｚ\u{1D400}-\u{1D7FF}]/gu, (letter) => letter.normalize('NFKC')).replace(/ʼ/g, "'");
}

// The engine loses a minus followed by two spaces, or by the no-break space of a copied page ("40.4168, -  3.7038"), and some words
// whose accents stand apart from their letters, as in the name of a Mac file.
const clean = (input) => input.replace(/[ \u00A0\u2007\u202F]+/g, ' ').normalize('NFC');

/** Converts a map link or coordinates. Never throws, never touches the network. */
export async function convertLocation(given) {
  const refused = refusalCode(given);
  if (refused) return errorResult(refused);
  const input = clean(given);
  if (input.length > MAX_INPUT_LENGTH) return errorResult('INPUT_TOO_LONG'); // NFC can write one character as three
  let text = input;
  try {
    const converter = new GPSConverter();
    text = plainText(input, converter.detector);
    const result = await converter.convert(input);
    const code = result.requiresGeocoding ? lookupCode(result, text)
      : misreadCode(text, result) || (nameReadAsDirection(input, result) && 'HEMISPHERE_NOT_READ') || await languageCode(input, result);
    return code ? errorResult(code) : shape(result);
  } catch (error) {
    try {
      return errorResult(errorCode(error, input, text));
    } catch {
      return errorResult('DETECTION_FAILED'); // the checks failed on this text as well
    }
  }
}
