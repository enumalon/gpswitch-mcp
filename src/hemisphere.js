// Rewrites "two blocks of numbers, each with its hemisphere" into the one form the website engine reads
// correctly: "<latitude numbers> N|S, <longitude numbers> E|W".
// The engine drops a hemisphere written before the numbers ("S33.5 W70.5" gives 33.5, 70.5), as a word
// ("Sud 33.5, Ouest 70.5") or behind a label ("Lat 33.5S Lon 70.5W"), and keeps the written order
// ("70.5W 33.5S" gives latitude 70.5). Anything else is left as it is.

const HEMISPHERES = {
  n: 'N', nord: 'N', north: 'N', s: 'S', sud: 'S', south: 'S',
  e: 'E', est: 'E', east: 'E', w: 'W', o: 'W', ouest: 'W', west: 'W'
};
const LABELS = new Set(['lat', 'latitude', 'lng', 'lon', 'long', 'longitude']);
// One token per match, and any other character ends the rewrite: linear in the input length.
// A comma right between two digits is a decimal comma ("N48,8584 E2,2945"); followed by a space, a separator.
const TOKEN = /([a-z]+)|(\d+(?:[.,]\d+)?)|([°º'′"″])|([,;])|([:=\s]+)|(.)/giy;
const MAX_REWRITE_LENGTH = 200;

function tokens(text) {
  const out = [];
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
    if (m[6] !== undefined) return null;
    if (m[1] !== undefined) {
      const word = m[1].toLowerCase();
      if (LABELS.has(word)) continue;
      if (!HEMISPHERES[word]) return null;
      out.push({ hemisphere: HEMISPHERES[word] });
    } else if (m[2] !== undefined) out.push({ part: m[2].replace(',', '.') });
    else if (m[3] !== undefined) out.push({ part: m[3] });
    else if (m[4] !== undefined) out.push({ separator: true });
  }
  return out;
}

/** Groups tokens into blocks of { hemisphere, parts }; a block ends at a separator or a second hemisphere. */
function blocks(list) {
  const out = [];
  let current = null;
  const start = () => { current = { parts: [], hemisphere: null, letterAfter: false }; out.push(current); };
  for (const token of list) {
    if (token.separator) { current = null; continue; }
    if (!current) start();
    if (token.hemisphere) {
      if (current.hemisphere) start();
      current.hemisphere = token.hemisphere;
      current.letterAfter = current.parts.length > 0;
    } else {
      if (current.letterAfter) start();
      current.parts.push(token.part);
    }
  }
  return out;
}

const joined = (parts) => parts.reduce((text, p) => (/\d/.test(p) && text ? `${text} ${p}` : text + p), '');

export function hemispheresAfter(input) {
  if (input.length > MAX_REWRITE_LENGTH) return input;
  const list = tokens(input);
  const found = list ? blocks(list) : [];
  if (found.length !== 2 || found.some((b) => !b.hemisphere || !b.parts.some((p) => /\d/.test(p)))) return input;
  const lat = found.find((b) => 'NS'.includes(b.hemisphere));
  const lng = found.find((b) => 'EW'.includes(b.hemisphere));
  if (!lat || !lng) return input;
  return `${joined(lat.parts)} ${lat.hemisphere}, ${joined(lng.parts)} ${lng.hemisphere}`;
}
