// Refuses a point that contradicts the hemispheres written in the text. The website engine drops a south or a west that
// stands apart from its number ("S: 33.8688, 70.6693", "Latitud Sur 33.8688, Longitud -70.6693", "34.6037, 58.3816 (hémisphère sud)").
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const GeoCodecs = require('../vendor/geo-codecs.cjs');

// The "s" of "it's" and "the 1980's" is no direction, "l'ouest" is one, and so are the letters of "33.55'N" and "('S', 'W')".
const WORD = /(?<![\p{L}\p{M}])(?:(?<!['’])[\p{L}\p{M}]|(?<!\p{L}['’])[NSEWOnewo]|[\p{L}\p{M}]{2,14})(?![\p{L}\p{M}]|['’]\p{L})/gu;
// "33.8688° S", "33.8688 / S", "33.8688 degrees south", "33.4489 al sur", "74.006 degrés à l'ouest".
const AFTER_NUMBER = /\d[^\p{L}\d]{0,6}(?:(?:deg\p{L}*|gra[du]\p{L}*|min\p{L}*|sec\p{L}*)[^\p{L}\d]{1,3})?(?:(?:a|al|ao|au|[àa] l|im|to the|both)[^\p{L}\d]{1,3})?$/iu;
const BEFORE_NUMBER = /^[^\p{L}\d]{0,6}\d/u;
// "west of Greenwich", "südlich des Äquators": the lines that part the hemispheres.
const LINE = /^ (?:(?:of|d[eiu]|des|del|della|d[oa]|vo[nm]|od) )?(?:dell['’]|the |l['’])?(?:greenwich|[eéä](?:qu|cu)a[td]|prime|(?:null)?m[eé]rid)/iu;
// "west of Berlin", "oeste de Barcelona": beside a place. With an article, a part of it: "the south of Brazil", "dans l'ouest de la France".
const PLACE = /^ (?:d[eiu]|des|del|della|d[oa]|vo[nm]|of|od)(?!\p{L})/iu;
const ARTICLE = /(?:(?<!\p{L}|\bto )(?:the|le|el|il|nel|o|no|der|den|im|het) |(?<![àa] )l['’])$/iu;
// "sur la carte", "sul 3 livello", "2.2945 w Paryżu", "46 s N", "SW 5th Avenue": before another word or number, these are
// prepositions, seconds or the part of a street name.
const WEAK = /^(?:[Ss]u[rl]|[Bb]at[iı]|[Vv][ae]st|[Bb]arat|[Zz]ach|[swo]|S[EO]|[Ss][Ww]|[Nn][Ww])$/u;
const PHRASE = /^ (?!l(?:at|on|ng)|(?:y|e|et|and|und|en) )([\p{L}\d])/iu;
// But not beside another direction: "(n, w)", "nord og vest", "sur este", unless the two are "c'est sur la carte",
// "Calle Mayor s/n" or "a praça e o museu". Nor as a value: "lon_ref: w".
const BETWEEN = /^[^\p{L}\d]{1,6}(?:(?!l\P{L})\p{L}{1,5}[^\p{L}\d]{1,3})?$/u;
const NO_PAIR = /^(?:(?:(?:ou|ov)?est|nord|sud)\P{L}+|[nseo] )su[rl]$|^(?:[ns]\P{L}+[ns]|[ewo]\P{L}+[ewo])$/iu;
const VALUE = /[:=] ?["']?\p{L}$/u;

// The words that the engine's dictionary does not hold: it knows "Sur" and "Süd", not "suroeste", "Südhalbkugel" and "15.3 secS".
// A Map, since "constructor" is a word like any other in a text.
const MORE = new Map([
  ...['SE', 'SO', 'austral', 'australe', 'meridional', 'meridionale', 'méridionale', 'южное', 'déli', 'sudică', 'sudica', 'južne', 'dél', 'degS', 'minS', 'secS'].map((word) => [word, 'S']),
  ...['nw', 'occidental', 'occidentale', 'ocidental', 'западное', 'nyugat', 'nyugati', 'oest', 'vestică', 'vestica', 'zapadne', 'degw', 'minw', 'secw'].map((word) => [word, 'W']), ['sw', 'SW']]);
// "15.3 SECS, 59.9 SECE": in capitals, south beside an east or a west, otherwise the plural of "sec".
const SOUTH_UNIT = /\d ?(?:deg|min|sec)s(?!\p{L})/iu;
const EAST_OR_WEST_UNIT = /\d ?(?:deg|min|sec)[ew](?!\p{L})/iu;
const ENDING = /(?<=\p{L}{3})(?:ern|elijke|halbkugel|[aá]fri[ck]a|am[eé]ri[ck]a|austral\p{L}+)$|^ال/iu; // "western", "Südafrika"
const WEST = /(?<=\p{L}{3})(?:west|ouest|oeste|ovest)$/iu;
const HEMISPHERE = /^(?:h?[eé]mis(?:ph|f)|halbkugel|półkul|yarı|полушари|الكرة)/iu;

/** What the engine's own dictionary, in every language it holds, says of a word: S for "Sur" or "südlich", LAT for "Breite". */
function lookUp(word) {
  const read = /^1\.5 ([NSEWO]|lat|latitudes?|lng|lon|long|longitudes?)$/i.exec(GeoCodecs.plainWords(`1.5 ${word}`).words);
  return read ? read[1].toUpperCase() : '';
}

function meaningOf(word) {
  if (HEMISPHERE.test(word)) return 'HEMISPHERE';
  const known = MORE.get(word) || MORE.get(word.toLowerCase()) || lookUp(word);
  if (known) return known;
  const simple = word.replace(ENDING, '');
  if (WEST.test(simple)) return `${lookUp(simple.replace(WEST, ''))}W`;
  return simple === word ? '' : lookUp(simple);
}

/** The words of the text that name a direction or an axis, in order. */
function meaningfulWords(text) {
  const known = new Map();
  return [...text.matchAll(WORD)].map(({ 0: word, index }) => {
    if (!known.has(word)) known.set(word, meaningOf(word));
    return { word, meaning: known.get(word), start: index, end: index + word.length };
  }).filter(({ meaning }) => meaning);
}

const isDirection = (item) => Boolean(item) && /^[NSEWO]+$/.test(item.meaning);
const isAxis = (item) => Boolean(item) && !isDirection(item); // "hemisphere", "latitude", "longitude"
const AFTER_AXIS = /^(?:[^\p{L}\d]{1,3}| (?:is|es|ist) )$/iu; // "longitude: west", "longitude is west"

const isPair = (text, first, second) => isDirection(first) && isDirection(second)
  && BETWEEN.test(text.slice(first.end, second.start)) && !NO_PAIR.test(text.slice(first.start, second.end));

/** "sud-est" is one direction, so that "sud-est de Paris" is one place. */
function joinDirections(text, items) {
  const joined = [];
  for (const item of items) {
    const last = joined.at(-1);
    if (isDirection(last) && isDirection(item) && text.slice(last.end, item.start) === '-') {
      joined[joined.length - 1] = { word: text.slice(last.start, item.end), meaning: last.meaning + item.meaning, start: last.start, end: item.end };
    } else joined.push(item);
  }
  return joined;
}

/**
 * True when the direction is a hemisphere: it touches a number, or the word "hemisphere", "latitude" or "longitude". `isLoose`: when
 * the numbers have none of their own, a south or a west anywhere leaves a doubt ("Buenos Aires (S, W)", "It is north and west",
 * "South Africa", "Hotel W"), except beside a place, as a preposition or as a small letter alone.
 */
function isHemisphere(text, item, previous, next, isLoose) {
  const { word, start, end } = item;
  const before = text.slice(Math.max(0, start - 24), start), after = text.slice(end, end + 32);
  const isPaired = isLoose && (VALUE.test(before + word) || isPair(text, previous, item) || isPair(text, item, next));
  const [, follows = ''] = (!isPaired && WEAK.test(word) && PHRASE.exec(after)) || [];
  // "auf der Südhalbkugel", "à l'ouest de Greenwich", "in the south of Brazil".
  if (/halbkugel$/i.test(word) || LINE.test(after) || (isLoose && ARTICLE.test(before))) return true;
  // "Latitud Sur 33.8688", "hémisphère sud", "Latitude: South", but "latitude sur la carte".
  if (isAxis(previous) && AFTER_AXIS.test(text.slice(previous.end, start)) && !/\p{L}/u.test(follows)) return true;
  // "Südliche Breite", "Batı boylamı", "southern hemisphere", "S lat 33.8688", "S-lat", but "sur latitude", "30 s lat".
  if (isAxis(next) && /^[ -]$/.test(text.slice(end, next.start)) && !/^(?:[Ss]u[rl]|[swo])$/.test(word)) return true;
  // "Sur 33.8688" is south in Spanish; "sur 48.8584" is mostly "at" in French.
  if (PLACE.test(after) || (follows && !/^Su[rl] \d/.test(word + after)) || /^(?:S-Bahn|W-LAN)(?!\p{L})/iu.test(word + after)) return false;
  return isPaired || (isLoose && !/^\p{Ll}$/u.test(word)) || AFTER_NUMBER.test(before) || BEFORE_NUMBER.test(after);
}

/** The hemispheres written in the text, as a set of letters. */
function writtenHemispheres(text, isLoose) {
  const words = joinDirections(text, meaningfulWords(text));
  const found = words.filter((item, i) => isDirection(item) && isHemisphere(text, item, words[i - 1], words[i + 1], isLoose));
  const letters = found.flatMap(({ meaning }) => [...meaning]);
  return new Set(SOUTH_UNIT.test(text) && EAST_OR_WEST_UNIT.test(text) ? [...letters, 'S'] : letters);
}

// Coordinates read in the text itself, one number at a time. Links are left out, and so are the readings where the engine
// paired each number with its direction: another "Sud" there names a place ("Port Sud 43.5 N 3.9 E").
const UNPAIRED = /^(?:decimal(?!_with_direction)|dms|ddm|hemisphere_words|json)/;
const SECONDS = /(?<=\d ?)s(?= ?[NSEWOnsewo](?!\p{L}))/gu; // "30 s N"
// "minus 33.8688, 151.2093", "latitude négative : 33.8688", "moins : 33.8688" at the start, but "plus ou moins 48.8584" and
// "10 € de moins : 48.8584".
const MINUS = /(?<!\p{L}|(?<!\p{L})o[ur]? |\/)(?:(?:m[ií]nus|moins|menos|meno|eksi|минус)[^\p{L}\d:]{0,3}|(?:(?<=^ ?)(?:m[ií]nus|moins|menos|meno) ?: ?)|n[eé]gati\p{L}*[^\p{L}\d]{1,3})(\d{1,3}(?:[.,]\d+)?)/giu;
// "(longitude négative)", "negative longitude", "longitude is negative", "negative Breite".
const NEGATIVE_AXIS = /(?<!\p{L})n[eé]gati\p{L}*[^\p{L}\d]{1,3}(l(?:at|[oä]ng?)|breit)|(?<!\p{L})(l(?:at|[oä]ng?)|breit)\p{L}*[^\p{L}\d]{1,3}(?:(?:is|est|es|ist) )?n[eé]gati/giu;
// "vĩ độ Nam" (south) and "kinh độ Tây" (west), but not "tọa độ Nam Định", the coordinates of a town.
const VIETNAMESE_SOUTH = /(?<!\p{L})(?:vĩ(?: độ| tuyến)?:? nam|nam vĩ)(?!\p{L})/iu;
const VIETNAMESE_WEST = /(?<!\p{L})(?:kinh(?: độ| tuyến)?:? tây|tây kinh)(?!\p{L})/iu;
// "below the equator", "en dessous de l'équateur", "por debajo del ecuador", "unter dem Äquator".
const BELOW_EQUATOR = /(?<!\p{L})(?:below|under|sous|dessous|debajo|abaixo|sotto|unter\p{L}*)(?:[ '’]\p{L}{1,4}){0,2}[ '’][eéä](?:qu|cu)a[td]/iu;

// In JSON, "latitudeRef": "S" gives the direction; "long_name": "West End" and the direction of a wind do not.
const REFERENCE = /["'](?:\w{0,20}(?:(?<!h)ref|hemi\w{0,20})|(?!long_?name)l(?:at|ng|on)\w{0,20}|n_?s|e_?w|north_?south|east_?west)["'] ?: ?["'][^"']{1,20}["']/giu;

/** True when a south, a west or a minus is written in the text and the point read is north or east. */
export function hemisphereDropped(text, { type, lat, lng }) {
  if (!UNPAIRED.test(type)) return false;
  if (isNegative(text, { lat, lng })) return true;
  const isDecimal = type.startsWith('decimal'), isJson = type.startsWith('json');
  const plain = isJson ? (text.match(REFERENCE) || []).join(' ') : isDecimal ? text : text.replace(SECONDS, '"');
  const anywhere = writtenHemispheres(plain, true);
  // "Camping S. N33°54'10\" W6°53'20\"": a number that has its own north or east keeps it. Decimal numbers read here have none.
  const own = isDecimal ? anywhere : writtenHemispheres(plain, false);
  const south = own.has('N') ? own : anywhere, west = own.has('E') ? own : anywhere;
  return (south.has('S') && lat > 0) || ((west.has('W') || west.has('O')) && lng > 0);
}

/** True when the text names a south, a west or a minus beside a number. */
export const hasHemisphere = (text) => writtenHemispheres(text, false).size > 0 || text.search(MINUS) >= 0;

/** True when the text says south or west without naming the direction. */
function isNegative(text, { lat, lng }) {
  if (lat > 0 && (BELOW_EQUATOR.test(text) || VIETNAMESE_SOUTH.test(text))) return true;
  if (lng > 0 && VIETNAMESE_WEST.test(text)) return true;
  if ([...text.matchAll(NEGATIVE_AXIS)].some(([, before, after]) => (/^[lb][ar]/i.test(before || after) ? lat : lng) > 0)) return true;
  return [...text.matchAll(MINUS)].some(([, number]) => [lat, lng].includes(Number(number.replace(',', '.'))));
}

// "lat 48.8584, lon 2.2945 West entrance": the engine reads -2.2945. When one number alone has a direction and a word follows it on its
// line, the direction can be the start of a name. "74.0060 W of Greenwich" and "74.0060 W elevation 71" hold none.
const NAME = /(?<![-\u2010-\u2015\u2212\d.,])(\d{1,3}(?:[.,]\d+)?)[ °]{0,3}(?:\n ?)?([\p{L}\p{M}]{1,14})[ -](?!(?:y|e|et|and|und|en) |(?:(?:of|de) )?(?:greenwich|elev(?:ation)?|alt(?:itude)?|datum|nad|wgs)(?!\p{L}))([\p{L}\p{M}]{2,14})/giu;
// "74.0060 w lat 40.7128", "74.0060 West longitude" and "74.0060 W North Bergen" hold a direction, "40.7128\nSouth-West gate" a name.
const isFollowed = (word, next) => /^(?:L|HEMISPHERE)/.test(next) || (next && !/^[NS]$/.test(word));
export function nameReadAsDirection(input, { type, lat, lng }) {
  if (type !== 'decimal_explicit') return false;
  const names = [...input.matchAll(NAME)].filter(([, number, word, next]) => // the number has no minus, the point has one
    [lat, lng].includes(-Number(number.replace(',', '.'))) && !isFollowed(meaningOf(word), meaningOf(next)));
  if (!names.length) return false;
  const written = [...writtenHemispheres(input, false)]; // read once: a text can hold hundreds of names
  return names.some(([, , word, next]) => written.every((letter) => (meaningOf(word) + meaningOf(next)).includes(letter)));
}
