/**
 * GPSwitch Geo Codecs : UTM, MGRS, Plus Code (Open Location Code), Geohash.
 * Fonctions pures, sans DOM ni reseau, sans dependance.
 *
 * UTM : serie de Kruger (Karney 2011, ordre 6) sur l'ellipsoide WGS84.
 * Plus Code : algorithme de la specification Open Location Code, adapte de
 *   https://github.com/google/open-location-code (Apache License 2.0,
 *   Copyright 2014 Google Inc.). Licence : http://www.apache.org/licenses/LICENSE-2.0
 *   Adaptation locale : arithmetique entiere, encodage, decodage et reconstruction locale.
 * @version 1.0.0
 */

// simplicity-justified: espace de noms (IIFE) regroupant des fonctions pures de moins de 25 lignes ; le seuil compte l'enveloppe entiere (tables de coefficients incluses), pas une fonction.
const GeoCodecs = (() => {
    const A_WGS84 = 6378137;
    const F_WGS84 = 1 / 298.257223563;
    const K0 = 0.9996;
    const BANDS = 'CDEFGHJKLMNPQRSTUVWX';
    const RAD = Math.PI / 180;

    // Coefficients de la serie de Kruger, lignes j = 1..6, colonnes n^1..n^6.
    const ALPHA = [
        [1 / 2, -2 / 3, 5 / 16, 41 / 180, -127 / 288, 7891 / 37800],
        [0, 13 / 48, -3 / 5, 557 / 1440, 281 / 630, -1983433 / 1935360],
        [0, 0, 61 / 240, -103 / 140, 15061 / 26880, 167603 / 181440],
        [0, 0, 0, 49561 / 161280, -179 / 168, 6601661 / 7257600],
        [0, 0, 0, 0, 34729 / 80640, -3418889 / 1995840],
        [0, 0, 0, 0, 0, 212378941 / 319334400]
    ];
    const BETA = [
        [1 / 2, -2 / 3, 37 / 96, -1 / 360, -81 / 512, 96199 / 604800],
        [0, 1 / 48, 1 / 15, -437 / 1440, 46 / 105, -1118711 / 3870720],
        [0, 0, 17 / 480, -37 / 840, -209 / 4480, 5569 / 90720],
        [0, 0, 0, 4397 / 161280, -11 / 504, -830251 / 7257600],
        [0, 0, 0, 0, 4583 / 161280, -108847 / 3991680],
        [0, 0, 0, 0, 0, 20648693 / 638668800]
    ];
    const DELTA = [
        [2, -2 / 3, -2, 116 / 45, 26 / 45, -2854 / 675],
        [0, 7 / 3, -8 / 5, -227 / 45, 2704 / 315, 2323 / 945],
        [0, 0, 56 / 15, -136 / 35, -1262 / 105, 73814 / 2835],
        [0, 0, 0, 4279 / 630, -332 / 35, -399572 / 14175],
        [0, 0, 0, 0, 4174 / 315, -144838 / 6237],
        [0, 0, 0, 0, 0, 601676 / 22275]
    ];

    const N = F_WGS84 / (2 - F_WGS84);
    const RECT_A = A_WGS84 / (1 + N) * (1 + N * N / 4 + Math.pow(N, 4) / 64 + Math.pow(N, 6) / 256);
    const series = (rows) => rows.map(row => row.reduce((s, c, k) => s + c * Math.pow(N, k + 1), 0));
    const ALPHA_N = series(ALPHA);
    const BETA_N = series(BETA);
    const DELTA_N = series(DELTA);

    // ---------- UTM ----------

    const centralMeridian = (zone) => (zone - 1) * 6 - 180 + 3;

    /** Numero de zone UTM, avec les exceptions de la Norvege et du Svalbard. */
    function utmZone(lat, lng) {
        let zone = Math.min(60, Math.floor((lng + 180) / 6) + 1);
        if (lat >= 56 && lat < 64 && lng >= 3 && lng < 12) return 32;
        if (lat >= 72 && lat < 84) {
            if (lng >= 0 && lng < 9) zone = 31;
            else if (lng >= 9 && lng < 21) zone = 33;
            else if (lng >= 21 && lng < 33) zone = 35;
            else if (lng >= 33 && lng < 42) zone = 37;
        }
        return zone;
    }

    /** Lettre de bande de latitude, ou '' hors de -80..84 (zones polaires UPS). */
    function utmBand(lat) {
        if (lat < -80 || lat > 84) return '';
        return BANDS.charAt(Math.min(Math.floor((lat + 80) / 8), BANDS.length - 1));
    }

    /** lat/lng -> easting/northing metriques dans une zone donnee (Kruger). */
    function forwardUtm(lat, lng, zone) {
        const phi = lat * RAD;
        const omega = (lng - centralMeridian(zone)) * RAD;
        const c = 2 * Math.sqrt(N) / (1 + N);
        const s = Math.sin(phi);
        const t = Math.sinh(Math.atanh(s) - c * Math.atanh(c * s));
        const xi = Math.atan2(t, Math.cos(omega));
        const eta = Math.atanh(Math.sin(omega) / Math.hypot(1, t));
        let x = eta, y = xi;
        ALPHA_N.forEach((a, i) => {
            const j = 2 * (i + 1);
            x += a * Math.cos(j * xi) * Math.sinh(j * eta);
            y += a * Math.sin(j * xi) * Math.cosh(j * eta);
        });
        return { easting: 500000 + K0 * RECT_A * x, northing: K0 * RECT_A * y + (lat < 0 ? 1e7 : 0) };
    }

    /** easting/northing -> lat/lng (Kruger inverse). */
    function inverseUtm(zone, easting, northing, south) {
        const xi = (northing - (south ? 1e7 : 0)) / (K0 * RECT_A);
        const eta = (easting - 500000) / (K0 * RECT_A);
        let xiP = xi, etaP = eta;
        BETA_N.forEach((b, i) => {
            const j = 2 * (i + 1);
            xiP -= b * Math.sin(j * xi) * Math.cosh(j * eta);
            etaP -= b * Math.cos(j * xi) * Math.sinh(j * eta);
        });
        const chi = Math.asin(Math.sin(xiP) / Math.cosh(etaP));
        const phi = DELTA_N.reduce((p, d, i) => p + d * Math.sin(2 * (i + 1) * chi), chi);
        const lam = Math.atan2(Math.sinh(etaP), Math.cos(xiP));
        return { lat: phi / RAD, lng: centralMeridian(zone) + lam / RAD };
    }

    /** Texte UTM "31U 448251E 5412678N" (metres arrondis). */
    function formatUtm(lat, lng) {
        const zone = utmZone(lat, lng);
        const { easting, northing } = forwardUtm(lat, lng, zone);
        return `${zone}${utmBand(lat)} ${Math.round(easting)}E ${Math.round(northing)}N`;
    }

    function checkUtmRange(zone, band, easting, northing) {
        const south = band < 'N';
        const ok = Number.isInteger(zone) && zone >= 1 && zone <= 60 && BANDS.includes(band) &&
            easting >= 100000 && easting <= 900000 &&
            (south ? northing >= 1000000 && northing <= 10000000 : northing >= 0 && northing <= 9400000);
        if (!ok) throw new Error('invalidUtm');
        return south;
    }

    /** Controle que la latitude decodee tombe dans la bande annoncee (marge 0.01 deg). */
    function checkBand(lat, band) {
        const lo = BANDS.indexOf(band) * 8 - 80;
        const hi = band === 'X' ? 84 : lo + 8;
        if (lat < lo - 0.01 || lat > hi + 0.01) throw new Error('invalidUtm');
    }

    /** UTM (zone, bande, E, N) -> {lat, lng}. Leve Error('invalidUtm'). */
    function utmToLatLng(zone, band, easting, northing) {
        const b = String(band).toUpperCase();
        const south = checkUtmRange(zone, b, easting, northing);
        const p = inverseUtm(zone, easting, northing, south);
        checkBand(p.lat, b);
        return p;
    }

    // ---------- MGRS ----------

    const MGRS_COLS = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'];
    const MGRS_ROWS = 'ABCDEFGHJKLMNPQRSTUV';

    const rowShift = (zone) => (zone % 2 === 0 ? 5 : 0);

    /** Northing minimal d'une bande, arrondi au 100 km inferieur. */
    function bandMinNorthing(zone, band) {
        const lat = BANDS.indexOf(band) * 8 - 80;
        const cm = centralMeridian(zone);
        const n = [cm - 3, cm, cm + 3].map(l => forwardUtm(lat, l, zone).northing);
        return Math.floor(Math.min(...n) / 1e5) * 1e5;
    }

    /** Texte MGRS (precision 1 = 10 km ... 5 = 1 m). */
    function formatMgrs(lat, lng, digits = 5) {
        const zone = utmZone(lat, lng);
        const { easting, northing } = forwardUtm(lat, lng, zone);
        const col = MGRS_COLS[(zone - 1) % 3].charAt(Math.floor(easting / 1e5) - 1);
        const row = MGRS_ROWS.charAt((Math.floor(northing / 1e5) + rowShift(zone)) % 20);
        const cut = (v) => String(Math.floor((v % 1e5) / Math.pow(10, 5 - digits))).padStart(digits, '0');
        return `${String(zone).padStart(2, "0")}${utmBand(lat)}${col}${row}${digits ? cut(easting) + cut(northing) : ''}`;
    }

    function mgrsSquare(zone, square) {
        const colIdx = MGRS_COLS[(zone - 1) % 3].indexOf(square.charAt(0));
        const rowIdx = MGRS_ROWS.indexOf(square.charAt(1));
        if (colIdx < 0 || rowIdx < 0) throw new Error('invalidMgrs');
        return { e100: (colIdx + 1) * 1e5, rowBase: ((rowIdx - rowShift(zone) + 20) % 20) * 1e5 };
    }

    /** MGRS -> {lat, lng} du centre de la cellule. digits : chaine paire de 2 a 10 chiffres. */
    function mgrsToLatLng(zone, band, square, digits) {
        const b = String(band).toUpperCase();
        if (!Number.isInteger(zone) || zone < 1 || zone > 60 || !BANDS.includes(b)) throw new Error('invalidMgrs');
        const k = digits.length / 2;
        if (!Number.isInteger(k) || k < 1 || k > 5) throw new Error('invalidMgrs');
        const sq = mgrsSquare(zone, String(square).toUpperCase());
        const size = Math.pow(10, 5 - k);
        const easting = sq.e100 + Number(digits.slice(0, k)) * size + size / 2;
        let northing = sq.rowBase + Number(digits.slice(k)) * size + size / 2;
        const min = bandMinNorthing(zone, b);
        while (northing + size < min) northing += 2e6;
        return utmToLatLng(zone, b, easting, northing);
    }

    // ---------- Plus Code (Open Location Code) ----------

    const OLC_ALPHABET = '23456789CFGHJMPQRVWX';
    const OLC_LAT_UNITS = 25e6;      // unites par degre, precision finale (15 chiffres)
    const OLC_LNG_UNITS = 8192000;
    const OLC_FULL = /^[2-9CFGHJMPQRVWX]{8}\+[2-9CFGHJMPQRVWX]{2,7}$/;
    const OLC_SHORT = /^[2-9CFGHJMPQRVWX]{2,6}\+[2-9CFGHJMPQRVWX]{2,7}$/;

    /** 'full', 'short' ou 'invalid'. */
    function plusCodeKind(code) {
        const c = String(code).toUpperCase();
        if (OLC_FULL.test(c)) return olcFirstDigitsOk(c) ? 'full' : 'invalid';
        return OLC_SHORT.test(c) ? 'short' : 'invalid';
    }

    // Open Location Code, recoverNearest. Les chiffres omis se déduisent d'une
    // référence proche. À la limite d'une cellule, le préfixe voisin peut être plus proche.
    function recoverNearest(code, lat, lng) {
        const missing = 8 - code.indexOf('+');
        if (plusCodeKind(code) !== 'short' || missing % 2 !== 0 || (lat === 0 && lng === 0) ||
            !Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180) {
            throw new Error('invalidPlusCode');
        }
        const prefix = encodePlusCode(lat, lng).slice(0, missing);
        const area = decodePlusCode(prefix + code);
        const step = Math.pow(20, 2 - missing / 2);
        const nearest = (value, ref) => Math.abs(ref - value) > step / 2
            ? value + Math.sign(ref - value) * step : value;
        const y = nearest(area.lat, lat);
        const x = nearest(area.lng, lng === 180 ? -180 : lng);
        const full = encodePlusCode(Math.abs(y) <= 90 ? y : area.lat, x, missing + code.length - 1);
        if (!full.endsWith(code.toUpperCase())) throw new Error('invalidPlusCode');
        return full;
    }

    /** Le point est-il dans la zone affichée par un lien ({ lat, lng, meters }) ? */
    function isInView(point, view) {
        const north = (point.lat - view.lat) * 111320;
        const east = ((point.lng - view.lng + 540) % 360 - 180) * 111320 * Math.cos(view.lat * Math.PI / 180);
        return Math.hypot(north, east) <= view.meters;
    }

    function olcFirstDigitsOk(code) {
        return OLC_ALPHABET.indexOf(code.charAt(0)) <= 8 && OLC_ALPHABET.indexOf(code.charAt(1)) <= 17;
    }

    /** Code complet a 10 chiffres (+ grille jusqu'a 15). Ex. 8FW4V75V+9Q. */
    function encodePlusCode(lat, lng, length = 10) {
        const maxLat = 180 * OLC_LAT_UNITS, maxLng = 360 * OLC_LNG_UNITS;
        let latVal = Math.floor(Math.round((Math.min(90, Math.max(-90, lat)) + 90) * OLC_LAT_UNITS * 1e6) / 1e6);
        let lngVal = Math.floor(Math.round((lng + 180) * OLC_LNG_UNITS * 1e6) / 1e6);
        latVal = Math.min(Math.max(latVal, 0), maxLat - 1);
        lngVal = ((lngVal % maxLng) + maxLng) % maxLng;
        let code = '';
        for (let i = 0; i < 5; i++) {
            code = OLC_ALPHABET.charAt((latVal % 5) * 4 + (lngVal % 4)) + code;
            latVal = Math.floor(latVal / 5);
            lngVal = Math.floor(lngVal / 4);
        }
        for (let i = 0; i < 5; i++) {
            code = OLC_ALPHABET.charAt(latVal % 20) + OLC_ALPHABET.charAt(lngVal % 20) + code;
            latVal = Math.floor(latVal / 20);
            lngVal = Math.floor(lngVal / 20);
        }
        const digits = code.slice(0, Math.max(2, Math.min(15, length))).padEnd(8, '0');
        return digits.slice(0, 8) + '+' + digits.slice(8);
    }

    /** Plus Code complet -> {lat, lng, latLo, latHi, lngLo, lngHi}. Leve Error('invalidPlusCode'). */
    function decodePlusCode(code) {
        const c = String(code).toUpperCase();
        if (plusCodeKind(c) !== 'full') throw new Error('invalidPlusCode');
        const digits = c.replace('+', '');
        let latU = 0, lngU = 0, latSize = 0, lngSize = 0;
        for (let i = 0; i < Math.min(digits.length, 10); i += 2) {
            latSize = OLC_LAT_UNITS * Math.pow(20, 1 - i / 2);
            lngSize = OLC_LNG_UNITS * Math.pow(20, 1 - i / 2);
            latU += OLC_ALPHABET.indexOf(digits.charAt(i)) * latSize;
            lngU += OLC_ALPHABET.indexOf(digits.charAt(i + 1)) * lngSize;
        }
        for (let i = 10; i < digits.length; i++) {
            const idx = OLC_ALPHABET.indexOf(digits.charAt(i));
            latSize = latSize / 5;
            lngSize = lngSize / 4;
            latU += Math.floor(idx / 4) * latSize;
            lngU += (idx % 4) * lngSize;
        }
        return olcArea(latU, lngU, latSize, lngSize);
    }

    function olcArea(latU, lngU, latSize, lngSize) {
        const latLo = latU / OLC_LAT_UNITS - 90, lngLo = lngU / OLC_LNG_UNITS - 180;
        const latHi = (latU + latSize) / OLC_LAT_UNITS - 90, lngHi = (lngU + lngSize) / OLC_LNG_UNITS - 180;
        return { lat: (latLo + latHi) / 2, lng: (lngLo + lngHi) / 2, latLo, latHi, lngLo, lngHi };
    }

    // ---------- Geohash ----------

    const GEOHASH_ALPHABET = '0123456789bcdefghjkmnpqrstuvwxyz';

    /** Geohash -> {lat, lng} du centre de la cellule. Leve Error('invalidGeohash'). */
    function decodeGeohash(hash) {
        const h = String(hash).toLowerCase();
        if (!/^[0-9b-hjkmnp-z]{1,12}$/.test(h)) throw new Error('invalidGeohash');
        const lat = [-90, 90], lng = [-180, 180];
        let evenBit = true;
        for (const ch of h) {
            const idx = GEOHASH_ALPHABET.indexOf(ch);
            for (let mask = 16; mask >= 1; mask >>= 1) {
                const range = evenBit ? lng : lat;
                const mid = (range[0] + range[1]) / 2;
                if (idx & mask) range[0] = mid; else range[1] = mid;
                evenBit = !evenBit;
            }
        }
        return { lat: (lat[0] + lat[1]) / 2, lng: (lng[0] + lng[1]) / 2, latErr: (lat[1] - lat[0]) / 2, lngErr: (lng[1] - lng[0]) / 2 };
    }

    // ---------- Identifiant de fiche Google Maps ----------

    /**
     * « 0x<cellule>:0x<cid> » (ftid, data=!1s) ou cid décimal -> identifiant ChIJ… de l'API Google, sinon null.
     * Format : champ 1 (longueur 18) contenant deux entiers de 64 bits, petit-boutistes. Le cid suffit au lieu.
     */
    function googlePlaceId(ref) {
        const m = /^(?:0x([0-9a-f]{1,16}):0x([0-9a-f]{1,16})|(\d{1,20}))$/i.exec(ref);
        if (!m) return null;
        const cid = m[3] ? BigInt(m[3]).toString(16) : m[2];
        if (cid.length > 16 || /^0+$/.test(cid)) return null;
        const bytes = hex => hex.padStart(16, '0').match(/../g).reverse().map(h => parseInt(h, 16));
        const raw = [0x0a, 0x12, 0x09, ...bytes(m[1] || '0'), 0x11, ...bytes(cid)];
        return btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    const fold = word => word.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l').replace(/ı/g, 'i');
    const bare = word => word.toLowerCase().normalize('NFC').replace(/\p{M}/gu, '');
    // Unités, directions et axes en toutes lettres : les neuf langues du site, puis indonésien, malais, néerlandais, chinois et japonais ;
    // en seconde ligne, d'autres langues où l'axe est écrit devant le nombre.
    const SIGNS = new Map(Object.entries({
        '°': 'deg degree degrees degré degrés grado grados gradi grad grau graus stopień stopnie stopni derece درجة derajat darjah graden 度 '
            + 'градус градуса градусов 도',
        "'": 'min mins minute minutes minuto minutos minuti minuten minut minuta minuty dakika دقيقة menit minit minuut 分 '
            + 'минута минуты минут 분',
        '"': 'sec secs second seconds seconde secondes segundo segundos secondo secondi sekunde sekunden sekunda sekundy sekund saniye ثانية detik saat seconden 秒 '
            + 'секунда секунды секунд 초',
        N: 'nord north norte norden nördl nördlich nördliche nördlicher pn płn północ północna północnej kuzey شمال شمالا ش utara lu noord noorderbreedte nb 北纬 北緯 '
            + 'شمالي شمالی nordlig nordlige severní северной северная північної север 북위 उत्तर เหนือ βόρεια βόρειο '
            + 'északi pohjoinen pohjoista sjever sjeverna severna severná північ північна noordelijk norr сев צפון উত্তর 北 북',
        S: 'sud south sur sul süd süden südl südlich südliche südlicher pd płd południe południowa południowej güney جنوب جنوبا ج selatan ls zuid zuiderbreedte zb 南纬 南緯 '
            + 'جنوبي جنوبی syd sydlig sydlige jižní южной южная південної юг 남위 दक्षिण ใต้ νότια νότιο '
            + 'eteläinen eteläistä južna južná південь південна zuidelijk söder sørlig юж דרום দক্ষিণ 南 남',
        E: 'est east este leste ost osten östl östlich östliche östlicher wsch wschód wschodnia wschodniej doğu شرق شرقا ق timur bt oost oosterlengte ol 东经 東經 東経 '
            + 'شرقي شرقی øst østlig østlige östlig východní восточной восточная східної восток 동경 पूर्व ตะวันออก ανατολικά ανατολικό '
            + 'keleti itäinen itäistä istok istočna vzhod vzhodna východ východná схід східна oostelijk öst öster вост מזרח পূর্ব 东 東 동',
        W: 'ouest west oeste ovest westen westl westlich westliche westlicher zach zachód zachodnia zachodniej batı غرب غربا غ barat bb westerlengte wl 西经 西經 西経 '
            + 'غربي غربی vest vestlig vestlige väst västlig západní западной западная західної запад 서경 पश्चिम ตะวันตก δυτικά δυτικό '
            + 'nyugati läntinen läntistä zapad zapadna zahod zahodna západ západná захід західна westelijk väster зап מערב পশ্চিম 西 서',
        lat: 'lat latitude latitud latitudine breite breitengrad szerokość szer enlem enlemi عرض العرض lintang breedte breedtegraad 纬度 緯度 '
            + 'breddegrad breddgrad leveysaste šířka szélesség širina широта широты широти ширина πλάτος רוחב अक्षांश অক্ষাংশ ละติจูด 위도',
        lng: 'lng lon long longitude longitud longitudine länge längengrad długość dł boylam boylamı طول الطول bujur lengte lengtegraad 经度 經度 経度 '
            + 'lengdegrad længdegrad längdgrad pituusaste délka dĺžka hosszúság dužina dolžina долгота долготы довгота довготи дължина μήκος אורך देशांतर দ্রাঘিমাংশ ลองจิจูด ลองติจูด 경도'
    }).flatMap(([sign, words]) => words.split(' ').map(word => [bare(word), sign])));
    // « Süd » et « sud », « sekundę » et « sekunde » : les orthographes d'un mot, une fois ses accents retirés.
    const SPELLINGS = [...SIGNS.keys()].reduce((all, word) => all.set(fold(word), [...(all.get(fold(word)) || []), word]), new Map());
    // Lettres d'une seule langue : « 13° 24′ O » est à l'est en allemand (Ost), à l'ouest ailleurs.
    const LETTERS = { de: new Map([['o', 'E']]), tr: new Map([['k', 'N'], ['g', 'S'], ['d', 'E'], ['b', 'W']]) };
    // Déjà lus par les détecteurs : seuls, ils ne changent rien au texte.
    const READ = /^(?:nord|north|sud|south|est|east|ouest|west|lat|latitude|lng|lon|long|longitude)$/;

    /** Ce que dit un mot. Il a pu perdre ses accents (« sudlich »), jamais en porter d'autres : « bâti » n'est pas « batı », ni « sûr » « sur ». */
    const signOf = (word, lang) => {
        const typed = word ? bare(word) : '', letters = [...typed];
        const known = SPELLINGS.get(fold(typed))?.find(other => typed === other || (typed.length > 2 && letters.every((letter, i) => letter === fold(letter) || letter === [...other][i]))); // « dl 12 » : des décilitres
        return LETTERS[lang]?.get(typed) || SIGNS.get(known);
    };

    const ALONE = /^\D*\d+(?:[.,]\d+)?(?: ?[°'"] ?(?:\d+(?:[.,]\d+)?)?){0,3}\D*$/; // un seul nombre
    // Ailleurs que dans leur langue, ces mots veulent dire autre chose : « sur la carte », « sul lago », « vast car park », « life vest », « bati ».
    // Ils ne comptent alors qu'avec une autre direction de cette langue : « 139.323 este 48.2808 sur ».
    const HOME = new Map(Object.entries({ sur: ['es', /este/i], sul: ['pt', /[eo]ste/i], bati: ['tr', /kuzey|g[uü]ney/i], vast: ['sv', /nord|syd/i], vest: ['da', /nord|s[yu]d/i], barat: ['id', /utara|selatan/i], zach: ['pl', /p[łl]?[nd]|pó[łl]n|po[łl]ud/i] }));
    const SHORT = /^(?:\p{L}|\p{Script=Latin}{2})$/u; // mais « юг » est un mot entier
    /** « ouest de Paris », « west of London » ; mais « à l'ouest de Greenwich ». */
    const isOfPlace = after => /^ (?:d[eiu]|des|del|della|d[oa]|vo[nm]|of|od)(?!\p{L})(?!.{0,20}(?:greenwich|m[eé]ridi| l(?:at|on)))/iu.test(after);
    /** Un mot, une abréviation ou une lettre (« z.B. », « B Blok », « ج ») qui ne suffit pas à dire une direction ; « ouest de Paris » non plus. */
    const isWeak = (word, lang, after = '') => {
        const typed = word.toLowerCase();
        return HOME.has(typed) ? HOME.get(typed)[0] !== lang : (SHORT.test(typed) && !/^[nsewo]$/.test(typed)) || isOfPlace(after);
    };

    /** Un mot faible ne compte que si l'autre nombre a sa direction, écrite de la même façon : « 6.2088 LS, 106.8456 BT », « 139.323 este 48.2808 sur 93 ».
     *  « x=2.2945 y=48.8584 sur 2 niveaux » : une préposition. Rend la fonction qui dit s'il faut l'ignorer. */
    const weakWords = (text, lang) => {
        const tally = new Map(), key = (word, isLat) => `${!SHORT.test(word) || /^p[nd]$/i.test(word) ? 'mot' : /^[nsewo]$/i.test(word) ? 'lettre' : word.length} ${isLat}`; // « 33.8568 pd., 151.2153 wsch. »
        if (ALONE.test(text)) return () => false; // « 34.6037 Sur » : une moitié de coordonnée
        for (const m of text.matchAll(/[\d°'"] ?\(?(?:(?:(?:de|di|of) )?(?:l(?:at|on|än|int)\p{L}{0,9}|bujur) )?(\p{L}+)|(\p{L}{1,20}) ?[:=]? ?[-+]?\d/giu)) { // aucun mot connu n'a plus de 14 lettres
            const word = m[1] || m[2], sign = /^[nsewo]$/i.test(word) ? word.toUpperCase() : signOf(word, lang) || '';
            if (/^[NSEWO]$/.test(sign)) tally.set(key(word, /[NS]/.test(sign)), (tally.get(key(word, /[NS]/.test(sign))) || 0) + 1);
        }
        const isHome = word => !HOME.has(word.toLowerCase()) || HOME.get(word.toLowerCase())[1].test(text);
        return (word, sign, after) => isWeak(word, lang, after) && !(isHome(word) && tally.has(key(word, !/[NS]/.test(sign))) && tally.get(key(word, /[NS]/.test(sign))) < 2);
    };

    /** Un mot ne devient un signe qu'à côté d'un nombre qui a l'air d'une coordonnée : « Calle 45 Sur » reste une adresse. */
    const isSign = (sign, before, after, next) => {
        if (sign === '°') return /\d\s?$/.test(before) && !/^ ?\d{4}/.test(after); // « 19DEG 92953 96064 » : une référence MGRS
        if (/['"]/.test(sign)) return /\d\s?$/.test(before) && before.includes('°');
        if (sign.length === 1) return /(?:\d[.,]\d+|[°'"])\s?(?:(?:(?:de|di|of)\s)?(?:lat|lng)\s)?$/.test(before) || (!/\d\s?$/.test(before) && /^\s?[:=]?\s?[-+]?\d+(?:[.,]\d|\s?°)/.test(after));
        return /^\.?\s?[:=]?\s?(?:[NSEWO]\s?[:=]?\s?)?(?:[-+\u2013\u2014]\s?){0,2}\d/i.test(after) || /^(?:[NSEW]|lat|lng)$/.test(next) || /^\s?[/|,;-]\s?\p{L}/u.test(after) || /\d\s?°?\s?[NSEWO]?\s?\(?$/i.test(before);
    };

    /** Remplace les mots reconnus par leur signe, parmi les signes voulus ; rend le texte tel quel s'il n'y a rien de nouveau à lire. */
    const signWords = (text, lang, wanted) => {
        let out = '', end = 0, isNew = false, isIgnored;
        for (const m of text.matchAll(/[\p{L}\p{M}]+/gu)) {
            out += text.slice(end, m.index);
            end = m.index + m[0].length;
            const before = out.slice(-40), after = text.slice(end, end + 24), next = /^\s?(\p{L}+)/u.exec(after)?.[1];
            // « 46 s N » : des secondes ; « 30 S 151 » : le sud.
            const isSecond = /^s$/i.test(m[0]) && /'\s?\d+(?:\.\d+)?\s?$/.test(before) && (/^[NSEWO]$/i.test(next) || /^[NSEW]$/.test(signOf(next, lang)));
            const sign = isSecond ? '"' : signOf(m[0], lang);
            const isUsed = sign && wanted.test(sign) && !(/^[NSEW]$/.test(sign) && (isIgnored = isIgnored || weakWords(text, lang))(m[0], sign, after)) && isSign(sign, before, after, signOf(next, lang)), isUnit = isUsed && /[°'"]/.test(sign);
            isNew = isNew || (isUsed && !READ.test(bare(m[0]))); // « Süd » n'est pas « sud »
            out = isUnit ? out.trimEnd() + sign : out + (isUsed ? sign : m[0]);
            if (isUnit && text[end] === '.') end++; // « 40 deg. 26 min. »
        }
        return isNew ? out + text.slice(end) : text;
    };

    // Une seule direction, collée à son nombre : l'autre nombre, sans signe, est au nord ou à l'est.
    const FIRST = /^(?:\D*\p{L}{2}[^\p{L}\d\u2010-\u2014-]{1,3})?(\d{1,3}\.\d{4,}) ?°? ?([NS])[,;] ?(\d{1,3}\.\d{4,}) ?°?[.!)]?$/iu;
    const LAST = /^(?:\D*\p{L}{2}[^\p{L}\d\u2010-\u2014-]{1,3})?(\d{1,3}\.\d{4,}) ?°?[,; ]+(\d{1,3}\.\d{4,}) ?°? ?([EW])[.!)]?$/iu; // « O » seul : Ost ou Ouest

    // « Lat - 48.8584 N », « Latitude : - 48.8584 N » : hors d'une paire nommée (voir namedPair), un tiret après un nom d'axe sépare.
    const DASHED = /((?:^|[^\p{L}])(?:lat(?:itude)?|lng|lon(?:g(?:itude)?)?))\.? ?[:=]? ?[-\u2013\u2014] (?=[-+]?(?!l(?:at|ng|on)))/giu;

    // « 1.29 S lat - 36.82 E long 15 » : chaque nombre a sa direction, le nom qui la suit ne nomme pas le nombre d'après. « 52.52° de latitude N, 13.405° de longitude E ».
    const NAMED = [/(\d ?[°'"]?)(?: (?:de|di|of))? lat(?:itude)?\.? (?=[NS](?!\p{L}))/giu, /(\d ?[°'"]?)(?: (?:de|di|of))? (?:lng|lon(?:g(?:itude)?)?)\.? (?=[EWO](?!\p{L}))/giu,
        /(\d ?°? ?[NS]) lat(?:itude)?\.?(?=[^\p{L}\d:=]{1,5}\d{1,3}(?:[.,]\d{1,20})? ?°? ?[EWO](?!\p{L}))/giu,
        /(\d ?°? ?[EWO]) (?:lng|lon(?:g(?:itude)?)?)\.?(?=[^\p{L}\d:=]{1,5}\d{1,3}(?:[.,]\d{1,20})? ?°? ?[NS](?!\p{L}))/giu];

    const asLetters = text => text.replace(/(^|[^\p{L}])(nord|north|sud|south|est|east|ouest|west)(?!\p{L})/giu, (_, start, word) => start + (/^o/i.test(word) ? 'W' : word[0].toUpperCase()));

    const UNREADABLE = '- 0, - 0'; // aucun détecteur ne lit deux tirets détachés

    /** Une direction entre parenthèses, après un nombre ou un nom d'axe : « Latitud 34.6037 (sur) », « Lat (N) : 48.8584 ». */
    const bareDirections = (text, lang) => {
        // En turc, « 41.0082 (K), 28.9784 (D) » donne deux directions, « 41.0082, 28.9784 (B) » n'en donne pas une : « B » est aussi un repère.
        const isPair = /\( ?\p{L} ?\)[^(]*\( ?\p{L} ?\)/u.test(text);
        // Seule et après les deux nombres : « (ouest) » dit la longitude ou un quartier, rien ne tranche ; « (est) » ne change rien.
        const alone = isPair ? null : /^(\D*\d[^()]*\d ?°?) ?\( ?(\p{L}{1,12}) ?\)\D*$/u.exec(text);
        const sign = alone && (/^[NSEWO]$/i.test(alone[2]) ? LETTERS[lang]?.get(fold(alone[2])) || alone[2].toUpperCase() : alone[2].length > 1 && !isWeak(alone[2], lang) && signOf(alone[2], lang));
        if (/^[NSEWO]$/.test(sign || '') && /\d ?[.,°].*\d ?[.,°]/s.test(alone[1]) && !/\d ?[°'"]? ?[NSEWO](?!\p{L})|(?:^|[^\p{L}])[NSEWO] ?[:=]? ?[-+]?\d/u.test(asLetters(alone[1]))) return /[NE]/.test(sign) ? alone[1] : UNREADABLE;
        const isDirection = word => /^[NSEWO]$/i.test(word) || ((isPair || word.length > 1) && /^[NSEW]$/.test(signOf(word, lang))), isAxis = word => /^l(?:at|ng)$/.test(signOf(word, lang));
        // « E - 45.4642 (N) 9.19 » : la parenthèse va avec le nombre qui la précède.
        return text.replace(/([\d°'"]|[\p{L}\p{M}]{1,20}) ?\( ?([\p{L}\p{M}]{1,12}) ?\)(?=( [-+]?\d|))/gu, (all, before, word, next) => {
            const isAfter = /[\d°'"]/.test(before);
            return isDirection(word) && (isAfter || isAxis(before)) ? before + ' ' + word + (isAfter && next ? ',' : '') : all;
        });
    };

    // « N: -34.6037, E: -58.3816 » : des noms d'axes, le signe est celui du nombre.
    const LABELS = /(^|[^\p{L}\d])([NS]) ?[:=] ?([-+]?\d{1,2}(?:[.,]\d{1,20})?) ?°?[,;/| ]{1,3}([EW]|O(?= ?[:=] ?-)) ?[:=] ?([-+]?\d{1,3}(?:[.,]\d{1,20})?)(?!\d|[.,]\d)/iu;
    const labelled = text => text.replace(LABELS, (all, start, ns, lat, ew, lng) => {
        const signed = (letter, value) => (/[SW]/i.test(letter) && !/^-/.test(value) ? '-' : '') + value.replace('+', '');
        return /[-]/.test(lat + lng) ? `${start}lat: ${signed(ns, lat)}, lng: ${signed(ew, lng)}` : all;
    });

    /** Les noms d'axe d'un texte, dans toutes les langues lues. « x » et « y » ne comptent que devant « : » ou « = ». */
    const axisNames = text => [...text.matchAll(/[\p{L}\p{M}]+/gu)].map(m => {
        const word = m[0].toLowerCase(), end = m.index + m[0].length, isXY = /^[xy]$/.test(word) && /^ ?[:=]/.test(text.slice(end, end + 2));
        const label = isXY ? word : signOf(word);
        return { label, isLat: /^(?:lat|y)$/.test(label), start: m.index, end };
    }).filter(name => /^(?:lat|lng|x|y)$/.test(name.label));

    // Une valeur : « 48.8584 », « 48,8584° », « 48°51'30" ».
    const VALUE = /-?(?:\d{1,3} ?° ?\d{1,2}(?!\d)(?:[.,]\d{1,20}(?: ?')?|(?: ?'(?: ?\d{1,2}(?!\d)(?:[.,]\d{1,20})?(?: ?")?)?)?)|\d{1,20}(?:\.\d{1,20}|,\d{1,20}(?!\d|\.\d))?(?: ?°)?)/g;
    const DIRECTED = /(?:^|[^\p{L}])[NSEWO](?!\p{L})|\d ?°? ?[nsewo](?!\p{L})|(?:^|[^\p{L}])[nsewo] ?[-+]?\d/u;
    const RANKED = /(^|[^\p{L}\d.,])\d{1,3}[eo](?= \p{L})/gu; // « 2e étage », « 3o piso » : ni l'est ni l'ouest

    // Ce qui suit un nombre qui n'est pas une coordonnée : un autre bout de nombre, une unité. « long 28.98 mi casa » : « ma maison », pas des miles.
    const NOT_VALUE = /^(?:[.:h]\d| ?[%€$£¥]| ?(?:uhr|k?m|f(?:ee)?t|mi(?! \p{L})|m[eèé]t(?:re|er|ro)s?|metr\p{L}{0,3}|метр\p{L}{0,2}|متر)(?!\p{L}))/iu;
    // « 25/12/2026 », « 10:30 », « Lat 48:51:30 » : ces nombres-là ne se lisent pas seuls. « 3:23°33' », « 1:48.8584 » : un numéro, puis la position.
    const CLOCK = /(^|[^\p{L}\d.,])(\d{1,4}([/.-])\d{1,2}\3\d{2,4}|\d{1,3}[:h]\d{1,2}(?:[:m]\d{1,2}(?:[.,]\d{1,9})?)?)(?![\d:]|[.,]\d| ?°)/gu;
    // Ces mots annoncent un nombre qui n'est pas une coordonnée : une altitude, une précision, une vitesse, un cap, un numéro.
    const announces = words => new RegExp('(?:(?:^|[^\\p{L}])(?:' + words.join('|') + ')\\.?|#) ?[:=]? ?$', 'iu');
    const MEASURE = announces(['alt(?:itude|itud|itudine)?', '[eé]l[eé]v\\p{L}{0,8}', 'höhe|wysoko\\p{L}{0,4}|y[uü]kseklik|(?:ال)?ارتفاع',
        'pr[eé]cisi[oó]n|precis[aã]o|precisione|accuracy|hdop|genauigkeit|dok[lł]adno\\p{L}{0,4}|do[gğ]ruluk|(?:ال)?دقة']);
    const RANK = announces(['altura|altezza|hohe|quota|vitesse|speed|velocit?[aà]?(?:dade?)?|geschwindigkeit|cap|heading|zoom',
        'point|punkt|punto|ponto|nokta|نقطة|pt|waypoint|[eé]tape|etapa?|tappa|stop|photo|foto|n[ro°º.]']);

    const decimals = value => (/[.,](\d+)/.exec(value[0]) || ['', ''])[1].length;
    const degreesOf = ([value]) => (value.match(/\d+(?:[.,]\d+)?/g) || []).reduce((sum, part, i) => sum + parseFloat(part.replace(',', '.')) / 60 ** i, 0);

    /** Les nombres qui peuvent être des coordonnées : ni date, ni heure, ni longueur, ni bout de mot (« WGS84 », « 17z »). */
    const coordinateValues = (text, names) => {
        const isWord = (i, edge) => /\p{L}/u.test(text[i] || '') && !names.some(name => name[edge] === (edge === 'end' ? i + 1 : i));
        const next = v => text.slice(v.index + v[0].length, v.index + v[0].length + 16);
        // « lon 142.373 M 9.1 », « long 4.7531 km 121.5 » : après une coordonnée, l'unité va avec le nombre suivant.
        const isNamed = v => (decimals(v) > 2 || names.some(name => name.end <= v.index && /^[ :=]{0,3}$/.test(text.slice(name.end, v.index)))) && /^ \p{L}{1,6}\.? ?[:=]? ?\d/u.test(next(v));
        const isTitled = v => /^ M\.? ?\p{Lu}/u.test(next(v)); // « long 2.29 M. Dupont » : un nom, pas des mètres
        const isEnd = v => !isWord(v.index + v[0].length, 'start') && (/\.\d+°$/.test(v[0]) || !NOT_VALUE.test(next(v)) || isTitled(v) || isNamed(v));
        const at = (value, index, isJoined) => Object.assign([value], { index, isJoined });
        const found = [...text.replace(CLOCK, (_, start, clock) => start + ' '.repeat(clock.length)).matchAll(VALUE)].map(v => {
            // « loc-38.7222 N 9.1393 W » : un tiret collé à un mot sépare, il ne signe pas.
            if (/^-.*[.,°]/.test(v[0]) && isWord(v.index - 1, 'end')) return at(v[0].slice(1), v.index + 1, true);
            const angle = isEnd(v) ? null : /^(.*[°']) ?\d[\d.,]*$/.exec(v[0]); // « 9° 30' 17z », « 69° 35 m » : ce dernier nombre est à part
            return angle ? at(angle[1], v.index) : v;
        });
        const isDay = v => v.index < names[0].start && /^\d{1,2}(?:\.\d{1,2})?$/.test(v[0]) && /^\.(?!\d)/.test(next(v)); // « 24.12. Lat 52.52 »
        return found.filter(v => isEnd(v) && !isDay(v) && !isWord(v.index - 1, 'end') && !/\d\.$/.test(text.slice(Math.max(0, v.index - 2), v.index)));
    };

    // Ce qui sépare un nombre d'un nom d'axe : 0 rien (« N48.8584 »), 1 une espace, 2 un tiret ou une fin de parenthèse, 3 une ponctuation, 4 un autre mot.
    const looseness = part => (/[\p{L}\d]/u.test(part) ? 4 : /[,:;/|]/.test(part) ? 3 : /[-\u2013\u2014)]/.test(part) ? 2 : part ? 1 : 0);

    /** « alt. 35.5 lat 48.8584 long 2.2945 », « Point 3 N 48.8584 E 2.2945 » : une mesure ou un numéro, pas une latitude.
     *  « Photo 48.8584 N 2.2945 E 35 », « Cap : 44.63 N 1.25 W 12 » : un titre devant la latitude, elle a ses décimales. */
    const isAnnounced = (text, value, [x, y, z], isDirection) => {
        const head = text.slice(Math.max(0, value.index - 40), value.index), isMeasure = MEASURE.test(head);
        if (!/^\d[\d.,]*$/.test(value[0]) || (isMeasure && !isDirection)) return isMeasure; // « Altitude 126.27 Longitude 9.19 Latitude 45.4642 »
        return Math.abs(y - z) < 2 && (isMeasure ? z >= Math.min(x, 4) : !x && y === z && y > 2 && RANK.test(head));
    };

    /** Un nombre avant, entre et après les deux noms : true si chaque nombre suit son nom (« 35.5, lat 48.8584 long 2.2945 »),
     *  false s'il le précède (« 48.8584 lat, 2.2945 long, 35.5 »), null si rien ne le dit. */
    const isNameFirst = (text, [first, second], [a, b, c], isDirection) => {
        if (!a) return true;
        const end = value => value.index + value[0].length, link = (name, value) => text.slice(name.end, value.index).replace(/^ ?\([^()\d]{1,20}\)/, ''); // « Lat (deg) 48.8584 »
        const head = link(first, b), isColon = /[:=]/.test(head);
        if (isColon) return c ? true : null; // « 52.52, 13.405, soit lat: 52.52; long: 13.405m » : le second nombre manque
        const before = Math.max(looseness(text.slice(end(a), first.start).replace(/^\. /, ', ')), looseness(text.slice(end(b), second.start))); // « 6.1169. long 46.6753 »
        // « 164 lat -48.897 lon 64.868 Metro » : un nombre suit le second nom, mais n'est pas lu.
        const lost = c || isDirection ? null : /^[^\p{L}\d]{0,6}(?=\d)/u.exec(text.slice(second.end));
        if (!c) return lost && Math.max(looseness(head), looseness(lost[0])) <= before ? null : false;
        const digits = [a, b, c].map(decimals), after = Math.max(looseness(head), looseness(link(second, c))), isDegree = value => value[0].includes('°');
        if (after < before || (after < 4 && isAnnounced(text, a, digits, isDirection))) return after > before ? null : true;
        if (digits[2] && MEASURE.test(text.slice(Math.max(0, a.index - 40), a.index))) return null; // « altitude 14.4816 Nord 0.86 Est 126.46 »
        const isOnGlobe = (u, v) => Math.abs(parseFloat(u[0])) <= (first.isLat ? 90 : 180) && Math.abs(parseFloat(v[0])) <= (first.isLat ? 180 : 90);
        if (isOnGlobe(a, b) !== isOnGlobe(b, c)) return isOnGlobe(b, c); // « 123.4 lat 48.85 long 2.29 », « 0.34 N 32 E 1190.5 »
        if (isDegree(b) && isDegree(a) !== isDegree(c)) return isDegree(c); // « 45.5° N 7.25° E 120 »
        const isTitled = /\p{L} ?$/u.test(text.slice(0, a.index)); // « Porte 3E, 48.8584 N, 2.2945 »
        return isAlike(digits, after > before, isDirection, a[0][0] === '-', isTitled);
    };

    /** Rien d'autre ne tranche : deux coordonnées s'écrivent avec autant de décimales. « 48.8584 N 2.2945 E 35 », « 1 lat 48.85 long 2.29 ». */
    const isAlike = ([x, y, z], isApart, isDirection, isNegative, isTitled) => {
        const isNumber = !isNegative && Math.min(y, z) > Math.max(1, x) && Math.abs(z - y) < Math.min(2, Math.abs(x - y)); // le premier est un numéro, une altitude
        if (isDirection) return (isApart && !(isNumber && isTitled)) || (Math.abs(x - y) < Math.abs(z - y) && (z < 2 || z > y + 1) && !isNumber) ? false : null;
        if (isApart) return Math.min(y, z) > x + 1 && !isNegative ? null : false;
        return isNumber || null;
    };

    const gap = (text, u, v) => text.slice(u.index + u[0].length, v.index);
    /** « 2 17.700 » : des degrés et des minutes, pas deux nombres. */
    const isSplit = (text, u, v) => Boolean(u && v) && /^-?\d+$/.test(u[0]) && /^[1-5]?\d(?![\d°])[^°]*$/.test(v[0]) && !/[\p{L},;/|()]/u.test(gap(text, u, v));

    /** De deux paires, celle qui a des décimales quand l'autre n'en a pas ou presque (« 24/12 », « 2.5, 3 ») ; sinon deux positions, null. */
    const pickPair = (u, v) => {
        const [few, many] = [Math.min, Math.max].map(pick => pair => pick(...pair.map(decimals)));
        return few(u) > 1 && many(v) < 2 ? u : few(v) > 1 && many(u) < 2 ? v : null;
    };

    /** Deux noms qui se suivent et plus de deux nombres : « Long/Lat : 2.2945, 48.8584, 35 », « lat,lng,alt » puis trois nombres.
     *  null si une autre colonne vient avant (« temp;lat;lng ») ou si rien ne dit lesquels prendre. */
    const headerValues = (text, [first, second], before, after) => {
        const isLabel = /^ ?\)? ?[:=]/.test(text.slice(second.end)), isAlone = !before.length && !/\p{L}/u.test(text.slice(0, first.start));
        const isPair = after.length === 2 && before.length < 2;
        if (after.length > 2 && Math.min(decimals(after[1]), decimals(after[2])) > decimals(after[0]) + 1) return null; // « Lat/Long 1) 48.8584, 2.2945 »
        // « 51.51, -0.12 (lat, lon) : 24/12 » : une date suit, les nombres d'avant ont leurs décimales.
        if (before.length > 1 && after.length > 1) return pickPair(before.slice(-2), after.slice(0, 2));
        if (after.length > 1 && (isLabel || isAlone || isPair)) return isSplit(text, after[0], after[1]) ? [] : after.slice(0, 2);
        return before.length === 2 && after.length < 2 && !(isLabel && after.length) ? before : null;
    };

    // Un bout de nombre avant ou après une valeur : « 48.858:4 », « 2 .2945 », « 151-.2 », « 3..7038 », « 2°17''40" ».
    const BIT_AFTER = /^(?:-|[^\p{L}\d]{0,3}(?:[.:'"°]|[.,:'"°][-,]))\d/u, BIT_BEFORE = /\d[^\p{L}\d]{0,3}(?:[-.:'"°]|['"°][^\p{L}\d]{0,3})$/u;

    /** Une valeur coupée par une faute de frappe : « 2. 2945 », « 48.858:4 », ou « 2.2 945 » à côté de 48.8584. `before` et `after` : le texte autour. */
    const isCut = (before, [value], after, [other]) => {
        const isAngle = value.includes('°'), isWhole = /^-?\d+$/.test(value), digits = decimals([other]), missing = digits - decimals([value]);
        if (/["']$/.test(before) && /^["']/.test(after)) return false; // « "lat": "48.8584" »
        const isMinutes = /^ ?['"]/.test(after) && (missing > 0 || isWhole || /\d[^\p{L}\d]{0,3}$/u.test(before));
        if (!isAngle && (isMinutes || (other.includes('°') && /°[^\p{L}]*$/u.test(before)))) return true; // des minutes sans leurs degrés
        if (isAngle && !value.includes('"') && /^[^\p{L}\d]{0,4}\d[\d.,]* ?['"]/u.test(after)) return true; // des secondes à part
        if (BIT_AFTER.test(after) || (/^\d/.test(after) && (missing > 0 || !isAngle)) || (isWhole && /^[.:'"] \d/.test(after))) return true;
        if (missing < 1) return /\d$/.test(before);
        if (BIT_BEFORE.test(before) || (isWhole && (/\d(?:\. |,)$/.test(before) || /^,\d/.test(after)))) return true;
        const next = /^(?: |[^\p{L}\d]{1,3}(?=\d{4}))(\d+(?:[.,]\d+)?)(?!\d| ?[\p{L}%'"]|\. \p{L})/u.exec(after), previous = isWhole && /(\d+(?:[.,]\d+)?)[^\p{L}\d]$/u.exec(before);
        if (next && (/^\d+$/.test(next[1]) ? next[1].length === missing : isWhole && decimals([next[1]]) === digits)) return true;
        return Boolean(previous) && decimals(previous) + value.length === digits;
    };

    /** Les deux nombres d'un point sont-ils des bouts d'autres nombres ? « 48.85:84 N, 2.2945 E », « Lat 48.8584 Long 2. 2945 » : un autre lieu. */
    const isCutPair = (text, a, b) => {
        const end = v => v.index + v[0].length, before = text.slice(Math.max(0, a.index - 28), a.index), between = text.slice(end(a), b.index);
        const [near, far] = [between.slice(0, 28), between.slice(-28)];
        return /\d[^\p{L}\d]{0,3}$/u.test(far) || isCut(before, a, near, b) || isCut(far, b, text.slice(end(b), end(b) + 28), a);
    };

    /** « (W 4) N41.0082°, L28.9784° », « 45.464° lat 9.190° lng - 12 bis » : la paire laisse de côté un nombre bien plus précis que les siens.
     *  `isLeft` dit s'il fallait le lire : ni une altitude, ni une mesure. */
    const isPoorer = (text, a, b, isLeft) => {
        const least = Math.min(decimals(a), decimals(b)), isTaken = i => [a, b].some(v => i >= v.index && i < v.index + v[0].length);
        const precise = [...text.matchAll(/(^|\D)(\d{1,3}[.,]\d{3,20})/g)].map(m => Object.assign([m[2]], { index: m.index + m[1].length }));
        return least < 3 && precise.some(v => decimals(v) > least + 2 && !isTaken(v.index) && isLeft(v)
            && !NOT_VALUE.test(text.slice(v.index + v[0].length, v.index + v[0].length + 16)) && ![MEASURE, RANK].some(words => words.test(text.slice(Math.max(0, v.index - 40), v.index))));
    };

    const isCutPoint = (text, lat, lng) => {
        const numbers = [...text.matchAll(/\d+(?:[.,]\d+)?(?: ?°)?/g)], find = value => numbers.filter(n => parseFloat(n[0].replace(',', '.')) === Math.abs(value)).slice(0, 4);
        const pairs = find(lat).flatMap(u => find(lng).filter(v => v !== u).map(v => (u.index < v.index ? [u, v] : [v, u])));
        const isNamed = v => /^ ?°? ?(?:lat|lng|lon|[NSEWO](?!\p{L}))/iu.test(text.slice(v.index + v[0].length, v.index + v[0].length + 8));
        return pairs.length > 0 && pairs.every(([a, b]) => isCutPair(text, a, b) || isPoorer(text, a, b, isNamed));
    };

    /** Une valeur coupée, ou prise à la place d'une autre, mise de côté : « lon 142.373 M 9.1 » lu 9.1, « GPS48.8584 N 2.2945 E 35 » lu 2.2945, 35. */
    const isTorn = (text, [first, second], [a, b], values) => {
        const end = v => v.index + v[0].length, isFirst = first.end <= a.index, isHeader = second.end <= a.index || first.start >= end(b);
        const tie = (name, v) => (name.end <= v.index ? text.slice(name.end, v.index) : text.slice(end(v), name.start));
        const ties = isHeader ? [isFirst ? tie(second, a) : ''] : [tie(first, a), tie(second, b)];
        const isDropped = v => (isFirst ? v.index >= end(b) : !values.some(kept => v.index >= kept.index && v.index < end(kept))); // « E15 / S 31.6532, L 152.5698 »
        if (ties.some(part => /(?:^|[^\p{L}\d])\d/u.test(part))) return true;
        if (isCutPair(text, a, b) || isPoorer(text, a, b, isDropped) || (isHeader ? /\d/ : /[.,]\d{3}/).test(gap(text, a, b))) return true;
        const head = isFirst ? text.slice(Math.max(0, first.start - 28), first.start) : '', last = values.filter(v => v.index < first.start).pop();
        // « Km 44.7, n 48.8584, e 2.2945CP 07350 » : le nombre qui touche le second nom, collé à un mot.
        const glued = isFirst || isHeader ? null : /^[^\p{L}\d]{0,4}\d+(?:[.,]\d{2,20}°?|°[\d.,'" ]{0,20})(?=\p{L})/u.exec(text.slice(second.end, second.end + 28));
        const rest = glued ? text.slice(second.end + glued[0].length, second.end + glued[0].length + 16) : '';
        if (glued && (glued[0].includes('°') || /^\p{Lu}/u.test(rest) || !NOT_VALUE.test(rest))) return true;
        if (!/\d[°'"]?[^\p{L}\d]{0,2}$/u.test(head)) return false;
        // Le nombre qui touche le premier nom, de l'autre côté : écarté ou coupé, il aurait changé le choix.
        const isKept = last && !/\d/.test(text.slice(end(last), first.start));
        return isKept ? isCut(text.slice(Math.max(0, last.index - 28), last.index), last, text.slice(end(last), first.start), a) : /(?:[.,]\d{3,}|\.\d+\.\d+|°[\d.,'"]*)[^\p{L}\d]{0,2}$/u.test(head);
    };

    /** Les deux valeurs d'une paire nommée : celles que touchent les noms. [] si le texte est fait autrement, null s'il a deux lectures. */
    const pairValues = (text, names, isDirection) => {
        const values = coordinateValues(text, names), [a, b] = values;
        const isCrossed = !isDirection && values.length === 2 && a.index < names[0].start && b.index >= names[0].end && b.index < names[1].start;
        if (isCrossed && isNameFirst(text, names, values) === null) return /[:=]/.test(text.slice(names[0].end, b.index)) ? [] : null; // « 18 : lat 40.417 long -3.704 metro »
        const pair = values.length < 3 ? values : tiedValues(text, names, values, isDirection);
        return pair && pair.length === 2 && isTorn(text, names, pair, values) ? [] : pair;
    };

    /** Parmi trois nombres ou plus, les deux que touchent les noms. */
    const tiedValues = (text, names, values, isDirection) => {
        const [first, second] = names;
        const before = values.filter(v => v.index < first.start), after = values.filter(v => v.index >= second.end), [between, ...others] = values.filter(v => v.index >= first.end && v.index < second.start);
        if (!between) return isDirection ? [] : headerValues(text, names, before, after);
        if (others.length) return []; // « Lat 48 51.500 Long 2 17.700 »
        const last = before.length - 1, isFirst = isNameFirst(text, names, [before[last], between, after[0]], isDirection);
        if (isFirst === null || (/°./.test(between[0]) && (isFirst ? isSplit(text, after[0], after[1]) : isSplit(text, before[last - 1], before[last])))) return null;
        const pair = isFirst ? [between, after[0]] : [before[last], between], rest = values.filter(v => !pair.includes(v) && decimals(v) > 2);
        // « Stellplatz 52.5200, 13.4050, Länge 8,5, Breite 3,5 » : une autre position dans le texte.
        const isTaken = v => pair.some(value => Math.abs(degreesOf(value) - degreesOf(v)) < 0.02); // « 48°51'29.6"N 2°17'40.2"E » puis « 48.858222, 2.294500 »
        return rest.some((v, i) => i && !/[\p{L}\d]/u.test(gap(text, rest[i - 1], v)) && !isTaken(v)) ? null : pair;
    };

    /** Les directions écrites d'une seule lettre. Une minuscule ne compte qu'à côté d'un nombre (« 48.8584 n »), et « 2e étage », « 3o piso »,
     *  « N° 3 » n'en portent pas. */
    const directionNames = text => [...text.matchAll(/(^|[^\p{L}])([NSEWO])(?!\p{L}| ?°)/giu)].map(m => {
        const start = m.index + m[1].length, before = text.slice(Math.max(0, start - 5), start);
        const isNear = /\d ?[°'"]? ?$/.test(before) || /^ ?\d/.test(text.slice(start + 1, start + 3)), isRank = /[eo]/.test(m[2]) && /(?:^|[^\d.,])\d{1,3}$/.test(before);
        return { letter: m[2].toUpperCase(), isLat: /[NS]/i.test(m[2]), start, end: start + 1, isUsed: /[NSEWO]/.test(m[2]) || (isNear && !isRank) };
    }).filter(name => name.isUsed);

    /** Les deux directions d'une paire. S'il y en a d'autres, un nom de lieu ou un quartier, seules comptent celles qui touchent
     *  un nombre : « Gare de l'Est 48.8768 Nord 2.3591 Est ». null si rien ne tranche, [] si le texte a deux lectures. */
    const directionPair = (text, names) => {
        const isAxes = i => Boolean(names[i + 1]) && names[i].isLat !== names[i + 1].isLat, pair = i => (i === undefined ? null : names.slice(i, i + 2));
        if (names.length === 2) return pair(isAxes(0) ? 0 : undefined);
        const isBefore = name => /^(?: ?[:=]? ?|,)\d/.test(text.slice(name.end, name.end + 4)), isAfter = name => /\d(?: ?[°'"]? ?|,)$/.test(text.slice(Math.max(0, name.start - 4), name.start));
        const isColon = name => /^ ?[:=]/.test(text.slice(name.end, name.end + 2)); // « Est : 59.914 N 10.752 E » : un titre
        const touching = names.map((_, i) => i).filter(i => isAxes(i) && ((isBefore(names[i]) && isBefore(names[i + 1]) && isColon(names[i]) === isColon(names[i + 1])) || (isAfter(names[i]) && isAfter(names[i + 1]))));
        if (names.length > 3 && touching.some(i => touching.includes(i + 2))) return null; // « 48.857 N 2.3522 E, 45.7641 N 4.836 E » : deux positions
        const [found, ...others] = touching, isAxis = /(?:^|[^\p{L}])l(?:at|ng)[^\p{L}]*$/iu;
        // « Bahnhof Ost 52.5200 ,N 13.4050 E » : le lieu touche le nombre de plus près que sa direction.
        if (found === 0 && !others.length && names.length === 3 && /\p{L}{2} $/u.test(text.slice(0, names[0].start)) && !isAxis.test(text.slice(0, names[0].start)) && isAxes(1) && !/^ ?\p{L}/u.test(text.slice(names[2].end))) return null;
        if (!others.length) return pair(found);
        // Deux paires qui se suivent : la direction que touche un mot nomme un lieu, « Gare du Nord 2.3553 E 48.8809 N ». Sinon rien ne tranche.
        if (names.length === 3 && names.every(isBefore) && !/[\p{L}\d]/u.test(text.slice(0, names[0].start))) return []; // « E 37.617 N 55.756 E 15 »
        const isPlace = /\p{L}['\u2019 ]?$/u.test(text.slice(0, names[found].start)), isName = /^['\u2019 ]?\p{L}/u.test(text.slice((names[found + 2] || names[found]).end));
        return others.length > 1 || !isPlace || isName || !pair(others[0]).every(isAfter) ? null : pair(others[0]);
    };

    /** « Estamos en N 52.52, E 13.405 » rend « 52.52 N, 13.405 E » : le reste de la phrase ne compte pas. null si le texte est fait
     *  autrement, UNREADABLE s'il a deux lectures (« 48 N 2.2945 E 35.1234 » : une altitude, ou un numéro devant ?). */
    const directedPair = (text, lone, letterCount) => {
        const all = directionNames(text), names = letterCount === 1 && all.length < 3 ? null : directionPair(text, all);
        const first = FIRST.exec(lone), last = first ? null : LAST.exec(lone);
        if (names) return names.length ? directedValues(text, names, !letterCount) : UNREADABLE;
        if (first) return `${first[1]} ${first[2]}, ${first[3]} E`;
        return last ? `${last[1]} N, ${last[2]} ${last[3]}` : null;
    };

    const directedValues = (text, names, isInWords) => {
        const values = pairValues(text, names, true);
        if (!values) return UNREADABLE;
        if (values.length !== 2 || values.some(([value]) => /^(?:-|\d{4})/.test(value)) || !values.some(([value]) => /[.,°]/.test(value))) return null;
        const [a, b] = values, endA = a.index + a[0].length, isFirst = names[0].end <= a.index;
        const isBetween = isFirst ? endA <= names[1].start && names[1].end <= b.index : endA <= names[0].start && names[0].end <= b.index && b.index + b[0].length <= names[1].start;
        // « N - 48.8584, E - 2.2945 » : deux séparateurs. Un seul tiret, ou « N: - 48.8584 », pourrait être un signe.
        const dash = (name, value) => (/([:=]?) ?[-\u2013\u2014\u2212]/.exec(text.slice(name.end, value.index)) || ['', 'aucun'])[1];
        if (!isBetween || (isFirst && (dash(names[0], a) !== dash(names[1], b) || /[:=]/.test(dash(names[0], a))))) return null;
        if (isFirst && looseness(text.slice(endA, names[1].start)) < looseness(text.slice(names[0].end, a.index).replace(/[:=]/g, ''))) return null; // « Hall E, 48.8584 N, 2.2945 »
        const ties = values.map((value, i) => (isFirst ? text.slice(names[i].end, value.index) : text.slice(value.index + value[0].length, names[i].start)));
        const isApart = tie => /[,;/|]/.test(tie), isPrecise = ([value]) => /[.,°]/.test(value);
        // « Salle 1.42 Nord, 7 bis avenue Ouest », « Gare de l'Est 48.8768 Nord, 2.3591 », « S 31 E 3.6, Monterrey » : « Lot 12.5 North, 40 East 3rd Street » : une adresse, un nom de lieu.
        if (ties.some(tie => /\p{L}/u.test(tie)) || isApart(ties[0]) !== isApart(ties[1])) return null;
        // « 52.2297 N. Terminal 2E » : un mot entre les deux nombres.
        if ((isFirst || isInWords || /\p{L}{2}/u.test(gap(text, a, b))) && /\p{L}{2}/u.test(text) && !values.every(isPrecise)) return null;
        const parts = values.map(([value], i) => `${value.replace(',', '.')} ${names[i].letter}`);
        return (names[0].isLat ? parts : parts.reverse()).join(', ');
    };

    /** Les signes d'une paire « nom valeur nom valeur ». `a` et `b` : ce qui sépare chaque nom de ses chiffres, tiret collé compris.
     *  Un tiret de plus d'un seul côté, à ponctuation égale, signe : « Lat 40.4168, Long - 3.7038 », « Lat :--33.8568, Long :-151.2153 ».
     *  Ailleurs, un tiret collé à son nombre signe, un tiret détaché sépare : « Lat - 48.8584, Long - 2.2945 », « Latitude :- 28.6139 ».
     *  null si les deux lectures se valent : « Latitude : - 34.6037, Longitude : - 58.3816 », « Lat–48.8584 », « Lat--48.8584 ». */
    const dashSigns = (a, b, isDashed) => {
        const [first, second] = [a, b].map(text => text.replace(/ /g, '').replace(/[\u2013\u2014]/g, '-'));
        const isColon = text => /[:=][-\u2013\u2014] -?$/.test(text), isPunctuated = !isDashed || /[:=]/.test(first + second); // « Lat 48.8584 - Long - 2.2945 » : ce tiret-là sépare déjà les axes
        if (isColon(a) !== isColon(b)) return null; // « Latitude :- 28.6139, Longitude : 77.2090 »
        if (isPunctuated && first === second + '-' && !/(?:^|[ =])-$/.test(b)) return ['-', ''];
        if (isPunctuated && second === first + '-' && !/(?:^|[ =])-$/.test(a)) return ['', '-'];
        const isUnclear = text => /(?:[:=] |=|["'] ?:)[-\u2013\u2014] $/.test(text);
        if (/\u2013$|^\.? ?--$/.test(a) || /\u2013$|^\.? ?--$/.test(b) || (first === second && isUnclear(a) && isUnclear(b))) return null;
        const signs = [a, b].map(text => (/-$|[-\u2013\u2014] [-\u2013\u2014] $/.test(text) ? '-' : ''));
        // « Lat. 40.4168, Long: - 3.7038 » : un tiret et une autre marque, d'un seul côté. « Latitude : 48.8584, Longitude - 2.2945 » : deux séparateurs.
        const isLost = (mine, other, sign) => !sign && /-(?![>\p{L}])/u.test(mine) && !/-(?![>\p{L}])/u.test(other) && (/^\.?[^.-]|-[^-]/.test(mine) || /\p{L}/u.test(other));
        const isUnsure = (first === second && signs[0] !== signs[1]) || (isPunctuated && (isLost(first, second, signs[0]) || isLost(second, first, signs[1])));
        return isUnsure ? null : signs; // « Lat -34.6037, Long - 58.3816 » : le second tiret est-il un signe ?
    };

    /** Les signes de « valeur nom, valeur nom », ou d'un en-tête suivi de deux valeurs. `lead` et `between` : ce qui précède chaque valeur,
     *  tiret collé compris. null si deux lectures se valent. */
    const leadSigns = (lead, between) => {
        const isDashed = part => /[-\u2013\u2014] $/.test(part), isDouble = part => /[-\u2013\u2014] [-\u2013\u2014] $/.test(part); // une puce, puis un signe
        const isSigned = isDouble(between) || /[,;/|] ?[-\u2013\u2014] $/.test(between); // « 40.4168 lat, - 3.7038 long »
        if (/(?:^|[^\p{L}])[°'".:] ?[-\u2013\u2014]|[-\u2013\u2014] ?[°'".:]/u.test(between.replace(/^ ?°/, ''))) return null; // « 40.4168 | °- 3.7038 »
        // « Lat, Long: - 1.29⇥36.82 », « 1. - 9.1393 lon » : ni une puce ni un séparateur, peut-être un signe.
        if (/(?:[:=] |(?:^|\n) ?\d{1,2}[.)] ?)[-\u2013\u2014] $/.test(lead) && !isDashed(between)) return null;
        if (/--$/.test(lead) || (isDashed(lead) && isDashed(between) && (isDouble(lead) || (isSigned && !isDouble(between))))) return null;
        return [/-$/.test(lead) ? '-' : '', isSigned || /-$/.test(between) ? '-' : ''];
    };

    /** « lat: -34.6037 » ; « Latitude 48°51'30" » n'est lu qu'avec sa direction : « 48°51'30" N ». */
    const writeAxis = (name, sign, value) => (value.includes("'") ? `${value} ${(name.isLat ? 'NS' : 'EW')[sign ? 1 : 0]}` : `${name.label}: ${sign}${value}`);

    /** Deux noms d'axe et deux valeurs : le premier nom va à la première valeur, quels que soient la langue, l'ordre et la ponctuation.
     *  null si le texte est fait autrement, UNREADABLE s'il a deux lectures. */
    const namedPair = (text, letters) => {
        // « Lat, Long : lat 48.8584, lng 2.2945 » : l'en-tête répète les noms, seuls ceux suivis d'un nombre comptent.
        const all = axisNames(text), names = all.length === 4 ? all.filter(name => /^[^\p{L}\d]{0,6}\d/u.test(text.slice(name.end, name.end + 8))) : all;
        if (names.length !== 2 || names[0].isLat === names[1].isLat || DIRECTED.test(letters.replace(RANKED, '$1'))) return null;
        const values = pairValues(text, names);
        if (!values) return UNREADABLE;
        if (values.length !== 2 || values.some(value => value.isJoined)) return null;
        const [[a], [b]] = values, [startA, startB] = values.map(v => v.index), endA = startA + a.length;
        if (startB === endA) return null; // « 40.4168-3.7038 »
        // « Lat Phrao Soi 5, Long Beach 90 » : un nombre entier et d'autres mots, une adresse.
        const words = text.slice(Math.min(names[0].start, startA), names[0].start) + text.slice(names[0].end, names[1].start) + text.slice(names[1].end, startB);
        if (/\p{L}/u.test(words) && ![a, b].every(value => /[.,°]/.test(value))) return null;
        const isBefore = names[0].end <= startA && names[1].start >= endA && names[1].end <= startB, isHeader = names[1].end <= startA || names[0].start >= startB;
        if (!isBefore && !isHeader && names[1].start < startB) return null; // « 13.40 (lat, lon) précision 10.5 »
        // « Longitude and latitude: 48.8584, 2.2945 » se dit sans penser à l'ordre ; « Long/Lat : 2.2945, 48.8584 » le donne.
        const link = text.slice(names[0].end, names[1].start), between = text.slice(endA, startB), own = value => (value[0] === '-' ? '-' : '');
        if (isHeader && !names[0].isLat && !/^[\s,;/|&\u2013\u2014-]+$/.test(link)) return null;
        if (isHeader && !names[0].isLat && names[0].start >= startB && !/[,;/|]/.test(link)) return UNREADABLE; // « 48.8584, 2.2945 long lat »
        // Le vrai signe moins détaché ; « lat,lng,alt » puis « 45,7,120.5 » : 45,7 est-il un nombre ou deux ?
        if (/\u2212/.test(between) || (between === ',' && a.includes(',') !== b.includes(','))) return UNREADABLE;
        const signs = isBefore // un tiret entre les deux axes, sauf une puce : « Lat 48.8584 - Long 2.2945 »
            ? dashSigns(text.slice(names[0].end, startA) + own(a), text.slice(names[1].end, startB) + own(b), /(?:^|[^\n ]) ?[-\u2013\u2014]/.test(text.slice(endA, names[1].start)))
            : leadSigns(text.slice(0, startA) + own(a), between + own(b));
        return signs ? names.map((name, i) => writeAxis(name, signs[i], values[i][0].replace('-', '').replace(',', '.'))).join(', ') : UNREADABLE;
    };

    /** Chaque axe n'a qu'un nom et qu'une direction ; « Gare de l'Est » n'en est pas une. Sinon, le texte peut tenir deux lectures. */
    const isNamedOnce = (text, letters) => [axisNames(text), directionNames(letters).filter(name => !/\p{L}'$/u.test(letters.slice(0, name.start)))]
        .every(names => [true, false].every(isLat => names.filter(name => name.isLat === isLat).length < 2));

    /** Les nombres d'un texte et ses mots ; `sign` : la direction ou l'axe que dit un mot. */
    const TOKEN = new RegExp(`([\\p{L}\\p{M}]+)|${VALUE.source}`, 'gu');
    /** « y 45.4642 e x 9.19 » : x et y nomment les axes s'ils sont là tous les deux. Seuls, « 41.3874 y 2.1686 », « 48.8584 x 2.2945 », ils relient deux nombres. */
    const isGrid = text => [/(?:^|[^\p{L}])x ?[:=]? ?[-+]?\d/iu, /(?:^|[^\p{L}])y ?[:=]? ?[-+]?\d/iu].every(name => name.test(text));

    const tokensOf = (text, lang) => {
        const isNamed = isGrid(text) ? /^ ?(?:[:=]|[-+]?\d)/ : /^ ?[:=]/;
        return [...text.matchAll(TOKEN)].map(m => {
            const word = m[1], isXY = /^[xy]$/i.test(word || '') && isNamed.test(text.slice(m.index + 1, m.index + 4));
            const sign = isXY ? (/x/i.test(word) ? 'lng' : 'lat') : word && (/^[nsewo]$/i.test(word) ? word.toUpperCase().replace('O', 'W') : signOf(word, lang));
            return { value: word ? null : m[0], start: m.index, end: m.index + m[0].length, sign: /^(?:[NSEW]|lat|lng)$/.test(sign || '') ? sign : null };
        });
    };

    const isContrary = (u, v) => Boolean(u && v) && /^(?:NS|SN|EW|WE)$/.test(u.sign + v.sign);

    /** « 45.4642° Sud norte, 9.19° leste » : deux directions contraires pour le même nombre. */
    const isOpposed = (text, tokens) => tokens.some((t, i) => {
        const last = tokens[i - 1];
        return isContrary(last, t) && [last, t].every(word => word.end - word.start > 2) && /^[\s«»"'°.]{1,4}$/.test(text.slice(last.end, t.start));
    });

    // « 16.6O42 W », « 58.38O2° W », « 16°38'3O.0" », « 0°O7'39.9" » : un « O » tapé pour un zéro au milieu d'un nombre.
    const TYPED_ZERO = /[.,]\d{0,8}O(?:\d{1,6} ?(?:['"°]|[NSEWO](?!\p{L}))|\.\d)|[°'] ?(?:\d{1,2}O\d?|O\d{1,2})(?:\.\d{1,8})? ?['"]/u;

    // Ce qui peut séparer un nombre de sa direction ou de son nom, puis deux noms (« Long/Lat : », « [lon, lat] »).
    const TOUCH = /^[\s°'".:=>()\[\]{}«»\u2013\u2014-]{0,6}$|^,$/, JOINED = /^[\s°'".:=()\[\]«»,;/|&+\u2013\u2014-]{0,5}$/;
    const isLatSign = sign => /^(?:lat|[NS])$/.test(sign);

    /** Les directions et les noms d'axe qui touchent un nombre, d'un côté (`step` : -1 ou 1), du plus proche au plus éloigné. */
    const tiesOf = (text, tokens, i, step) => {
        const found = [], isOf = t => Boolean(t) && /^(?:de|di|of)$/i.test(text.slice(t.start, t.end)); // « 33.8568 de latitude sud »
        for (let j = i + (step > 0 && isOf(tokens[i + 1]) ? 2 : step); tokens[j] && tokens[j].sign && found.length < 3; j += step) {
            const [u, v] = step > 0 ? [tokens[j - 1], tokens[j]] : [tokens[j], tokens[j + 1]];
            const isAxis = found.length > 0 && [u, v].every(t => /^l/.test(t.sign)), last = found[found.length - 1];
            if (!(isAxis ? JOINED : TOUCH).test(text.slice(u.end, v.start)) || (step < 0 && last && !/^l/.test(last.sign) && !/^l/.test(tokens[j].sign) && u.end - u.start > 1) // « Gare du Nord S 19.48 », mais « (N) S: 48.8584 »
                || (last && /^l/.test(last.sign) && !/^l/.test(tokens[j].sign) && isLatSign(last.sign) !== isLatSign(tokens[j].sign))) break; // « 33.8568 syd längdgrad: 151.2153 »
            found.push(isAxis ? { ...tokens[j], isApart: /[,;/|&+\u2013\u2014-]/.test(text.slice(u.end, v.start)) } : tokens[j]);
        }
        return found;
    };

    /** « 48.8584° N - 2.2945 », « 41.0082 - E: 28.9784 » : entre deux nombres, un mot va avec le plus proche. 1 : avec celui qui le précède ; -1 : avec celui qui le suit ; 0 : rien ne le dit. */
    const sideOf = (text, [u, word, v]) => {
        if (![u, v].every(t => t && /[.,°]/.test(t.value || ''))) return 0;
        const [before, after] = [text.slice(u.end, word.start), text.slice(word.end, v.start)].map((gap, i) => (/^[°'"]*$/.test(gap) || (i && /[:=]/.test(gap)) ? 0 : /[\u2013\u2014-]/.test(gap) ? 2 : 1));
        return Math.sign(after - before);
    };

    // « latitude 48.8584 et longitude 2.2945 merci » : une liaison, pas une direction.
    const LINK = /^(?:et|and|und|y|e|i|en|ve|dan|puis|then|x|wgs|gps|و)$/i;

    /** Une direction signe son nombre si l'autre nombre a la sienne (`mate`) et si rien ne la contredit : ni une direction contraire à côté, ni une faute de frappe, ni un
     *  complément. Seule ou suivie d'un nom, elle peut parler d'un lieu : « 2.1686 oeste », « 28.9784 B Blok », « 13.405 westlich von Berlin », « S-111 22 Stockholm ». */
    const isFirm = (text, tokens, ties, d, { isAfter, mate }) => {
        const at = tokens.indexOf(d), [near, far] = [tokens[at + 1], tokens[at + 2]], isLink = Boolean(near && far && far.sign) && LINK.test(text.slice(near.start, near.end)); // « 33.8568° sud et longitude 151.2153° est »
        const next = isLink ? far : near, after = text.slice(d.end, d.end + 24);
        const isNamed = Boolean(next) && !next.value && !next.sign && /^[ .'’-]{0,2}$/.test(text.slice(d.end, next.start)) && !MEASURE.test(text.slice(next.start, next.end));
        const isBetween = isAfter && /^[NSEWO]$/.test(text.slice(d.start, d.end)) && /^ ?[,;/|] ?[-+]?\d{1,3}(?:[.,]\d| ?°)/.test(after); // « 33.8568 S, 151.2153 »
        // « 2.1686° oeste 3,5 km », « 28.9784 B-3 », « 28.97B4 D », « c/o 41.3874 », « s/n », « B & B Otel » : une distance, un numéro, une abréviation.
        const isOther = (isAfter && (/^-?\d{1,6}(?![.,]?\d| ?°)|^ ?\d[\d.,]* ?(?:k?m|ft|mi)(?!\p{L})/u.test(after) || (d.end - d.start === 1 && /^ \d{1,6}(?![.,]?\d| ?°)/.test(after)))) || /^(?:[/&]\p{L}| ?[&+] ?\p{L}{1,20}(?!\p{L}|\.? ?[:=]? ?[-+]?\d))/u.test(after) || /\p{L}\/$/u.test(text.slice(Math.max(0, d.start - 2), d.start));
        return Boolean(mate || isBetween) && !isNamed && !isOther && !ties.some(other => isContrary(other, d));
    };

    /** « 4,0.71281 N », « lat: -.34.6037 », « 58.38e62 ouest » : une faute de frappe touche ce nombre. « 48.8584 N ,2.2945 E » : une virgule qui sépare. */
    const isClean = (text, u, v) => {
        const before = text.slice(Math.max(0, u.start - 8), u.start), isPart = /[.,°]/.test(u.value) ? /(?:^|[^\d.,])-?\d{1,3}[.,]$/ : /(?:^|[^\p{L}\d])-?[.,]$/u;
        return !isPart.test(before) && !/(?:^|[:=([-] ?),$|(?:^|[^\p{L}\d])\.$/u.test(before) && !/^\p{L}\d{1,6}(?![\d.,]*\d| ?°)/u.test(text.slice(v.end, v.end + 10));
    };

    /** Les mots qui touchent un nombre là où se dit une direction : après lui (« 33.8568 déli »), ou entre lui et son axe (« vĩ độ Nam : 33.8568 »), puis avant cet axe.
     *  Un mot inconnu est rendu tel quel, une direction en toutes lettres par « = », le reste par ''. */
    const directionSpots = (text, tokens, i, last) => {
        const isTouch = (u, v) => Boolean(u && v) && /^[\s.°'":=()-]{0,4}$/.test(text.slice(u.end, v.start)), isAxis = t => Boolean(t) && /^l/.test(t.sign || '');
        const read = t => (!t || t.value || isAxis(t) ? '' : t.sign ? (t.end - t.start > 2 ? '=' : '') : text.slice(t.start, t.end).toLowerCase());
        const next = isAxis(tokens[last + 1]) && isTouch(tokens[last], tokens[last + 1]) ? last + 2 : last + 1, isNamed = isAxis(tokens[i - 1]) && isTouch(tokens[i - 1], tokens[i]);
        const after = isTouch(tokens[next - 1], tokens[next]) ? read(tokens[next]) : '', near = isTouch(tokens[i - 1], tokens[i]) ? read(tokens[i - 1]) : '';
        const between = isAxis(tokens[i - 2]) && isTouch(tokens[i - 2], tokens[i - 1]) ? near : '', before = isNamed && isTouch(tokens[i - 2], tokens[i - 1]) ? read(tokens[i - 2]) : '';
        return [after, between, before].map(word => (LINK.test(word) ? '' : word));
    };

    /** « 33.8568 déli, 151.2153 keleti » : deux mots inconnus et différents au même endroit, ou un seul face à une vraie direction : sans doute l'hémisphère, dans une autre langue. */
    const isStrange = (u, v) => u.spots.some((word, i) => {
        const other = v.spots[i], isKnown = [u, v].map(n => n.seen !== '');
        return word !== other && word !== '' && other !== '' && !(word === '=' ? isKnown[1] : other === '=' ? isKnown[0] : i === 2 || isKnown[0] || isKnown[1]);
    });

    /** Les nombres d'un texte. « 41 24.2028 », « 48 51 30 » : des degrés, des minutes et des secondes séparés par une espace n'en font aussi qu'un.
     *  `before` et `after` : ce qui les touche ; `isLent` : ce mot est plus proche de l'autre nombre ; `digits` : leur précision ; `isRank` : un entier nu, sans degré ni point. */
    const writtenNumbers = (text, tokens) => {
        const isNext = (u, v) => Boolean(v) && /^-?\d{1,3}$/.test(u.value) && /^[0-5]?\d(?![\d°])/.test(v.value) && /^[ :]$/.test(text.slice(u.end, v.start));
        const joined = (i, last = i) => (last - i < 2 && isNext(tokens[last], tokens[last + 1] || null) ? joined(i, last + 1) : last);
        return tokens.flatMap((t, i) => (t.value ? [...new Set([i, joined(i)])] : []).map(last => {
            const parts = tokens.slice(i, last + 1), lead = text.slice(Math.max(0, t.start - 40), t.start), groups = parts.flatMap(part => part.value.match(/\d+(?:[.,]\d+)?/g));
            return {
                start: t.start, end: tokens[last].end, before: tiesOf(text, tokens, i, -1), after: tiesOf(text, tokens, last, 1),
                isLent: { before: sideOf(text, tokens.slice(Math.max(0, i - 2), i + 1)) > 0, after: sideOf(text, tokens.slice(last, last + 3)) < 0 }, spots: directionSpots(text, tokens, i, last),
                degrees: parts.reduce((sum, part, rank) => sum + degreesOf([part.value]) / 60 ** rank, 0),
                digits: decimals([groups[groups.length - 1]]) + 2 * (groups.length - 1),
                isWhole: last === i, isRank: last === i && /^-?\d{1,6}$/.test(t.value) && !/^ ?[.,]? ?°/.test(text.slice(t.end, t.end + 4)),
                isDashed: /^-/.test(t.value) || /[-\u2013\u2014\u2212] ?$/.test(lead), isClean: isClean(text, t, tokens[last]), isMeasure: MEASURE.test(lead) || /^ ?(?:k?m|ft)(?!\p{L})/u.test(text.slice(tokens[last].end, tokens[last].end + 5))
            };
        }));
    };

    /** Les nombres dont un autre a le même axe, du même côté : « lat 48.8584 long 12 long 2.2945 ». */
    const rivalsOf = numbers => new Set(['before', 'after'].flatMap(side => {
        const tied = numbers.filter(n => n[side].length > 0).map(n => ({ n, isLat: isLatSign(n[side][0].sign) })), spans = [new Map(), new Map()];
        if (new Set(tied.map(({ isLat }) => isLat)).size < 2) return []; // un seul axe y est dit
        // Par axe et par nombre de décimales, la plus petite et la plus grande valeur : un rival s'écarte de l'une ou de l'autre.
        for (const { n, isLat } of tied.filter(({ n }) => n.digits > 0)) {
            const [least, most] = spans[+isLat].get(n.digits) || [n.degrees, n.degrees];
            spans[+isLat].set(n.digits, [Math.min(least, n.degrees), Math.max(most, n.degrees)]);
        }
        const isRival = ({ n, isLat }) => [...spans[+isLat]].some(([digits, [least, most]]) => digits >= n.digits && Math.max(most - n.degrees, n.degrees - least) > 0.02);
        return tied.filter(isRival).map(({ n }) => n);
    }));

    /** L'axe, ou les axes, dont les directions d'un nombre disent quelque chose. « long 74.006 S », « long 74.006 south » : une direction de l'autre axe est une faute de frappe
     *  ou parle d'un lieu (« long 2.2945 sud de Paris »), elle ne dit rien. Dans un mot composé, ce n'en est pas une : « long 13.405 S-Bahn ». */
    const toldAxes = (text, n) => {
        const isLetter = t => /^[NSEW]$/.test(t.sign), own = side => side.slice(0, [...side, { sign: 'l' }].findIndex(t => !isLetter(t)));
        const told = [...own(n.after), ...own(n.before)], isWord = t => /^['’-]?\p{L}/u.test(text.slice(t.end, t.end + 2));
        if (!told.length || told[0].end - told[0].start === 2) return ''; // une abréviation de deux lettres ne suffit pas à retirer un signe : « 0°6.960'Ol- »
        return [true, false].filter(isLat => told.some(t => isWord(t) || isLatSign(t.sign) === isLat)).map(isLat => (isLat ? 'lat' : 'lng')).join(' ');
    };

    /** L'axe que les deux noms du texte donnent au premier nombre : « y 45.4642 e x 9.19 N », « Lon/Lat : 74.006 S, 40.7128 W », « 41.3874 este lat, lon: 2.1686 sur ».
     *  Rien pour un nombre que d'autres séparent du premier nom. */
    const leadOf = (numbers, [first, second, third]) => {
        if (!second || third || second.sign === first.sign) return () => '';
        const last = numbers.reduce((start, n) => (n.start < first.start ? Math.max(start, n.start) : start), -1);
        return n => (n.end > last ? first.sign : '');
    };

    /** Ce que le texte prouve de chaque nombre. `seen` : ses directions (`told` : les axes dont elles parlent) ; `firm` : celles qui le signent à coup sûr ; `axis` : l'axe que disent ses noms ;
     *  `lead` et `name` : l'axe du premier nombre, d'après les deux noms du texte ou d'après celui qui le précède ; `isRival` : un autre nombre a le même axe ; `isTitled` : un mot ou un numéro précède sa direction. */
    const provenNumbers = (text, tokens) => {
        const numbers = writtenNumbers(text, tokens), rivals = rivalsOf(numbers), isLetter = t => /^[NSEW]$/.test(t.sign), lead = leadOf(numbers, tokens.filter(t => /^l/.test(t.sign || '')));
        const mates = side => [true, false].map(isLat => numbers.map(n => n[side].find(isLetter)).find(t => t && isLatSign(t.sign) === isLat)), found = { before: mates('before'), after: mates('after') };
        return numbers.map(n => {
            const signs = side => n[side].filter(d => isLetter(d) && isFirm(text, tokens, n[side], d, { isAfter: side === 'after', mate: found[side][isLatSign(d.sign) ? 1 : 0] }));
            const join = list => list.map(t => t.sign).join(''), start = (n.before[n.before.length - 1] || n).start;
            const axes = new Set([...n.before, ...n.after].map(t => (isLatSign(t.sign) ? 'lat' : 'lng'))), [near, far = near] = n.before.filter(t => !isLetter(t));
            return {
                ...n, axis: axes.size === 1 ? [...axes][0] : '', isRival: rivals.has(n), isTitled: /[\p{L}\d][^\p{L}\d]{0,3}$/u.test(text.slice(Math.max(0, start - 8), start)),
                lead: lead(n), name: near ? far.sign : '',
                seen: join([...n.after, ...n.before].filter(isLetter)), told: toldAxes(text, n),
                firm: join([...signs('before'), ...signs('after')])
            };
        });
    };

    /** Deux nombres, dans l'ordre du texte : true si le premier est une latitude, d'après les noms et les directions qui les touchent ; null si rien ne le prouve. */
    const isLatFirst = (a, b) => {
        const axis = t => (t ? isLatSign(t.sign) : null), [pa, na, pb, nb] = [a.before[0], a.after[0], b.before[0], b.after[0]].map(axis), isAxes = (u, v) => u !== null && v !== null && u !== v;
        if (isAxes(pa, pb) && isAxes(na, nb)) return pa === na ? pa : null;
        // « Apt W 51.5055 N 0.116 » : « W 51.5055 » ou « 51.5055 N » ? « O: 38.7223 norte⏎9.1393 » : la direction en toutes lettres l'emporte sur la lettre.
        const size = t => t.end - t.start, isOwn = () => a.isTitled || b.isLent.before || (size(a.before[0]) === 1 && size(a.after[0]) > 2 && /^[NS]$/.test(a.after[0].sign));
        const isPlace = pa === false && na && nb === null && a.degrees <= 90 && /^[EW]$/.test(a.before[0].sign) && isOwn();
        if (isAxes(pa, pb)) return (na === null || nb === null || nb === pb) && !isPlace ? pa : null;
        if (na === false && pb === na && pa === null && a.isLent.after) return null; // « 41.0082 - E: 28.9784 S. Bento »
        if (isAxes(na, nb)) return pb === null || pa === null || pa === na ? na : null; // « Estació del Nord 2.1834 E, 41.3946 N »
        const isHeader = ([u, v]) => isAxes(axis(u), axis(v)) && v.isApart; // « Lange lat 52.52, 13.405 » n'en est pas un
        if (pa !== null && pb === null && nb === null) return isHeader(a.before) ? !pa : null; // « Long/Lat : 2.2945, 48.8584 »
        return pa === null && na === null && isHeader(b.after) ? nb : null; // « 2.2945, 48.8584 (lon, lat) »
    };

    /** « Paris 48.857 N 2.3522 E, Lyon 45.7641 N 4.836 E » : deux positions, chaque axe est nommé deux fois à côté d'un nombre.
     *  Rend les deux nombres de la première, null s'il n'y a qu'une position. */
    const firstOfTwo = (text, tokens) => {
        const isTied = (u, v) => Boolean(u && v) && v.start - u.end < 5 && Boolean(u.sign && v.value || u.value && v.sign), isJoined = (u, v) => Boolean(u) && u.end === v.start && !u.sign && !u.value;
        const tied = tokens.filter((t, i) => (isTied(tokens[i - 1], t) || isTied(t, tokens[i + 1])) && !(t.value && isJoined(tokens[i - 1], t))); // « WP1 N 48.8584 »
        const count = axis => tied.filter(t => axis.test(t.sign)).length;
        if (Math.min(count(/^[NS]$/), count(/^[EW]$/)) < 2 && Math.min(count(/lat/), count(/lng/)) < 2) return null;
        const isRank = t => [MEASURE, RANK].some(words => words.test(text.slice(Math.max(0, t.start - 40), t.start)));
        return tied.filter(t => t.value && !isRank(t)).slice(0, 2).map(t => degreesOf([t.value]));
    };

    // En allemand, « O » est l'est (Ost) ; en portugais, « L » (leste). En polonais, « w » devant un mot veut dire « dans » : « lon: 2.2945 w Paryżu ».
    const ownLetters = (text, lang) => {
        if (lang === 'de') return text.replace(/(^|[^\p{L}])O(?!\p{L})/gu, '$1E');
        if (lang === 'pt') return text.replace(/(\d[.,]\d{1,20} ?°? ?|[°'"] ?)L(?!\p{L})/gu, '$1E').replace(/(^|[^\p{L}\d.,])L(?= ?[:=]? ?\d{1,3}(?:[.,]\d| ?°))/gu, '$1E');
        const isKept = lang !== 'pl' || /\d ?°? ?[NS](?!\p{L})|(?:^|[^\p{L}])[NS] ?\d/iu.test(text);
        return isKept ? text : text.replace(/(\d ?°?) w (?=\p{L}{2})(?!(?:[Ll](?:at|ng|on)|[Ss]zer|[Dd][łl])\p{L}{0,12}\.? ?[:=]? ?[-+]?\d)/gu, '$1, '); // « lat 34.6037 w long 58.3816 W » : l'ouest
    };

    // Les directions des atlas : « 33,8568° südl. Breite », « 34,6037° szer. geogr. pd. », « latitude australe », « long. occ. », « southern latitude », « العرض الجنوبي ».
    const ATLAS = [/(^|[^\p{L}])(nördl|südl)\.? (?:geogr\p{L}*\.? )?br(?:eite)?(?!\p{L})\.?/giu,
        /(^|[^\p{L}])(östl|westl)\.? (?:geogr\p{L}*\.? )?l(?:änge)?(?!\p{L})\.?/giu,
        /(^|[^\p{L}])([сю]|[вз])\. ?[шд](?!\p{L})\.?/giu, // « 33.8568° ю. ш., 151.2153° в. д. »
        /(^|[^\p{L}])(?:szer|d[łl])\p{L}*\.? (?:geogr\p{L}*\.? )?(p[óo]?[łl]?n|po?[łl]?u?d|wsch|zach)\p{L}{0,8}\.?(?!\p{L})/giu,
        /(^|[^\p{L}])l(?:at|on)\p{L}{0,8}\.? (austr|bor[eé]|m[eé]rid|sep?t+ent|sett|orient|oc+id)\p{L}{1,9}/giu,
        /(^|[^\p{L}])l(?:at|ong?)\. ?(aust|bor|m[eé]r|sept|or|occ)\./giu,
        /(^|[^\p{L}])(northern|southern|eastern|western) l(?:at|ong)(?:itude)?(?!\p{L})/giu,
        /(^|[^\p{L}])(?:خط |دائرة )?(?:ال)?(?:عرض|طول) (?:ال)?(شمال|جنوب|شرق|غرب)\p{L}{0,3}(?!\p{L})/gu];
    const atlasLetter = word => (/^(?:n|bor|se[pt]|p.{0,2}n|شم|с)/i.test(word) ? 'N' : /^(?:s|aus|m|p|ج|ю)/i.test(word) ? 'S' : /^(?:we|z|oc|غ|з)/i.test(word) ? 'W' : 'E');
    /** « južna širina 33.8568, istočna dužina 151.2153 » : chaque direction devant le nom de son axe. « Gare du Nord lat 41.01 lon 28.978 » : une seule, un lieu.
     *  « 20.8 sud latitude 55.4 est longitude 12.5 » : un nombre avant la première, elles suivent leur nombre. */
    const NAMED_AXIS = /(^|[^\p{L}\p{M}\d°'"\s] ?|\d ?°? )([\p{L}\p{M}]{3,20}|[NSEWO]\.?) ([\p{L}\p{M}]{3,20})(?=\.? ?[:=]? ?[-+]?\d{1,3}(?:[.,]\d| ?°))/gu;
    const directedNames = (text, lang) => {
        const side = word => (/^[NSEWO]\.?$/.test(word) ? word[0].replace('O', 'W') : signOf(word, lang));
        const read = (word, name) => (/^(?:([NS])lat|([EW])lng)$/.exec(side(word) + signOf(name, lang)) || ['']).slice(1).join('');
        const found = [...text.matchAll(NAMED_AXIS)].filter(m => read(m[2], m[3])), isPair = /^(?:[NS][EW]|[EW][NS])$/.test(found.map(m => read(m[2], m[3])).join(''));
        return isPair && !/\d/.test(found[0][1]) ? text.replace(NAMED_AXIS, (all, start, word, name) => (read(word, name) ? start + read(word, name) : all)) : text;
    };
    const fromAtlas = (text, lang) => directedNames(ATLAS.reduce((words, form) => words.replace(form, (_, start, word) => start + atlasLetter(word)), text), lang);

    // Un mot qui relie deux nombres ; « x 9.19 e y 45.4642 » : y y nomme un axe.
    const LINKED = ['et|and|und|e|i|ve|dan|en|y', 'et|and|und|e|i|ve|dan|en'].map(words => new RegExp(`(\\d[°'".\\p{L} ]{0,40}\\p{L}) (?:(?:${words}) |و ?)(?=\\d)`, 'gu'));

    /** « Szerokość geograficzna », « خط العرض », « vĩ độ » : seul le nom de l'axe compte. « Ma position est 48.8584, 2.2945 » : « est » est le verbe. */
    const axisWords = (text, lang) => labelled(bareDirections(fromAtlas(ownLetters(text, lang), lang), lang))
        .replace(/(^|[^\p{L}\d.,])\d{1,3} ?[EO] (?=(?:[ÉE]TAGE|PISO|ANDAR|PLANTA)(?!\p{L}))/gu, '$1') // « 2E ETAGE »
        .replace(/(^|[^\p{L}])(?:g[eé]ogr\p{L}*\.?|геогр\p{L}*\.?|γεωγρ\p{L}*|جغراف\p{L}*|و?خط|و?دائرة|קו)(?= ?:| \p{L}| [-+]?\d)/giu, '$1')
        .replace(/ +/g, ' ') // sans cela, chaque mot retiré laisse une espace et une longue suite fige la page
        .replace(/(^|[^\p{L}])(vĩ|kinh) độ(?!\p{L})/giu, (_, start, axis) => start + (/^k/i.test(axis) ? 'lng' : 'lat'))
        .replace(/(\p{L}{1,20}) est ?:? (?=[-+]?\d{1,2}\.\d+[,; ]+[-+]?\d{1,3}\.\d+[.!]?$)/iu, (all, word) => (/^l(?:ng|on)/i.test(word) ? all : word + ' : '))
        .replace(LINKED[isGrid(text) ? 1 : 0], '$1, '); // « 23.5505 Sul e 46.6333 Oeste » : « e » n'est pas l'est

    const MGRS = /^(?:mgrs ?:? ?)?\d{1,2} ?(?!deg ?\d{0,3}(?!\d))[C-HJ-NP-X] ?[A-HJ-NP-Z][A-HJ-NP-V] ?\d{1,5} ?\d{0,5}(?![\d.,°'"])/i;

    const NMEA = /\d{4}\.\d+,[NS],\d{5}\.\d+,[EW]/i; // « $GPGGA,123519,4807.038,N,01131.000,E,1,08 »

    /** Un mot de direction ne compte que si les deux axes en ont une (« longitude : 2.2945 sur Google Maps » n'est pas au sud), ou s'il touche son nombre :
     *  « 40.4168, 3.7038 oeste merci », et en turc « 9.139 B; » mais pas « 28.9784 B Blok ». */
    const keptWords = (measured, lang, read, lone) => {
        const hasBoth = /(?:^|[^\p{L}])[NS](?!\p{L})/u.test(read) && /(?:^|[^\p{L}])[EWO](?!\p{L})/u.test(read);
        const isTied = () => /\d ?°? ?(?:S[,; ]+\d|W(?!\p{L}))/u.test(signWords(measured, undefined, /[NSEW]/)) || /\d ?°? ?(?:S[,; ]+\d|W(?! ?-?\p{L}))/u.test(lone);
        return hasBoth || isTied() ? read : signWords(measured, lang, /lat|lng/);
    };

    /** « Lat - 48.8584 N », « 48.8584 N - 2.2945 E », « N 48°51'30" - E 2°17'40" » : un tiret qui sépare devient une ponctuation. */
    const separated = words => words.replace(DASHED, (all, name, at, whole) => (/\d ?[°'"]? ?.?$/.test(whole.slice(Math.max(0, at - 3), at + 1)) ? all : name + ': '))
        .replace(/((?:[.,]\d{1,20} ?°?|[°'"]) ?[NS]) ?[-\u2013\u2014] (?=\d{1,3}(?:[.,]\d{1,20}| ?°[\d.,'" ]{0,30}) ?°? ?[EWO](?!\p{L}))/giu, '$1, ')
        .replace(/((?:^|[^\p{L}\d])[NS] ?\d{1,2}(?:[.,]\d{1,20}| ?°[\d.,'" ]{0,30}) ?°?) ?[-\u2013\u2014] (?=[EWO] ?\d)/giu, '$1, ');

    /** « 33.8568 degrees south », « 34.6037 Sur, 58.3816 Oeste », « Breite 48.8584 » : sans cette étape, le signe ou l'axe était perdu.
     *  `pair` : deux noms ou deux directions et leurs deux nombres, s'il y en a. `words` : le texte, ses mots remplacés par leurs signes. */
    const plainWords = (text, lang) => {
        if (MGRS.test(text) || NMEA.test(text)) return { pair: null, words: text, isOnce: true, numbers: [] }; // « 31U DL 48251 12678 » : « DL » n'est pas « dł. »
        const measured = signWords(axisWords(text, lang), lang, /[°'"]/), read = signWords(measured, lang, /lat|lng|[NSEW]/);
        const letters = asLetters(read), directed = NAMED.reduce((words, name, i) => words.replace(name, i < 2 ? '$1 ' : '$1'), letters);
        const lone = signWords(measured, lang, /[NSEW]/);
        // « Gare de l'Est 48.8768 N, 2.3591 » : une direction en toutes lettres et une seule lettre, ce mot-là nomme un lieu.
        const near = directionNames(measured).filter(({ start, end }) => /\d ?[°'"]? ?\)?$/.test(measured.slice(Math.max(0, start - 5), start)) || /^[ .:=(]{0,3}\d/.test(measured.slice(end, end + 5)));
        const pair = namedPair(measured, letters) || directedPair(directed, asLetters(lone), near.length);
        const words = directed !== letters || ALONE.test(measured) ? directed : keptWords(measured, lang, read, lone); // « 34.6037 Sur » : une moitié de coordonnée
        const tokens = tokensOf(measured, lang), marks = { words: separated(words), isOnce: isNamedOnce(measured, letters) };
        if (isOpposed(measured, tokens) || TYPED_ZERO.test(text)) return { ...marks, pair: UNREADABLE, numbers: [], first: null };
        // Les preuves se lisent sans l'unité entre parenthèses (« Lat (deg) 48.8584 »), puis sans les dates (« S11° - W55° 24/12/2026 »).
        const plain = measured.replace(/ ?\( ?(?:deg|grad|°)\p{L}{0,4} ?\)/giu, ''), dateless = plain.replace(CLOCK, (_, start, clock) => start + ' '.repeat(clock.length));
        const numbers = [...new Set([plain, dateless])].flatMap(part => provenNumbers(part, tokensOf(part, lang)));
        return { ...marks, pair, isLone: tokens.filter(t => t.value).length === 2, numbers, first: firstOfTwo(measured, tokens) };
    };

    // Un sud ou un ouest écrit loin de son nombre : « 40.7128, 74.0060 (nord, ouest) », « S latitude and W longitude: 33.4489, 70.6693 ».
    // Le moteur le perdait et rendait un point au nord ou à l'est : il ne le lit toujours pas, mais ne rend plus ce point.

    // « 33.8688° S », « 33.8688 degrees south », « 33.4489 al sur », « 74.006 à l'ouest » ; « S: 33.8688 », mais pas « Paris (O) 48.8584 ».
    const AFTER_NUMBER = /\d[^\p{L}\d]{0,6}(?:(?:deg\p{L}{0,8}|gra[du]\p{L}{0,8}|a|al|ao|au|[àa] l|im|to the|both)[^\p{L}\d]{1,3})?$/iu, BEFORE_NUMBER = /^\s?[:=]?\s?[-+]?\d/;
    // « South Bank », « zachód słońca », « ouest de Paris », « S-Bahn » : un nom ; mais « west of Greenwich », « au sud de l'équateur » disent l'hémisphère.
    const NAME = /^(?:-| (?!l(?:at|on|ng)|(?:y|e|et|and|und|en) |\p{L}{2,3} (?:the |l')?(?:greenwich|[eéä](?:qu|cu)a[td]|prime|(?:null)?m[eé]rid)))\p{L}/iu;
    // Des directions que les détecteurs ne lisent pas : « suroeste », « Südhalbkugel », « southern », « SE ».
    const FAR_WORDS = new Map([['S', 'SE SO austral australe meridional meridionale méridionale южное déli sudică južne'],
        ['W', 'NW occidental occidentale ocidental западное nyugati vestică zapadne'], ['SW', 'SW']].flatMap(([sign, words]) => words.split(' ').map(word => [word, sign])));
    const EQUATOR = /^ \p{L}{2,3}(?: |ll')(?:the |l')?(?:greenwich|[eéä](?:qu|cu)a[td]|równik|ekvator|экватор)/iu; // « au sud de l'équateur », « west of Greenwich »
    const HALF = /^(?:h?[eé]mis(?:ph|f)|halbkugel|półkul|yarı|полушари|الكرة|النصف)/iu;

    /** Ce que dit un mot, seul : une direction (« S », « W », « SW »), un nom d'axe ou « hemisphere » ; rien sinon. */
    const farSign = (word, lang) => {
        const read = other => (/^[nsewo]$/i.test(other) ? LETTERS[lang]?.get(other.toLowerCase()) || other.toUpperCase().replace('O', 'W') : signOf(other, lang) || '').replace(/^[°'"]$/, '');
        const known = HALF.test(word) ? 'hemisphere' : FAR_WORDS.get(word) || FAR_WORDS.get(word.toLowerCase()) || read(word.replace(/^(latitude|longitude)s$/i, '$1'));
        if (known) return known;
        const simple = word.replace(/(\p{L}{3})(?:ern|elijke|halbkugel)$|^ال/iu, '$1'), west = simple.replace(/(\p{L}{3})(?:west|ouest|oeste|ovest)$/iu, '$1');
        return west !== simple ? read(west) + 'W' : simple === word ? '' : read(simple);
    };

    /** Les mots d'un texte qui disent une direction ou un axe. Après une apostrophe, seuls « à l'ouest » et « l'hémisphère » comptent, pas « Gare de l'Ouest ». */
    const farWords = (text, lang) => {
        const seen = new Map(), read = word => seen.get(word) ?? seen.set(word, farSign(word, lang)).get(word);
        return [...text.matchAll(/[\p{L}\p{M}]+/gu)].map(({ 0: word, index }) => ({ word, start: index, end: index + word.length })).filter(({ word, start, end }) => {
            const isQuoted = text[start - 1] === "'" && !/[àa] l'$/i.test(text.slice(Math.max(0, start - 4), start)) && !/^h?[eé]mis/i.test(word);
            return word.length < 15 && text[end] !== "'" && !isQuoted;
        }).map(item => ({ ...item, sign: read(item.word) })).filter(({ sign }) => sign);
    };

    /** Cette direction va avec un nombre, ou avec le mot « hémisphère », « latitude » ou « longitude » qui la touche. */
    const isHemisphere = (text, lang, words, i) => {
        const { word } = words[i], isTouch = (u, v) => /^[^\p{L}\d]{1,3}$/u.test(text.slice(u.end, v.start));
        // « S lat », « longitude ouest », « hémisphère sud », mais pas « Hôtel W Latitude : 48.8584 »
        const isAxisOf = (side, axis) => Boolean(axis) && axis.sign.length > 2 && (axis.sign === 'hemisphere' || (axis.sign === 'lat' ? /[NS]/ : /[EW]/).test(side));
        // Deux directions côte à côte n'en font qu'une : « 74.006 (north, west) », « 2.2945 (sud-est de Paris) ».
        const isPair = (u, v) => Boolean(u && v) && /^(?:[NS][EW]|[EW][NS])$/.test(u.sign + v.sign) && isTouch(u, v);
        const from = isPair(words[i - 1], words[i]) ? i - 1 : i, to = isPair(words[i], words[i + 1]) ? i + 1 : i, first = words[from], last = words[to];
        const before = words[from - 1], next = words[to + 1], side = words.slice(from, to + 1).map(item => item.sign).join('');
        const lead = text.slice(Math.max(0, first.start - 24), first.start), after = text.slice(last.end, last.end + 24), isName = NAME.test(after);
        if (/halbkugel$/i.test(word) || EQUATOR.test(after)) return true; // « auf der Südhalbkugel »
        if (isAxisOf(side, before) && isTouch(before, first) && !isName) return true; // « hémisphère sud », mais « latitude sur la carte »
        if (first.word.length > 2 && /\p{L}-$/u.test(lead)) return false; // « Corse-du-Sud », « Rive-Sud »
        if (isAxisOf(side, next) && text.slice(last.end, next.start) === ' ' && !/^(?:[Ss]u[rl]|[swo])$/.test(last.word)) return true; // « südliche Breite », mais « 30 s lat »
        // « 30 s », « sur la carte », « B Blok »
        if (isName || (from === to && !FAR_WORDS.has(word) && (/^[swo]$/.test(word) || isWeak(word, lang)))) return false;
        // « S: 33.8688 », « (S, O) 22.9519 », mais pas « Parking Ouest : 48.8584 » ni « (sud-ouest) 48.8584 »
        const isBefore = BEFORE_NUMBER.test(after) || (/[,/;&|]/.test(text.slice(first.end, last.start)) && BEFORE_NUMBER.test(after.replace(/^\)/, '')));
        return AFTER_NUMBER.test(lead) || (isBefore && !/\p{L} ?$/u.test(lead));
    };

    /** Un sud ou un ouest est écrit, et le point lu est au nord ou à l'est. Un lien n'est pas concerné, ni un nombre qui touche sa propre
     *  direction : un autre « Sud » nomme alors un lieu (« Port Sud 43.5 N 3.9 E », « Camping S. 34°01' N 6°50' W »). */
    const isHemisphereLost = (written, lang, { type, lat, lng }, numbers) => {
        if (!/^(?:decimal(?!_with_direction)|dms|ddm|hemisphere_words)/.test(type)) return false;
        const isOwn = (value, plus, minus) => numbers.some(n => Math.abs(n.degrees - value) < 0.002 && [...n.seen].find(sign => sign === plus || sign === minus) === plus);
        const isOpen = [lat > 0 && !isOwn(lat, 'N', 'S'), lng > 0 && !isOwn(lng, 'E', 'W')];
        if (!isOpen[0] && !isOpen[1]) return false;
        // Un accent à part (texte copié d'un Mac) ou un caractère invisible cacherait le mot
        const text = written.normalize('NFC').replace(/[\u00AD\u200B-\u200F\u2060\uFEFF]/g, '');
        const words = farWords(text, lang), signs = words.filter((item, i) => item.sign.length < 3 && isHemisphere(text, lang, words, i)).map(item => item.sign).join('');
        return (isOpen[0] && signs.includes('S')) || (isOpen[1] && signs.includes('W'));
    };

    // ---------- Une position écrite à part ----------

    // Un nombre de position : trois décimales au moins, ou des degrés et leurs minutes.
    const PRECISE = /(?:^|[^\d.])\d{1,3}(?:\.\d{3,20}(?!\d|\.\d)|,\d{3,20}(?!\d|[.,]\d)| ?° ?\d{1,2}(?:[.,]\d{1,20})? ?')/;
    // « 4,5 (2.345) », « 1.250 / 2.345 » : une note, un prix, un nombre d'avis ; trois décimales peuvent être des milliers, sauf avec
    // un degré (« 37.617° ») ou les noms des deux axes (« Lat 48 51.500 Long 2 17.700 »).
    const SURE = /(?:^|[^\d.])\d{1,3}(?:\.\d{4,20}(?!\d|\.\d)|,\d{4,20}(?!\d|[.,]\d)|[.,]\d{3} ?°| ?° ?\d{1,2}(?:[.,]\d{1,20})? ?')/;
    // Du code, un tableau, « x;y », « Rechtswert », Greenwich, l'équateur, « südl. Br. » : l'ordre et le signe des nombres dépendent alors de tout le texte.
    const WHOLE = /[[\]{}<>\\|\t]|l(?:at|ong)itud|"\s?:|(?:^|[^\p{L}])x(?!\p{L}).{0,40}[^\p{L}]y(?!\p{L})|easting|northing|ab?s?ciss?[ae]|odcięt|rechts(?:wert| ?[,/])|ostwert|m[eé]rid\p{L}+ ?[,/] ?paral|sağa|boy\.|long[is] ?,|xcoord|coordx|geo(?:json|m(?!\p{L}))|wkt|kml|postgis|invers|reversed|greenwich|[eéä](?:qu|cu)a[td]|równik|ekvator|الاستواء|(?:s[uü]d|n[oö]rd|west|[oö]st)l\.|südbreit|(?:^|[^\p{L}])[ns]\. ?br\./iu;
    // « Coordonnées sud », « GPS West » : la direction parle de la position, pas d'un lieu.
    const POSITION_WORD = /[ck]oo?rd|kordinat|posi[ctz]|pozy[cs]|konum|gps|إحداثي|موقع/iu;
    // Un sud, un ouest ou un signe moins, sous une forme que signOf ne connaît pas : « na południu », « Sydney (płd.) », « güneyde », « signe moins ».
    const FAR_SIDE = /(?:^|[^\p{L}])(?:południ|płd|zachod|ujemn|güney|westl|eksi|n[eé]gati|south(?:er|w)|(?:moins|minus|menos|meno|sth)(?! ?\p{L}))|جنوب|سالب|ناقص|\( ?- ?\)/iu;
    // « 33.9249, 18.4241⏎South Africa » : un nom, mais d'un pays du sud, alors que le point lu est au nord. « South Korea » n'en est pas un.
    const SOUTHERN = /(?:^|[^\p{L}])(?:s(?:outh(?:ern)?|ud|üd|ur)|güney|zuid)[- ]?[aáä](?:fri|m[eé]r|ustral)/iu;
    // « [14:32, 26/12/2026] Marie : 48.8584, 2.2945 » : une ligne copiée de WhatsApp.
    const CHAT_DATE = /(^|\n)\[(?=[^\]\n]{0,24}\d:\d\d)[\d/.:, \u202Fapm-]{8,30}\] /gi;
    // « center: [2.2945, 48.8584] », « ST_MakePoint(2.2945, 48.8584) » : du code, dont rien ne dit l'ordre.
    const CODE = /[[{]|[a-z_]\(/i;
    // Une paire entière dans une phrase : « Tour Eiffel (48.8584, 2.2945), 75007 Paris », « 24/12/2026 10:30 48.8584,2.2945 ». Ni dans une liste ou un tableau
    // (« 12, 48.8584, 2.2945, 35 », « Paris,48.8584,2.2945 »), ni après des degrés (« 41 24.2028, 2.1734 »), un nom de fonction (« ST_MakePoint(2.2945, 48.8584) ») ou un tiret collé à un mot.
    const PAIR = /-?\d{1,3}\.\d{4,20}, ?-?\d{1,3}\.\d{4,20}(?![\d.]| ?[°'"])/;
    const OPEN = /(?:^|(?:^|\s)\( ?|:|[^\d\s°'",;(][,;]?\s+|\d[:h/-]\d{1,4}[,;]?\s+|(?:^|\D)\d{4,9},?\s+)$/, CLOSED = /^(?!\s*[,;]?\s*-?\d{1,3}(?:[.,]\d+)?\s*(?:[,;]|$))(?:$|[\s)]|[.,;:!](?:\s|$))/;

    // « 1.200 x 0.800 x 1.450 m », « 2,550 m », « 1.2500 % » : une mesure, un prix, un taux. En minuscules : « M : 06… » est un mobile. Pas « 44d54.4203m », des minutes.
    const SIZED = /(^|[^\d.,d°])\d{1,3}[.,]\d{3,20}(?:(?: ?[xX×*] ?\d{1,3}(?:[.,]\d{1,20})?){2,5}|(?: ?[xX×*] ?\d{1,3}[.,]\d{1,20})? ?(?:[cdkm]?m[²³23]?|[kK][gG]|g|ft|lbs?|[€$£%₺]|zł|DH|° ?[CF]|م|كجم|كغ)(?![\p{L}\d'²³]))/gu;
    // Largeur et longueur, dans les langues où ce sont aussi les noms des axes : « Breite: 2,550⏎Länge: 12,350 ».
    const LENGTH = /^(?:breite|länge|szerokość|długość|(?:ال)?(?:عرض|طول)|breedte|lengte)$/iu;

    /** Deux nombres de position au moins : aucune recherche d'adresse ne les comprend, elle rendrait un lieu au hasard. */
    const isSure = text => SURE.test(text) || [/(?:^|[^\p{L}])lat(?:itud\p{L}*)?(?!\p{L})/iu, /(?:^|[^\p{L}])l(?:ng|ong?(?:itud\p{L}*)?)(?!\p{L})/iu].every(name => name.test(text));
    const hasTwoNumbers = written => {
        const text = written.replace(SIZED, '$1 ');
        return (text.match(new RegExp(PRECISE, 'g')) || []).length > 1 && isSure(text);
    };

    /** « nº 1.250 e 1.252 », « n. 1.250 e 1.252 », « N.ºs 5.250 o 5.252 » : des numéros de rue, ni nord ni est. */
    const HOUSE_NUMBER = /(^|[^\p{L}])n(?: ?°|\. ?°?) ?(?:o?s)?\.?(?= ?\d)/giu;
    const lettersOf = line => line.match(/[\p{L}\p{M}]+/gu) || [];

    // « Longitude et latitude : », « Längen- und Breitengrad: » : un titre qui nomme la longitude d'abord.
    const LNG_NAME = /(?:^|[^\p{L}])(?:l(?:ng|on(?:g(?:itud\p{L}{0,3})?)?)|länge(?:n|ngrade?)?|długość|boylam\p{L}{0,3}|[وب]?(?:ال)?طول)(?!\p{L})/iu;
    const LAT_NAME = /(?:^|[^\p{L}])(?:lat(?:itud\p{L}{0,3})?|breite(?:ngrade?)?|szerokość|enlem\p{L}{0,3}|و?(?:ال)?عرض)(?!\p{L})/iu;
    const LNG_FIRST = `${LNG_NAME.source}\\D{0,40}${LAT_NAME.source}(?!\\D{0,40}${LNG_NAME.source})`, TITLE_ABOVE = new RegExp(`${LNG_FIRST}\\D{0,40}$`, 'iu'), TITLE_BELOW = new RegExp(`^\\D{0,30}${LNG_FIRST}`, 'iu');
    /** Un tel titre va-t-il avec deux nombres dont le premier est lu comme la latitude ? Non si l'un des deux a son propre nom. */
    const isLngTitled = (text, lat, lng) => {
        const written = [...text.matchAll(/\d+(?:[.,]\d+)?/g)].map(({ 0: all, index }) => ({ value: Number(all.replace(',', '.')), start: index, end: index + all.length }));
        const [u, v] = [lat, lng].map(value => written.find(n => Math.abs(n.value - Math.abs(value)) < 1e-6));
        if (!u || !v || u.start > v.start || LNG_NAME.test(text.slice(u.end, v.start))) return false;
        const before = text.slice(Math.max(0, u.start - 120), u.start);
        return TITLE_ABOVE.test(before) || (!LAT_NAME.test(before) && TITLE_BELOW.test(text.slice(v.end, v.end + 120)));
    };

    /** Ce que dit un mot de la position : une direction, un axe ou une unité ; « x » et « y » sont des axes. */
    const markOf = (word, lang) => (/^[nsewo]$/i.test(word) ? word.toUpperCase().replace('O', 'W') : /^[xy]$/i.test(word) ? 'lat' : signOf(word, lang) || '');

    /** Une ligne faite seulement de noms d'axe, de directions, de signes et de petits nombres (« Latitude », « S », « 48 ») : elle va avec la position. Pas une heure ni un téléphone. */
    const isMark = (line, lang) => {
        const numbers = line.match(/\d+/g) || [];
        return lettersOf(line).every(word => markOf(word, lang)) && numbers.length < 4 && numbers.every(n => n.length < 4) && !/^\s*\d{1,2}[:h]\d{2}\s*$/.test(line);
    };

    /** Un nom ou une direction pour chacun des deux axes : « Lat 48.858, Long 2 ». Ni « x », ni des mesures. */
    const isNamed = (text, lang) => {
        const signs = lettersOf(text.replace(HOUSE_NUMBER, '$1')).filter(word => !LENGTH.test(word) && !/^[xy]$/i.test(word)).map(word => markOf(word, lang)), hasAxis = axis => signs.some(sign => axis.test(sign));
        return hasAxis(/^(?:[NS]|lat)$/) && hasAxis(/^(?:[EW]|lng)$/) && text.replace(SIZED, '') === text;
    };

    const splitPair = line => {
        const m = PAIR.exec(line), before = m ? line.slice(0, m.index) : '', after = m ? line.slice(m.index + m[0].length) : '';
        // « Obelisco - 34.6037, -58.3816 », « GPS : - 33.8688, 151.2093 » ; le vrai signe moins signe toujours
        const isSign = /\u2212\s*$/.test(before) || (/[-\u2010-\u2015]\s*$/.test(before) && m[0].includes('-')) || /[:=(]\s*[-\u2010-\u2015]\s*$/.test(before);
        if (!m || !OPEN.test(before) || !CLOSED.test(after) || isSign) return [{ line }];
        return [{ line: before, isClose: /\p{L}\s+$/u.test(before) }, { line: m[0] }, { line: after, isClose: /^\s+\p{L}/u.test(after) }].filter(piece => /[\p{L}\d]/u.test(piece.line));
    };

    /** Une ligne parle de la position : elle nomme un axe, un hémisphère ou deux directions (« Longitude, latitude », « S/W »), finit par une lettre de direction
     *  ou n'a que des abréviations (« ю.ш., з.д. »). La retirer changerait l'ordre ou le signe des nombres. */
    const isSpoken = (line, lang) => {
        const signs = farWords(line, lang).map(({ sign }) => sign).join(' '), hasWord = /\d|[\p{L}\p{M}]{3}/u.test(line);
        return WHOLE.test(line) || /[lh]/.test(signs) || (/[SW]/.test(signs) && POSITION_WORD.test(line)) || (/[NS]/.test(signs) && /[EW]/.test(signs)) || /(?:^|[^\p{L}'])[NSEWO][^\p{L}\d]*$/u.test(line)
            || (lettersOf(line).length > 0 && (!hasWord || isMark(line, lang)));
    };

    /** « Sydney South. », « na południu », « 35 m Ouest » : un sud ou un ouest, sur une ligne qui n'est pas une adresse (« 75007 Paris Ouest », « London SW1A 2AA »). */
    const isFarSide = (written, lang) => {
        const line = written.replace(/\S+:\/\/\S+/g, ' '); // « https://w3w.co/… » n'a pas de direction
        const isAddress = /\d{4}|(?:^|[^\p{L}\d])\d[A-Z][A-Z\d](?![\p{L}\d])/u.test(line) || (/\d/.test(line) && lettersOf(line).filter(word => word.length > 2).length > 2);
        return !isAddress && (FAR_SIDE.test(line) || farWords(line, lang).some(({ word, sign }) => /^[NSEW]*[SW]/.test(sign) && !/^\p{Ll}$/u.test(word)));
    };

    /** Ce qui suit la position commence-t-il comme une direction ? `name` : « O'Tacos », « N7 », « S-Bahn », « West of London », « Ouest France » sont des noms.
     *  `doubt` : « W Barcelona », « O 12 rue Lepic », « west end » peuvent aussi finir le nombre d'avant, comme « 74.0060 West New York » sur la même ligne (`isClose`).
     *  '' s'il ne dit rien d'une direction. */
    const sideOfLine = ({ line, isClose }, lang) => {
        const [, word, after] = /^[^\p{L}\p{M}\d]*([\p{L}\p{M}]+)(.*)$/su.exec(line) || [];
        if (!word || !/^[NSW]$/.test(markOf(word, lang))) return ''; // « E. Leclerc » : à l'est ou non, le point est le même
        const isName = isWeak(word, lang, after) || (isClose ? /^(?:['&]\p{L}|\d)/u : /^(?:['.&/-]\p{L}|' \p{L}|\d)/u).test(after);
        return isName ? 'name' : !isClose && word.length > 2 && /^\p{Lu}/u.test(word) && /^ \p{L}{2}/u.test(after) ? 'title' : 'doubt';
    };

    /** Les mots des lignes `marks` nomment chaque nombre (« Latitude⏎48.8584⏎Longitude⏎2.2945 ») ; un titre (« Lon », « S, W ») dirait autre chose. */
    const isLabelled = (names, positions) => {
        const lats = names.flat().filter(sign => /^(?:[NS]|lat)$/.test(sign)).length;
        return names.every(list => list.length < 2) && (names.flat().length === 0 || (positions === 2 && names.flat().length === 2 * lats));
    };

    /** Les lignes qui portent la position, et ce que dit la suivante (voir sideOfLine). null si tout le texte va avec elle, ou si le reste en dit l'ordre ou l'hémisphère.
     *  `alone` : « Longitude : 2.2945⏎Ouest », une direction seule sur sa ligne ; `isHalf` : « 40.7128° N, 74.0060°⏎W New York », l'autre nombre a la sienne ;
     *  `isSure` : les noms des deux axes ou deux nombres précis, et non une mesure, une note, un prix ou un nombre d'avis ; `isVague` : sans signe ni direction, à côté d'un sud ou d'un ouest ;
     *  `isSouth`, `isWest` : la position elle-même dit un sud ou un ouest. */
    const positionPart = (text, lang) => {
        const pieces = text.replace(CHAT_DATE, '$1').split('\n').flatMap(splitPair).filter(({ line }) => line.trim()), lines = pieces.map(({ line }) => line);
        const kinds = lines.map(line => (PRECISE.test(line) ? 'position' : isMark(line, lang) ? 'mark' : ''));
        let from = kinds.indexOf('position'), to = kinds.lastIndexOf('position');
        if (from < 0 || kinds.slice(from, to).includes('')) return null;
        while (kinds[from - 1]) from--;
        while (kinds[to + 1]) to++;
        const rest = [...lines.slice(0, from), ...lines.slice(to + 1)], part = lines.slice(from, to + 1).join('\n'), isSigned = /(?:^|[^\p{L}\d])[-\u2010-\u2015\u2212] ?\d/u.test(part);
        const signsOf = kind => lines.slice(from, to + 1).filter((_, i) => kinds[from + i] === kind).map(line => lettersOf(line).map(word => markOf(word, lang)).filter(sign => /^[NSEWl]/.test(sign)));
        const names = signsOf('mark'), positions = signsOf('position'), hasSide = positions.flat().some(sign => /^[NSEW]$/.test(sign)), [first, second] = names.flat();
        if (!second && /^[SW]$/.test(first || '') && !isSigned && !hasSide) return { side: 'alone', isLat: first === 'S' };
        const isDashed = /(?:^|[\s(])[-\u2010-\u2015]\s+\d/.test(part); // « Posición :⏎- 34.6037, - 58.3816 » : un signe ou une puce
        const axes = positions.map(list => list.filter(sign => /^l/.test(sign)).length), isTitle = axes.length > 1 && Math.max(...axes) > 1; // « (longitude puis latitude) : 2.2945⏎48.8584 »
        if (!rest.length || isDashed || isTitle || (CODE.test(part) && !Math.max(...axes)) || !isLabelled(names, positions.length) || rest.some(line => isSpoken(line, lang))) return null;
        const [previous, next] = [pieces[from - 1], pieces[to + 1]].map(piece => piece || { line: '' });
        const isTouched = previous.isClose && !isSigned && markOf(lettersOf(previous.line).pop(), lang) === 'S'; // « Sydney South 33.8688, 151.2093 »
        if (isTouched || /(?:^|[^\p{L}])(?:moins|minus|menos|meno)\s*$/iu.test(previous.line)) return null; // « position moins⏎33.8688, 151.2093 »
        // « 40.7484, -73.9857⏎W 34th St » : qui écrit les signes n'écrit pas les directions. Sur la même ligne, le signe est celui du dernier nombre.
        const side = sideOfLine(next, lang), isTold = isSigned && (!next.isClose || /[-\u2010-\u2015\u2212] ?[\d.,]+$/.test(part));
        const isVague = !isSigned && !hasSide && rest.some((line, i) => SOUTHERN.test(line) || ((i !== from || !side) && isFarSide(line, lang))); // la ligne suivante, si `side` la nomme, est déjà jugée
        const told = lettersOf(part).filter(word => lang !== 'de' || !/^o$/i.test(word)).map(word => markOf(word, lang)); // « O » : Ost en allemand
        return { text: part, isSouth: told.includes('S'), isWest: told.includes('W'), isVague, isSure: isNamed(part, lang) || hasTwoNumbers(part), side: side && isTold ? 'name' : side, isHalf: !isSigned && hasSide && /^[td]/.test(side) };
    };

    return {
        plainWords,
        positionPart,
        isOfPlace,
        hasTwoNumbers,
        isHemisphereLost,
        isLatFirst,
        isLngTitled,
        isStrange,
        isCutPoint,
        utmZone, utmBand, forwardUtm, inverseUtm, formatUtm, utmToLatLng,
        formatMgrs, mgrsToLatLng,
        plusCodeKind, encodePlusCode, decodePlusCode, recoverNearest,
        decodeGeohash, googlePlaceId, isInView
    };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = GeoCodecs;
} else {
    window.GeoCodecs = GeoCodecs;
}
