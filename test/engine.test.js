import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convertLocation, errorResult, MAX_INPUT_LENGTH } from '../src/engine.js';

const EIFFEL = [
  ['decimal degrees', '48.8584, 2.2945', 'decimal_standard'],
  // The map is centred 400 m away (@48.8559,2.29): the position is the one of the place (!3d…!4d…).
  ['Google Maps link', 'https://www.google.com/maps/place/Tour+Eiffel/@48.8559,2.29,15z/data=!4m6!3m5!1s0x47e66e2964e34e2d:0x8ddca9ee380ef7e0!8m2!3d48.8583701!4d2.2944813', 'google_3d4d'],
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

test('the centre of the map is never taken for the place a link names', async () => {
  const messages = {
    LINK_WITHOUT_POSITION: ['https://www.google.com/maps/place/Tour+Eiffel/@48.8583701,2.2944813,17z/data=!3m1!4b1',
      'www.google.com/maps/place/Tour+Eiffel/@48.8583701,2.2944813,17z',
      'Voici : https://www.google.com/maps/place/Tour+Eiffel/@48.8583701,2.2944813,17z merci',
      'https://www.google.com/maps/search/restaurant/@48.8583701,2.2944813,17z',
      'https://www.google.com/maps/dir/Paris/Lyon/@46.8000001,3.6000001,7z'],
    invalidLink: ['https://www.google.com/maps/place/X/@48.8583701,2.2944813,17z']
  };
  for (const [error, inputs] of Object.entries(messages)) {
    for (const input of inputs) {
      const r = await convertLocation(input);
      assert.deepEqual([r.ok, r.error], [false, error], input);
      assert.match(r.message, /coordinates of the place/, input);
    }
  }
  // A link to the map alone names no place: its centre is all it holds.
  assert.equal((await convertLocation('https://www.google.com/maps/@48.8583701,2.2944813,17z')).latitude, 48.85837);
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

test('an unexpected exception gives a known code, and any word can stand in a text', async () => {
  assert.deepEqual(errorResult('x is not iterable'), errorResult('DETECTION_FAILED'));
  // Names of JavaScript object properties.
  await assertPoints(['constructor 48.8584, 2.2945', '48.8584, 2.2945 toString', 'lat 48.8584 lon 2.2945 hasOwnProperty'].map((input) => [input, 48.8584, 2.2945]));
});

test('text without coordinates never gives a false point', async () => {
  // An older engine read several of these as two whole numbers (8, 4 / 48, 51 / 31, 1 / 12, 34).
  for (const input of ['8FW4V75V', '8FW4V75V+CCCCCCA', 'N48 51;;;;x', '31U DQ 1 1 1 1 1 x', 'CC 12 34', 'dessert', 'tester']) {
    assert.equal((await convertLocation(input)).ok, false, input);
  }
  // Whole numbers with coordinate words, decimals inside a sentence and a geohash are read.
  for (const [input, lat, lng] of [['48, 2', 48, 2], ['48°N 2°E', 48, 2], ['Lat 48, Lon 2', 48, 2], ['meet at 48.8584, 2.2945 tomorrow', 48.8584, 2.2945], ['9q9hvumn', 37.421923, -122.084026]]) {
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

async function assertPoints(cases) {
  for (const [input, lat, lng] of cases) {
    const r = await convertLocation(input);
    assert.ok(Math.abs(r.latitude - lat) < 1e-5 && Math.abs(r.longitude - lng) < 1e-5, `${input}: ${r.error || `${r.latitude}, ${r.longitude}`}`);
  }
}

async function assertRefused(error, inputs) {
  for (const input of inputs) {
    const r = await convertLocation(input);
    assert.equal(r.error, error, `${input}: ${r.latitude}, ${r.longitude}`);
  }
}

test('hemispheres keep their sign, wherever and however they are written', async () => {
  await assertPoints([
    ['S33.5 W70.5', -33.5, -70.5], ['S 33.5, W 70.5', -33.5, -70.5], ['s33.5 w70.5', -33.5, -70.5], ['S33 W70', -33, -70],
    ["N 48°51.5' E 2°17.7'", 48.858333, 2.295], ["S33°52.1' W70°30.5'", -33.868333, -70.508333],
    ['N 48° 51\' 30" E 2° 17\' 40"', 48.858333, 2.294444], ['S33 52 07 E151 12 33', -33.868611, 151.209167],
    ['33.5S 70.5W', -33.5, -70.5], ['33.5 S, 70.5 W', -33.5, -70.5], ['position 70.5W 33.5S', -33.5, -70.5],
    ['Lat 33.5S Lon 70.5W', -33.5, -70.5], ['lat S33.5 lon W70.5', -33.5, -70.5], ["lat N48°51.5' lon E2°17.7'", 48.858333, 2.295],
    ['Sud 33.5, Ouest 70.5', -33.5, -70.5], ['South 33.5, West 70.5', -33.5, -70.5], ['Nord 48.8584, Est 2.2945', 48.8584, 2.2945],
    ['70.5W 33.5S', -33.5, -70.5], ['E2.2945 N48.8584', 48.8584, 2.2945], ['33.8688 Sud, 151.2093 Est', -33.8688, 151.2093],
    ['S33,5 W70,5', -33.5, -70.5], ['N48,8584 E2,2945', 48.8584, 2.2945], ['Nord 48,8584 Est 2,2945', 48.8584, 2.2945],
    ['33.8568 degrees south, 151.2153 degrees east', -33.8568, 151.2153], ['34.6037 Sur, 58.3816 Oeste', -34.6037, -58.3816],
    ['33.8688 Süd, 151.2093 Ost', -33.8688, 151.2093], ['40.7128 kuzey, 74.006 batı', 40.7128, -74.006], ['٣٣٫٨٦٨٨ جنوبا، ١٥١٫٢٠٩٣ شرقا', -33.8688, 151.2093]
  ]);
  // What cannot be matched safely is refused, never read without its sign.
  await assertRefused('HEMISPHERE_NOT_READ', ['2.2945 Est 48.8584', 'Sud 33.5 70.5', '48.85, 2.29 S', '33.8688, 151.2093 Sud', '33.8688, 151.2093 South',
    'Sud 33.8688, 151.2093', '48.8584, 2.2945 Ouest', '40.7128, 74.0060 West', '34.6037, 58.3816 Sud Ouest']);
});

test('a south or a west the engine drops is refused, beside a number or with "hemisphere", "latitude", "longitude"', async () => {
  // The website engine reads each of these north and east.
  await assertRefused('HEMISPHERE_NOT_READ', ['S: 33.8688, 70.6693', 'Sydney (S) 33.8688, 151.2093', '33.8688, 70.6693 / S', '33.8688, 70.6693 Süd',
    '33.8688, 70.6693 Sur', '33.8688, 70.6693 güney', 'lat 33.8688-Sur, lon 70.6693-Oeste', 'latitud 33.4489 al sur, longitud 70.6693 al oeste',
    'lat 33.8688 al sur y lon 151.2093 al este', '٣٣٫٨٦٨٨، ١٥١٫٢٠٩٣ جنوب', 'S12E34W']);
  // A minus in words.
  await assertRefused('HEMISPHERE_NOT_READ', ['minus 33.8688, 151.2093', 'latitude moins 33.8688, longitude 151.2093', 'menos 34.6037, 58.3816', 'negative 33.8688, 151.2093',
    'eksi 33.8688, 151.2093', 'минус 33.8688, 151.2093', 'latitude négative : 33.8688, longitude 151.2093']);
  // A name on the line below the numbers: the website engine reads -2.19 here.
  await assertRefused('HEMISPHERE_NOT_READ', ['Latitude: 41.3684\nLongitude: 2.1900\nW Barcelona', 'Latitude: 51.2093\nLongitude: 3.2247\nWest-Vlaanderen',
    'Longitude: 2.2945\nLatitude: 48.8584\nSouth entrance', 'Lat 43.2965, Long 5.3698\nW 15 kn']);
  await assertPoints([['Latitude: 40.7128\nN\nLongitude: 74.0060\nW', 40.7128, -74.006], ['Latitude: 40.7128 N\nLongitude: 74.0060 W\nWest Side', 40.7128, -74.006]]);
  await assertRefused('HEMISPHERE_NOT_READ', ['hémisphère sud', '(hémisphère sud)', 'dans l\'hémisphère sud', ', hémisphère ouest', '(latitude sud)', '(longitude ouest)', 'Latitude: South',
    '(both South and West)', '(Südhalbkugel)', 'emisfero sud', 'southern hemisphere', 'en el hemisferio sur', '(hemisfério sul)', '(نصف الكرة الجنوبي)', '(южное полушарие)', 'güney yarım küre',
    'hemisferio austral', 'longitud occidental', '(lintang selatan)', 'SW', 'southwest', 'suroeste', 'northwest', 'auf der Südhalbkugel', 'latitudes sud',
    '(nord, ouest)', '(N, W)', '(north-west)', '(sud-est)', 'à l\'ouest', 'à l\'ouest de Greenwich', '(west of Greenwich)', '(longitude is west)', '(S, west of Sydney)', 'au sud de l\'équateur', 'südlich des Äquators',
    // Capitals, an accent apart from its letter (the name of a Mac file), the apostrophe that is a letter, invisible characters, wide and bold letters.
    'À L\'OUEST DE GREENWICH', 'DANS L\'HÉMISPHÈRE SUD', '(LONGITUDE IS WEST)', '(hémisphère sud)'.normalize('NFD'), 'à l\'ouest'.normalize('NFD'), 'à lʼouest', '(hémi\u00adsphère sud)', 'latitude\u200bsud', 'Ｗ', '𝐖',
    // Two directions joined by "and", a direction away from its number, a line of the globe, a city in between.
    '(N and W)', '(north and west)', 'nord et ouest', 'Nord und West', 'au nord et à l\'ouest', '(longitude à l\'ouest)', 'degrees to the west',
    'in Argentina, south of the equator', ', Buenos Aires, à l\'ouest de Greenwich', 'Buenos Aires (S, W)', '- respectively south and west', ', first south, second west', 'vers l\'ouest', '(S x W)', '(S-lat, W-long)',
    // Small letters, quoted letters, words that are also prepositions: directions again, side by side.
    '(s, w)', '(e, s)', 's/w', '[s w]', '(s and w)', '« s », « w »', 'este, w', '(\'S\', \'W\')', '(`S`, `W`)', 'sur oeste', 'sul leste', 'nord og vest', 'Buenos Aires kuzey ve batı',
    // A country, a region or a building named after a direction: the numbers may have lost their sign.
    'South America', '(Amérique du Sud)', '(S-Amerika)', 'in the south of Argentina', 'dans le sud de l\'Argentine', 'Hotel W', 'South gate', 'côté sud', '(Gare de l\'Ouest)']
    .map((words) => `34.6037, 58.3816 ${words}`));
  // One direction in words, the other number with its sign or alone.
  await assertRefused('HEMISPHERE_NOT_READ', ['Southern Hemisphere: 34.6037, 58.3816', 'Hémisphère Sud : 34.6037, 58.3816', 'Latitud Sur 33.8688, Longitud -70.6693', 'latitud sur 33.8688, longitud -70.6693',
    'Latitude Sul 23.5505, Longitude -46.6333', 'Südliche Breite 33.8688, Länge 151.2093', 'südlicher Breite 33.8688, Länge -70.6693', 'Güney enlemi: 33.8688, Boylam: 70.6693', 'Enlem 33.8688, Batı boylamı 70.6693',
    'South latitude 33.8688, longitude 151.2093', 'Sur 33.8688, -70.6693', 'LATITUD SUR 34.6037, LONGITUD -58.3816', 'Южная широта 33.8688, долгота 151.2093',
    'Latitudine sudică 33.8688, longitudine 151.2093', 'Latitudine sudica 33.8688, longitudine 151.2093', 'Déli szélesség 33.8688, hosszúság 151.2093', 'Sydney S lat 33.8688 E long 151.2093',
    'S latitude and W longitude: 33.4489, 70.6693', 'Latitude 33.8688, Longitude 151.2093 (south-east)',
    'New York is west of Greenwich: 40.7128, 74.0060', 'lat: 40.7128\nlat_ref: N\nlon: 74.0060\nlon_ref: W', 'Cape Town, South Africa: 33.9249, 18.4241', 'S Africa 33.9249, 18.4241',
    'lat: 40.7128\nlat_ref: n\nlon: 74.0060\nlon_ref: w', 's, e: 33.8688, 151.2093', 'este, w lat 40.7128, lon 74.0060', 'New York nord, vest 40.7128, 74.0060', 'Südafrika: 33.9249, 18.4241',
    'Buenos Aires (s, w): lat 34°36\'13" lon 58°22\'54"', 'lat 33°52\'8" lon 151°12\'33" (e, s)',
    'Afrique de l\'Ouest : 14.7167, 17.4677', 'dans l\'ouest de la France : 47.2184, 1.5536', ...['Latitude: 6 deg 09 min 15.3 secS / Long. 106 deg 56 min 59.9 secE', '40.7128 degN, 74.006 degW'].flatMap((input) => [input, input.toUpperCase()]), '33 deg 56 min 48.8 secS; 18 deg 42 min 48.4 sec']);
  await assertRefused('AMBIGUOUS_NUMBERS', ['N 48 E 2, 35', 'S 33 W 70, 12']);
  // A preposition and "beside a place" are not hemispheres.
  await assertPoints(['48.8584, 2.2945 sur la carte', 'Rendez-vous sur 48.8584, 2.2945', 'lat 48.8584, long 2.2945 südlich von Berlin',
    'RDV au sud de Paris : 48.8584, 2.2945', 'Port Sud 48.8584 N 2.2945 E', 'to the west of Paris: 48.8584, 2.2945', 'S-Bahn: 48.8584, 2.2945', 'LAT 48.8584, LON 2.2945, 10 MINS WALK',
    'plus ou moins 48.8584, 2.2945', 'más o menos 48.8584, 2.2945', 'Calle Mayor s/n, 48.8584, 2.2945', 'a praça e o museu, 48.8584, 2.2945', '48.8584, 2.2945, c\'est sur la rive gauche', 'Gare de l\'Est, sur la gauche : 48.8584, 2.2945',
    '48° 51 min 30.24 s N, 2° 17 min 40.2 s E', 'Mme S. Martin : 48° 51.504\'n 2° 17.67\'e', 'O Porto 48°51.504\'N 2°17.67\'E',
    'Latitude sur la carte : 48.8584, longitude : 2.2945', '48.8584, 2.2945 à l\'ouest de Paris', '48.8584, 2.2945 (sud-est de Paris)',
    '48.8584, 2.2945 À L\'OUEST DE PARIS', '48.8584, 2.2945 au nord et à l\'ouest de Paris', '48.8584, 2.2945, longitude au sud de Paris', 'Rendez-vous à l\'entrée : 48.8584, 2.2945'.normalize('NFD')].map((input) => [input, 48.8584, 2.2945]));
});

test('a point that changes with the language is refused', async () => {
  // O is west in French and east in German; "w" is west in English and "in" in Polish; "sur" is south in Spanish and "on" in French.
  await assertRefused('DEPENDS_ON_LANGUAGE', ['48°38\'8"N 1°30\'40"O', '52.5200 N, 13.4050 O', 'N 52.5200 O 13.4050',
    'lat 52.2297, long 21.0122 w Warszawie', 'long 2.1686, lat 41.3874 sur 3 km']);
  assert.match((await convertLocation('52.5200 N, 13.4050 O')).message, /N, S, E or W/);
  await assertPoints([['48°38\'8"N 1°30\'40"W', 48.635556, -1.511111], ['48.6361 Nord, 1.5115 Ouest', 48.6361, -1.5115], ['52.5200 Nord, 13.4050 Ost', 52.52, 13.405]]);
});

test('minutes are never dropped, nor taken for degrees', async () => {
  // The website engine reads 51.8584, 2.2945 then 30, 2.295 then 48.8584, 2 then 33, 52.1 and 14.169, -32.233 here.
  await assertRefused('MINUTES_NOT_READ', ['48 51.8584 N, 2.2945 E', '48° 51.8584 N, 2.2945 E', '48 51 30N, 2.295E', '48°51 30 N, 2.295 E',
    'lat 48.8584, lon 2 17.7', 'lat 48.8584N, lon 2 deg 17.7 minE', "lat 33 52.1' lon 151:12:36",
    "40d 14.169' N, 3d 32.233' W", "33D 52.128' S, 151D 12.558' E", "40o 14.169' N, 3o 32.233' W", "40Â° 42.768' N, 74Â° 0.360' W",
    "40gr. 42.768' N, 74gr. 0.360' W", "40d:14.169' N, 3d:32.233' W", "40$^\\circ$ 42.768' N, 74$^\\circ$ 0.360' W"]);
  // One number in degrees, minutes and seconds, the other written in another way: the engine keeps 30.2, 17 or 51.5, or drops 40.2 seconds.
  await assertRefused('MINUTES_NOT_READ', ["48° 51' 30.2 N, 12.4964 E", "48°51'30.2N, 2.2945E", '48:51:30.2 N, 2° E', '48-51-30.2 N; 2° E', "48° 51' N, 2d 17 E",
    "33° 52' S, 151d 12 E", '48.8584 N, 2d 17 E', '48.8584 N,2d 17 E', "N48° 51' / E2° 17 40.2", 'lat 48 51.5, lon 2:17:40', 'Lat=48 51.5\nLong=2:17:40']);
  await assertPoints([["48° 51' N, 2° 17 E", 48.85, 2.283333], ["48° 51' N, 2deg 17 E", 48.85, 2.283333], ['1:48.8584 N 2.2945 E 35.5', 48.8584, 2.2945],
    // A time or a date after the minutes is no second.
    ...['10:30', '10h30', '24/12/2026', '24-12-2026'].map((when) => [`N48°51 E2°17 ${when}`, 48.85, 2.283333])]);
  await assertPoints([['48 51.5 N 2 17.7 E', 48.858333, 2.295], ['48°51.5, 2°17.7', 48.858333, 2.295], ['lat 48.8584, lon 2.2945, 06 12 34 56 78', 48.8584, 2.2945],
    ['48.8584, 2.2945 (48° 51\' 30" N, 2° 17\' 40" E)', 48.858333, 2.294444]]);
});

test('whole numbers with N, S, E or W can be a street: the degree sign decides', async () => {
  // Streets of Utah and Idaho, with or without the town: the website engine reads the first one in Siberia.
  await assertRefused('STREET_OR_DEGREES', ['55 N 100 E, Logan, UT 84321', 'Give me a Waze link to 55 N 100 E, Logan, UT 84321', '80 S 100 E, Provo, UT 84606',
    '75 N 100 W, Brigham City, UT 84302', 'Suite 12 N, 45 E Main St', '55 N 100 E #3', '55 N,100 E, Logan', 'cyclone near 15 S 100 E',
    '55 N 100 E', '55 North 100 East', '(48 N, 2 E)', '48N 2E', 'Lat: 55 N 100 E, Logan', '55 N 100 E, running late, long day',
    'What is the latitude and longitude of 55 N 100 E, Logan, UT 84321?', 'lat/long of 75 N 100 W, Brigham City, UT', '55 N 100 E, Logan, 20°C',
    '75 N 100 W, Logan. High of 75°F today']);
  assert.match((await convertLocation('55 N 100 E, Logan')).message, /street address.*55° N, 100° E/);
  await assertPoints([['48.0 N, 2.0 E', 48, 2], ['lat 48 N, lon 2 E', 48, 2], ['lat N 48, lon E 2', 48, 2], ['33 S latitude, 151 E longitude', -33, 151], ['48° N, 2° E, Paris', 48, 2], ['cyclone near 15.5 S 100.2 E', -15.5, 100.2],
    ['33 degrees south, 151 degrees east, Sydney', -33, 151], ['33 Grad Süd, 151 Grad Ost', -33, 151], ['33 градуса юг, 151 градус восток', -33, 151]]);
});

test('a position inside a text is read; extra numbers or positions are refused', async () => {
  await assertPoints(['Rendez-vous: 48.8584, 2.2945 devant la tour', "l'adresse est 48.8584, 2.2945", '48.8584, 2.2945, alt 35', '48.8584, 2.2945, alt 35.5',
    'Lat 48.8584 Long 2.2945 115 feet', 'Altitude 35.2 Latitude 48.8584 Longitude 2.2945', '<wpt lat="48.8584" lon="2.2945">',
    '{"type":"Point","coordinates":[2.2945,48.8584]}', `48.8584${'0'.repeat(40)}, 2.2945`].map((input) => [input, 48.8584, 2.2945]));
  await assertPoints([['lat 48 lon 2 zoom 17', 48, 2], ['WGS84 Lat 48, Long 2', 48, 2]]);
  // The website engine reads the first of two positions.
  await assertRefused('SEVERAL_POSITIONS', ['entre 48.1234, 2.1234 et 47.1234, 1.1234', '48.8584 N 2.2945 E, 45.4642 N 9.19 E', 'Lat 48.8584 Long 2.2945\nLat 45.4642 Long 9.19',
    '48°51\'30"N 2°17\'40"E, 40°42\'46"N 74°0\'22"W', '48°51\'30"N 2°17\'40"E, 48°51\'38"N 2°20\'15"E', '<trkpt lat="48.8584" lon="2.2945"/><trkpt lat="45.4642" lon="9.19"/>',
    '48°51.504\'N 2°17.670\'E, 48°51.600\'N 2°17.800\'E', '41N 29E / 42N 8E', 'Lyon (45.768 N 4.83 E) Lyon 2 (45.768 N 4.826 E)',
    '48.8584 N 2.2945 E and 45.4642, 9.19', 'POINT(2.2945 48.8584), POINT(9.19 45.4642)', '<coordinates>2.2945,48.8584,0 9.19,45.4642,0</coordinates>']);
  // One position with other numbers around it, or written twice, stays one position.
  await assertPoints(['N 48° 51.504 E 002° 17.670', '48 51.504, 2 17.670', 'Lat 48.8584 Long 2.2945 alt 35.123', '48°51.504\'N 2°17.670\'E, 48.8584, 2.2945', '48.8584 N 2.2945 E = 48°51\'30.24"N 2°17\'40.2"E',
    'N7 N48.8584 E2.2945, 2.5 km', '0.5 km 48.8584 N, 2.2945 E 30 s', '12.5 °C, 3.2 m/s, 48.8584 N 2.2945 E', 'Lat 48.8584 Long 2.2945, latest update 12.5, version 3.2',
    'POINT(2.2945 48.8584)', '<coordinates>2.2945,48.8584,35.5</coordinates>'].map((input) => [input, 48.8584, 2.2945]));
  await assertRefused('AMBIGUOUS_NUMBERS', ['A6 48.8, 2.3', 'Point 4: 0.5, 0.5', 'Point 3: 48.8584, 2.2945', 'Point 48 51.8584, 2.2945']);
  // "est" is "is" in French, and "east".
  await assertRefused('HEMISPHERE_NOT_READ', ['48.8584, 2.2945 est la tour']);
  await assertRefused('ADDRESS_NOT_SUPPORTED', ['10 rue de Rivoli, Paris', 'Bus 12 34']);
});
