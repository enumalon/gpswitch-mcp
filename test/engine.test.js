import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convertLocation, MAX_INPUT_LENGTH } from '../src/engine.js';

const EIFFEL = [
  ['decimal degrees', '48.8584, 2.2945', 'decimal_standard'],
  ['Google Maps link', 'https://www.google.com/maps/place/Tour+Eiffel/@48.8583701,2.2944813,17z/data=!3m1!4b1', 'google_at_with_zoom'],
  ['Waze link', 'https://waze.com/ul?ll=48.8584,2.2945&navigate=yes', 'waze_ll'],
  ['Apple Maps link', 'https://maps.apple.com/?ll=48.8584,2.2945&q=Tour', 'apple_ll'],
  ['OpenStreetMap link', 'https://www.openstreetmap.org/?mlat=48.8584&mlon=2.2945#map=17/48.8584/2.2945', 'osm_hash'],
  ['DMS', '48°51\'30.2"N 2°17\'40.2"E', 'dms_full'],
  ['UTM', '31U 448252 5411933', 'utm'],
  ['Plus Code', '8FW4V75V+9Q', 'plus_code'],
  ['geohash', 'u09tunquc', 'geohash']
];

for (const [label, input, format] of EIFFEL) {
  test(`${label} gives the Eiffel Tower within 30 m`, async () => {
    const r = await convertLocation(input);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.detectedFormat, format);
    assert.ok(Math.abs(r.latitude - 48.8584) < 0.0003 && Math.abs(r.longitude - 2.2945) < 0.0003);
  });
}

test('result carries every format and the three app links', async () => {
  const r = await convertLocation('48.8584, 2.2945');
  assert.deepEqual(Object.keys(r.formats), ['decimal', 'decimalLngLat', 'dms', 'ddm', 'utm', 'plusCode', 'geoUri']);
  assert.equal(r.links.googleMaps, 'https://www.google.com/maps/search/?api=1&query=48.8584,2.2945');
  assert.equal(r.links.waze, 'https://waze.com/ul?ll=48.8584,2.2945&navigate=yes');
  assert.equal(r.links.appleMaps, 'https://maps.apple.com/?ll=48.8584,2.2945&q=Location');
  assert.equal(r.formats.geoUri, 'geo:48.858400,2.294500');
});

test('a Google directions link gives the destination, not the start', async () => {
  const r = await convertLocation('https://www.google.com/maps/dir/48.85,2.29/45.5017,-73.5673');
  assert.equal(r.latitude, 45.5017);
  assert.equal(r.longitude, -73.5673);
});

test('errors are returned, never thrown', async () => {
  assert.equal((await convertLocation('')).error, 'INPUT_EMPTY');
  assert.equal((await convertLocation('x'.repeat(MAX_INPUT_LENGTH + 1))).error, 'INPUT_TOO_LONG');
  assert.equal((await convertLocation('https://maps.app.goo.gl/abc123')).error, 'SHORT_URL_DETECTED');
  assert.equal((await convertLocation('10 rue de Rivoli, Paris')).error, 'ADDRESS_NOT_SUPPORTED');
  assert.equal((await convertLocation('V75V+9Q')).error, 'shortPlusCode');
  // Malformed Plus Codes: an older engine read them as decimal "8, 4" and "6, 6".
  assert.equal((await convertLocation('8FW4V75V+')).error, 'invalidPlusCode');
  assert.equal((await convertLocation('6GCRPR6C+')).error, 'invalidPlusCode');
  assert.equal((await convertLocation(null)).error, 'INPUT_EMPTY');
});

test('text without coordinates never gives a false point', async () => {
  // The website engine read several of these as two whole numbers (8, 4 / 48, 51 / 31, 1 / 12, 34).
  for (const input of ['8FW4V75V', '8FW4V75V+CCCCCCA', 'N48 51;;;;x', '31U DQ 1 1 1 1 1 x', 'CC 12 34', 'dessert', 'tester']) {
    assert.equal((await convertLocation(input)).ok, false, input);
  }
  // Whole numbers with coordinate words, decimals inside a sentence and a geohash are read.
  for (const [input, lat, lng] of [['48, 2', 48, 2], ['48N 2E', 48, 2], ['Lat 48, Lon 2', 48, 2], ['meet at 48.8584, 2.2945 tomorrow', 48.8584, 2.2945], ['9q9hvumn', 37.421923, -122.084026]]) {
    const r = await convertLocation(input);
    assert.deepEqual([r.latitude, r.longitude], [lat, lng], input);
  }
});

test('a pair read as longitude, latitude says so', async () => {
  const r = await convertLocation('151.2093, -33.8688');
  assert.deepEqual([r.latitude, r.longitude], [-33.8688, 151.2093]);
  assert.match(r.note, /longitude, latitude/);
  assert.equal((await convertLocation('48.8584, 2.2945')).note, undefined);
});

