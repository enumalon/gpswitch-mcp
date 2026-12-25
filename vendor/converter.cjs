/**
 * GPSwitch Converter Module
 * Converts coordinates to all formats and generates app links
 * @version 4.0.0
 */

class GPSConverter {
    constructor() {
        this.detector = new InputDetector((lat, lng) => this.generateAllFormats(lat, lng));
    }

    /**
     * Main conversion method
     * @param {string} input - User input
     * @returns {Promise<Object>} Conversion result with all formats
     */
    async convert(input) {
        // Detect format
        const detection = this.detector.detect(input);

        if (!detection.success) {
            // Un lien sans position peut porter l'identifiant de la fiche : la recherche donnera le point.
            if (detection.placeId) return { ...detection, requiresGeocoding: true };
            throw new Error(detection.error || 'DETECTION_FAILED');
        }

        // If needs geocoding, delegate to geocoder
        if (detection.needsGeocoding) {
            return {
                ...detection,
                requiresGeocoding: true
            };
        }

        // Plus Code, UTM, MGRS en entrée : décodage local vers lat/lng (aucun appel réseau)
        const point = this.resolveStructured(detection);
        if (point) {
            return this.buildResult({ ...detection, lat: point.lat, lng: point.lng });
        }

        return this.buildResult(detection);
    }

    /**
     * Décode un Plus Code, un UTM ou un MGRS détecté. Retourne {lat, lng} ou null si l'entrée
     * n'est pas de ce type. Lève une erreur à code court (shortPlusCode, invalidUtm...) sinon.
     */
    resolveStructured(detection) {
        if (detection.needsDecoding && detection.plusCode) {
            return this.decodePlusCode(detection.plusCode);
        }
        if (detection.needsConversion && detection.type === 'utm') {
            return GeoCodecs.utmToLatLng(detection.zone, detection.band, detection.easting, detection.northing);
        }
        if (detection.needsConversion && detection.type === 'mgrs') {
            return GeoCodecs.mgrsToLatLng(detection.zone, detection.band, detection.square, detection.coordinates);
        }
        return null;
    }

    decodePlusCode(code) {
        const kind = GeoCodecs.plusCodeKind(code);
        if (kind === 'short') throw new Error('shortPlusCode');
        if (kind !== 'full') throw new Error('invalidPlusCode');
        return GeoCodecs.decodePlusCode(code);
    }

    buildResult(detection) {
        const formats = this.generateAllFormats(detection.lat, detection.lng);
        const links = this.generateLinks(detection.lat, detection.lng);

        return {
            ...detection,
            formats,
            links,
            converted: true
        };
    }

    /**
     * Generate all coordinate formats
     * Labels use i18n keys that will be translated in display
     */
    generateAllFormats(lat, lng) {
        return [
            {
                id: 'decimal',
                labelKey: 'formats.decimal',
                label: 'Décimal',
                value: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
                copyValue: `${lat.toFixed(6)}, ${lng.toFixed(6)}`
            },
            {
                id: 'decimal_inverted',
                labelKey: 'formats.decimalInverted',
                label: 'Décimal inversé (lng, lat)',
                value: `${lng.toFixed(6)}, ${lat.toFixed(6)}`,
                copyValue: `${lng.toFixed(6)}, ${lat.toFixed(6)}`
            },
            {
                id: 'dms',
                labelKey: 'formats.dms',
                label: 'DMS (Degrés Minutes Secondes)',
                value: this.toDMS(lat, lng),
                copyValue: this.toDMS(lat, lng)
            },
            {
                id: 'dms_compact',
                labelKey: 'formats.dmsCompact',
                label: 'DMS Compact',
                value: this.toDMSCompact(lat, lng),
                copyValue: this.toDMSCompact(lat, lng)
            },
            {
                id: 'ddm',
                labelKey: 'formats.ddm',
                label: 'DDM (Degrés Décimaux Minutes)',
                value: this.toDDM(lat, lng),
                copyValue: this.toDDM(lat, lng)
            },
            {
                id: 'geouri',
                labelKey: 'formats.geouri',
                label: 'GeoURI',
                value: `geo:${lat.toFixed(6)},${lng.toFixed(6)}`,
                copyValue: `geo:${lat.toFixed(6)},${lng.toFixed(6)}`
            },
            {
                id: 'plus_code',
                labelKey: 'formats.plusCode',
                label: 'Plus Code',
                value: this.generatePlusCode(lat, lng),
                copyValue: this.generatePlusCode(lat, lng)
            },
            {
                id: 'utm',
                labelKey: 'formats.utm',
                label: 'UTM',
                value: this.toUTM(lat, lng),
                copyValue: this.toUTM(lat, lng)
            },
            {
                id: 'json',
                labelKey: 'formats.json',
                label: 'JSON',
                value: JSON.stringify({ lat, lng }, null, 2),
                copyValue: JSON.stringify({ lat, lng })
            }
        ];
    }

