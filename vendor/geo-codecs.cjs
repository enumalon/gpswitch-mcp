/**
 * GPSwitch Geo Codecs : UTM, MGRS, Plus Code (Open Location Code), Geohash.
 * Fonctions pures, sans DOM ni reseau, sans dependance.
 *
 * UTM : serie de Kruger (Karney 2011, ordre 6) sur l'ellipsoide WGS84.
 * Plus Code : algorithme de la specification Open Location Code, adapte de
 *   https://github.com/google/open-location-code (Apache License 2.0,
 *   Copyright 2014 Google Inc.). Licence : http://www.apache.org/licenses/LICENSE-2.0
 *   Adaptation locale : arithmetique entiere, encodage et decodage seulement.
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

    return {
        utmZone, utmBand, forwardUtm, inverseUtm, formatUtm, utmToLatLng,
        formatMgrs, mgrsToLatLng,
        plusCodeKind, encodePlusCode, decodePlusCode,
        decodeGeohash
    };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = GeoCodecs;
} else {
    window.GeoCodecs = GeoCodecs;
}