test('a Google link with a place ID only is not sent to expand_map_link', async () => {
  const r = await convertLocation('https://maps.google.com/?cid=123');
  assert.equal(r.error, 'LINK_WITHOUT_POSITION');
  assert.doesNotMatch(r.message, /expand_map_link/);
  const ftid = 'https://www.google.com/maps/place/Tour+Eiffel/data=!4m2!3m1!1s0x47e66e2964e34e2d:0x8ddca9ee380ef7e0?ftid=0x47e66e2964e34e2d:0x8ddca9ee380ef7e0';
  assert.equal((await convertLocation(ftid)).error, 'LINK_WITHOUT_POSITION');
  // A real short link, alone, in http or inside a sentence, is still sent to expand_map_link.
  for (const input of ['http://maps.app.goo.gl/abc', 'voici le lien https://maps.app.goo.gl/abc merci']) {
    assert.equal((await convertLocation(input)).error, 'SHORT_URL_DETECTED', input);
  }
});

test('hemispheres keep their sign, wherever and however they are written', async () => {
  // The website engine drops a hemisphere written before the numbers, as a word or behind a label
  // (33.5, 70.5 instead of -33.5, -70.5; 48, 2 for degrees and minutes) and keeps the written order.
  const cases = [
    ['S33.5 W70.5', -33.5, -70.5], ['S 33.5, W 70.5', -33.5, -70.5], ['s33.5 w70.5', -33.5, -70.5], ['S33 W70', -33, -70],
    ["N 48°51.5' E 2°17.7'", 48.858333, 2.295], ["S33°52.1' W70°30.5'", -33.868333, -70.508333],
    ['N 48° 51\' 30" E 2° 17\' 40"', 48.858333, 2.294444], ['S33 52 07 E151 12 33', -33.868611, 151.209167],
    ['33.5S 70.5W', -33.5, -70.5], ['33.5 S, 70.5 W', -33.5, -70.5],
    ['Lat 33.5S Lon 70.5W', -33.5, -70.5], ['lat S33.5 lon W70.5', -33.5, -70.5], ["lat N48°51.5' lon E2°17.7'", 48.858333, 2.295],
    ['Sud 33.5, Ouest 70.5', -33.5, -70.5], ['South 33.5, West 70.5', -33.5, -70.5], ['Nord 48.8584, Est 2.2945', 48.8584, 2.2945],
    ['70.5W 33.5S', -33.5, -70.5], ['E2.2945 N48.8584', 48.8584, 2.2945],
    ['S33,5 W70,5', -33.5, -70.5], ['N48,8584 E2,2945', 48.8584, 2.2945], ['Nord 48,8584 Est 2,2945', 48.8584, 2.2945]
  ];
  for (const [input, lat, lng] of cases) {
    const r = await convertLocation(input);
    assert.ok(Math.abs(r.latitude - lat) < 1e-5 && Math.abs(r.longitude - lng) < 1e-5, `${input}: ${r.latitude}, ${r.longitude}`);
  }
  // What cannot be matched safely is refused, never read without its sign.
  for (const input of ['2.2945 Est 48.8584', 'position 70.5W 33.5S', 'Sud 33.5 70.5', '48.85, 2.29 S']) {
    assert.equal((await convertLocation(input)).error, 'HEMISPHERE_NOT_READ', input);
  }
});

test('a hemisphere written in words is never dropped', async () => {
  for (const input of ['33.8688, 151.2093 Sud', '33.8688, 151.2093 South', 'Sud 33.8688, 151.2093', '48.8584, 2.2945 Ouest',
    '40.7128, 74.0060 West', '34.6037, 58.3816 Sud Ouest', 'N 48 E 2, 35', 'S 33 W 70, 12', 'S12E34W']) {
    assert.equal((await convertLocation(input)).ok, false, input);
  }
  for (const [input, lat, lng] of [['33.8688 Sud, 151.2093 Est', -33.8688, 151.2093], ['Sud 33.5, Ouest 70.5', -33.5, -70.5],
    ['48.8584, 2.2945 est la tour', 48.8584, 2.2945], ['Rendez-vous: 48.8584, 2.2945 devant la tour', 48.8584, 2.2945]]) {
    const r = await convertLocation(input);
    assert.deepEqual([r.latitude, r.longitude], [lat, lng], input);
  }
});

test('a position inside a sentence is read; extra numbers or positions are refused', async () => {
  const r = await convertLocation('Rendez-vous: 48.8584, 2.2945 devant la tour');
  assert.deepEqual([r.latitude, r.longitude], [48.8584, 2.2945]);
  for (const input of ["l'adresse est 48.8584, 2.2945", '48.8584, 2.2945 est la tour', 'Point 3: 48.8584, 2.2945',
    // The website engine reads 48.8584, 35 here: one clear decimal pair among whole numbers is the position.
    '48.8584, 2.2945, alt 35']) {
    const p = await convertLocation(input);
    assert.deepEqual([p.latitude, p.longitude], [48.8584, 2.2945], input);
  }
  assert.equal((await convertLocation('entre 48.1234, 2.1234 et 47.1234, 1.1234')).error, 'SEVERAL_POSITIONS');
  // The website engine reads 4, 0.5 and 51.8584, 2.2945 (degrees, then minutes) here.
  for (const input of ['A6 48.8, 2.3', 'Point 4: 0.5, 0.5', 'N 48 51.8584, E 2.2945', 'Point 48 51.8584, 2.2945']) {
    assert.equal((await convertLocation(input)).error, 'AMBIGUOUS_NUMBERS', input);
  }
  assert.equal((await convertLocation('10 rue de Rivoli, Paris')).error, 'ADDRESS_NOT_SUPPORTED');
});