    /**
     * Generate app links
     */
    generateLinks(lat, lng) {
        return [
            {
                id: 'waze',
                name: 'Waze',
                logoPath: 'logos/waze.png',
                url: `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`
            },
            {
                id: 'google',
                name: 'Google Maps',
                logoPath: 'logos/google-maps.png',
                url: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
            },
            {
                id: 'apple',
                name: 'Apple Plans',
                logoPath: 'logos/apple-maps.png',
                url: `https://maps.apple.com/?ll=${lat},${lng}&q=Location`
            }
        ];
    }

    // ========================================
    // FORMAT CONVERTERS
    // ========================================

    toDMS(lat, lng) {
        const latDMS = this.decimalToDMS(Math.abs(lat));
        const lngDMS = this.decimalToDMS(Math.abs(lng));
        const latDir = lat >= 0 ? 'N' : 'S';
        const lngDir = lng >= 0 ? 'E' : 'W';
        return `${latDMS.deg}°${latDMS.min}'${latDMS.sec}"${latDir} ${lngDMS.deg}°${lngDMS.min}'${lngDMS.sec}"${lngDir}`;
    }

    toDMSCompact(lat, lng) {
        const latDMS = this.decimalToDMS(Math.abs(lat));
        const lngDMS = this.decimalToDMS(Math.abs(lng));
        const latDir = lat >= 0 ? 'N' : 'S';
        const lngDir = lng >= 0 ? 'E' : 'W';
        return `${latDir}${latDMS.deg}°${latDMS.min}'${latDMS.sec}" ${lngDir}${lngDMS.deg}°${lngDMS.min}'${lngDMS.sec}"`;
    }

    toDDM(lat, lng) {
        const latDDM = this.decimalToDDM(Math.abs(lat));
        const lngDDM = this.decimalToDDM(Math.abs(lng));
        const latDir = lat >= 0 ? 'N' : 'S';
        const lngDir = lng >= 0 ? 'E' : 'W';
        return `${latDDM.deg}°${latDDM.min.toFixed(4)}'${latDir} ${lngDDM.deg}°${lngDDM.min.toFixed(4)}'${lngDir}`;
    }

    /**
     * Convert lat/lng to UTM coordinates (WGS84, zones spéciales Norvège et Svalbard incluses)
     */
    toUTM(lat, lng) {
        return GeoCodecs.formatUtm(lat, lng);
    }

    /**
     * Get UTM latitude band letter
     */
    getUTMBand(lat) {
        return GeoCodecs.utmBand(lat);
    }

    /**
     * Encode lat/lng to Open Location Code (Plus Code), 10 chiffres, spécification officielle
     * (voir geo-codecs.js pour la licence Apache 2.0 de l'algorithme de référence).
     */
    generatePlusCode(lat, lng) {
        return GeoCodecs.encodePlusCode(lat, lng, 10);
    }

    decimalToDMS(decimal) {
        const deg = Math.floor(decimal);
        const minFloat = (decimal - deg) * 60;
        const min = Math.floor(minFloat);
        const sec = ((minFloat - min) * 60).toFixed(2);
        return { deg, min, sec };
    }

    decimalToDDM(decimal) {
        const deg = Math.floor(decimal);
        const min = (decimal - deg) * 60;
        return { deg, min };
    }

    isValidCoordinate(lat, lng) {
        return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = GPSConverter;
} else {
    window.GPSConverter = GPSConverter;
}
