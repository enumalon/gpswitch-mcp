/**
 * GPSwitch Input Detector - Advanced Pattern Recognition
 * Détecte TOUS les formats GPS possibles avec système de scoring
 * @version 4.1.0
 */
// simplicity-justified: analyseur à table de détecteurs ; la classe regroupe une quarantaine de méthodes courtes, une par format reconnu.

class InputDetector {
    constructor() {
        // Priorité de détection (du plus spécifique au plus général)
        this.detectors = [
            // URLs d'apps (haute priorité - très spécifiques)
            { name: 'waze_deeplink', handler: this.detectWazeDeeplink, priority: 100 },
            { name: 'waze_url', handler: this.detectWazeURL, priority: 95 },
            { name: 'google_maps', handler: this.detectGoogleMaps, priority: 95 },
            { name: 'apple_maps', handler: this.detectAppleMaps, priority: 95 },
            { name: 'openstreetmap', handler: this.detectOpenStreetMap, priority: 93 },
            { name: 'bing_maps', handler: this.detectBingMaps, priority: 93 },
            { name: 'here_maps', handler: this.detectHEREMaps, priority: 93 },
            { name: 'osmand', handler: this.detectOsmAnd, priority: 92 },
            { name: 'yandex_maps', handler: this.detectYandexMaps, priority: 92 },

            // Short URLs (doivent être avant patterns génériques)
            { name: 'short_url', handler: this.detectShortURL, priority: 90 },

            // Formats structurés
            { name: 'plus_code', handler: this.detectPlusCode, priority: 85 },
            { name: 'geouri', handler: this.detectGeoURI, priority: 85 },
            { name: 'json', handler: this.detectJSON, priority: 80 },

            // Formats avec degrés
            { name: 'dms_full', handler: this.detectDMSFull, priority: 75 },
            { name: 'dms_prefix', handler: this.detectDMSPrefix, priority: 75 },
            { name: 'dms_no_seconds', handler: this.detectDMSNoSeconds, priority: 70 },
            { name: 'ddm', handler: this.detectDDM, priority: 70 },
            { name: 'dms_spaces', handler: this.detectDMSSpaces, priority: 72 },
            { name: 'dms_ddm_separated', handler: this.detectSeparatedDegrees, priority: 71 },
            { name: 'hemisphere_first', handler: this.detectHemisphereFirst, priority: 68 },
            { name: 'hemisphere_words', handler: this.detectHemisphereWords, priority: 60 },
            { name: 'single_axis_guard', handler: this.detectSingleAxis, priority: 71 },
            { name: 'decimal_with_direction', handler: this.detectDecimalWithDirection, priority: 65 },

            // Formats spécialisés
            { name: 'nmea', handler: this.detectNMEA, priority: 60 },
            { name: 'utm', handler: this.detectUTM, priority: 55 },
            { name: 'mgrs', handler: this.detectMGRS, priority: 55 },

            // Formats simples
            { name: 'decimal_explicit', handler: this.detectDecimalExplicit, priority: 50 },
            { name: 'decimal_at_prefix', handler: this.detectDecimalAtPrefix, priority: 45 },
            { name: 'decimal_standard', handler: this.detectDecimalStandard, priority: 40 },
            { name: 'decimal_inverted', handler: this.detectDecimalInverted, priority: 35 },
            { name: 'geohash', handler: this.detectGeohash, priority: 30 },

            // Fallback : adresse texte (priorité la plus basse)
            { name: 'address', handler: this.detectAddress, priority: 1 }
        ];
    }

    /**
     * Point d'entrée principal - détecte le format avec le meilleur score
     */
    detect(input) {
        if (!input || typeof input !== 'string' || !input.trim()) {
            return {
                success: false,
                error: 'INPUT_EMPTY',
                type: null
            };
        }

        // Nettoyage et normalisation
        const normalized = this.normalize(input);

        // Tester tous les détecteurs et garder les résultats avec score
        const results = [];
        let detectorError = null;

        for (const detector of this.detectors) {
            try {
                const result = detector.handler.call(this, normalized, input);
                if (result) {
                    if (result.success) {
                        results.push({
                            ...result,
                            detectorName: detector.name,
                            priority: detector.priority,
                            // Score final = priorité + confiance
                            finalScore: detector.priority + (result.confidence || 0)
                        });
                    } else if (result.error && !detectorError) {
                        detectorError = result; // Garder la première erreur spécifique
                    }
                }
            } catch (error) {
                console.warn(`Detector ${detector.name} failed:`, error);
            }
        }

        // Si aucun détecteur n'a réussi
        if (results.length === 0) {
            if (detectorError) {
                return detectorError; // Retourner l'erreur spécifique plutôt que NO_PATTERN_MATCH
            }
            return {
                success: false,
                error: 'NO_PATTERN_MATCH',
                type: null,
                input: input
            };
        }

        // Une entrée à moitié lue (un seul axe) ne doit jamais partir au géocodeur ni donner un faux point
        if (detectorError && detectorError.blocking) {
            return detectorError;
        }

        // Trier par score décroissant et retourner le meilleur
        results.sort((a, b) => b.finalScore - a.finalScore);

        // Si une short URL a été détectée, prioriser l'erreur sur les fallbacks address
        if (detectorError && detectorError.error === 'SHORT_URL_DETECTED') {
            return detectorError;
        }

        return results[0];
    }

    /**
     * Normalisation de l'input
     */
    normalize(input) {
        let result = input;
        // Décoder URL encoding complet
        try { result = decodeURIComponent(result); } catch(e) { /* input wasn't URL-encoded */ }
        return result
            // Décoder les entités HTML
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
            .replace(/&#x2F;/g, '/')
            // Normaliser les caractères Unicode de coordonnées
            .replace(/[\u2032\u2019\u0060\u00B4]/g, "'")  // prime, right single quote, grave, acute → apostrophe
            .replace(/[\u2033\u201D]/g, '"')                // double prime, right double quote → guillemet
            .replace(/[\u2018]/g, "'")                      // left single quote → apostrophe
            .replace(/[\u201C]/g, '"')                      // left double quote → guillemet
            .replace(/(\d)\s*''/g, '$1"')                    // deux apostrophes après un nombre (30.2'') → secondes
            .replace(/\u00B0/g, '°')                        // degree sign normalization
            // Normaliser les espaces
            .replace(/\s+/g, ' ')
            .trim();
    }

    // ========================================
    // DÉTECTEURS - URLs d'applications
    // ========================================

    /**
     * Waze deeplink (waze://)
     */
    detectWazeDeeplink(normalized, original) {
        if (!original.startsWith('waze://')) return null;

        const patterns = [
            /ll=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i,
            /lat=(-?\d+(?:\.\d*)?)(?!\d).*lon=(-?\d+(?:\.\d*)?)/i,
            /q=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i
        ];

        for (const pattern of patterns) {
            const match = original.match(pattern);
            if (match) {
                const lat = parseFloat(match[1]);
                const lng = parseFloat(match[2]);

                if (this.isValidCoordinate(lat, lng)) {
                    return {
                        success: true,
                        lat,
                        lng,
                        type: 'waze_deeplink',
                        confidence: 10,
                        source: 'Waze App',
                        original
                    };
                }
            }
        }
        return null;
    }

    /**
     * Waze web URLs
     */
    detectWazeURL(normalized, original) {
        if (!normalized.includes('waze.com')) return null;

        // Pattern spécial pour livemap et editor (lat/lon séparés)
        if (normalized.includes('livemap') || normalized.includes('editor')) {
            const latMatch = normalized.match(/lat=(-?\d+(?:\.\d*)?)/i);
            const lonMatch = normalized.match(/lon=(-?\d+(?:\.\d*)?)/i);

            if (latMatch && lonMatch) {
                const lat = parseFloat(latMatch[1]);
                const lng = parseFloat(lonMatch[1]);

                if (this.isValidCoordinate(lat, lng)) {
                    return {
                        success: true,
                        lat,
                        lng,
                        type: 'waze_livemap',
                        confidence: 10,
                        source: 'Waze Web',
                        original
                    };
                }
            }
        }

        // Patterns standards
        const patterns = [
            { regex: /ll=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i, name: 'waze_ll' },
            { regex: /q=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i, name: 'waze_q' },
            { regex: /navigate(?:.*?\D)??(-?\d+(?:\.\d*)?)[,+](-?\d+(?:\.\d*)?)/i, name: 'waze_navigate' },
            { regex: /lat=(-?\d+(?:\.\d*)?)(?!\d).*lon=(-?\d+(?:\.\d*)?)/i, name: 'waze_lat_lon' }
        ];

        for (const {regex, name} of patterns) {
            const match = normalized.match(regex);
            if (match) {
                const lat = parseFloat(match[1]);
                const lng = parseFloat(match[2]);

                if (this.isValidCoordinate(lat, lng)) {
                    return {
                        success: true,
                        lat,
                        lng,
                        type: name,
                        confidence: 10,
                        source: 'Waze',
                        original
                    };
                }
            }
        }

        return null;
    }

    /**
     * Itinéraire Google Maps (/dir/A/B/...) : l'arrivée est la dernière étape.
     * Étape écrite en coordonnées : on la lit. Étape nommée : dernière paire !1d<lng>!2d<lat> de data=.
     * Sinon null (les motifs suivants lisent destination=, puis le centre de vue @).
     */
    googleDirDestination(normalized) {
        const m = normalized.match(/\/dir\/([^?#]*)/i);
        if (!m) return null;
        const etapes = m[1].split('/').filter(e => e && !e.startsWith('@') && !e.startsWith('data='));
        const derniere = etapes[etapes.length - 1] || '';
        const c = derniere.match(/^(-?\d+(?:\.\d*)?),\s*(-?\d+(?:\.\d*)?)$/);
        if (c && this.isValidCoordinate(+c[1], +c[2])) return { lat: +c[1], lng: +c[2], type: 'google_dir' };
        if (!derniere) return null;
        const paires = [...normalized.matchAll(/!1d(-?\d+(?:\.\d*)?)!2d(-?\d+(?:\.\d*)?)/gi)];
        const p = paires[paires.length - 1];
        if (p && this.isValidCoordinate(+p[2], +p[1])) return { lat: +p[2], lng: +p[1], type: 'google_dir_data' };
        return null;
    }

    /**
     * Google Maps URLs
     */
    detectGoogleMaps(normalized, original) {
        // Exclure les URLs d'autres services de cartes
        if (normalized.includes('apple') || normalized.includes('openstreetmap') ||
            normalized.includes('here.com') || normalized.includes('bing.com') ||
            normalized.includes('yandex') || normalized.includes('osmand')) return null;
        if (!normalized.includes('google.') && !normalized.includes('goo.gl')) return null;

        const arrivee = this.googleDirDestination(normalized);
        if (arrivee) return { success: true, ...arrivee, confidence: 10, source: 'Google Maps', original };

        const patterns = [
            // Ordre (05/12/2026) : l'épingle (!3d!4d) avant le centre de la vue (@), l'arrivée avant le départ
            { regex: /!3d(-?\d+(?:\.\d*)?)!4d(-?\d+(?:\.\d*)?)/i, name: 'google_3d4d' },
            { regex: /destination=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i, name: 'google_destination' },
            { regex: /daddr=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i, name: 'google_daddr' },
            { regex: /@(-?\d+(?:\.\d*)?),(-?\d+(?:\.\d*)?),/i, name: 'google_at_with_zoom' },
            { regex: /@(-?\d+(?:\.\d*)?),(-?\d+(?:\.\d*)?)/i, name: 'google_at' },
            { regex: /[?&]q=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i, name: 'google_q' },
            { regex: /[?&]query=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i, name: 'google_query' },
            { regex: /center=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i, name: 'google_center' },
            { regex: /ll=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i, name: 'google_ll' },
            { regex: /cbll=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i, name: 'google_cbll' },
            { regex: /saddr=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i, name: 'google_saddr' },
            { regex: /origin=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i, name: 'google_origin' }
        ];

        for (const {regex, name} of patterns) {
            const match = normalized.match(regex);
            if (match) {
                const lat = parseFloat(match[1]);
                const lng = parseFloat(match[2]);

                if (this.isValidCoordinate(lat, lng)) {
                    return {
                        success: true,
                        lat,
                        lng,
                        type: name,
                        confidence: 10,
                        source: 'Google Maps',
                        original
                    };
                }
            }
        }

        return null;
    }

    /**
     * Apple Maps URLs
     */
    detectAppleMaps(normalized, original) {
        if (!normalized.includes('apple') && !normalized.includes('maps.apple')) return null;

        const patterns = [
            { regex: /ll=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i, name: 'apple_ll' },
            { regex: /[?&]q=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i, name: 'apple_q' },
            { regex: /address=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i, name: 'apple_address' },
            { regex: /daddr=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i, name: 'apple_daddr' },
            { regex: /saddr=(-?\d+(?:\.\d*)?)[,+%2C](-?\d+(?:\.\d*)?)/i, name: 'apple_saddr' }
        ];

        for (const {regex, name} of patterns) {
            const match = normalized.match(regex);
            if (match) {
                const lat = parseFloat(match[1]);
                const lng = parseFloat(match[2]);

                if (this.isValidCoordinate(lat, lng)) {
                    return {
                        success: true,
                        lat,
                        lng,
                        type: name,
                        confidence: 10,
                        source: 'Apple Maps',
                        original
                    };
                }
            }
        }

        return null;
    }

    /**
     * OpenStreetMap URLs
     */
    detectOpenStreetMap(normalized, original) {
        if (!normalized.includes('openstreetmap') && !normalized.includes('osm.org')) return null;

        const patterns = [
            { regex: /#map=\d+\/([-\d.]+)\/([-\d.]+)/, name: 'osm_hash' },
            { regex: /[?&]mlat=([-\d.]+).*[?&]mlon=([-\d.]+)/, name: 'osm_params' },
            { regex: /\/([-\d.]+)\/([-\d.]+)(?:\?|$)/, name: 'osm_path' }
        ];

        for (const {regex, name} of patterns) {
            const match = normalized.match(regex);
            if (match) {
                const lat = parseFloat(match[1]);
                const lng = parseFloat(match[2]);
                if (this.isValidCoordinate(lat, lng)) {
                    return { success: true, lat, lng, type: name, confidence: 10, source: 'OpenStreetMap', original };
                }
            }
        }
        return null;
    }

    /**
     * Bing Maps URLs
     */
    detectBingMaps(normalized, original) {
        if (!normalized.includes('bing.com')) return null;

        const patterns = [
            { regex: /cp=([-\d.]+)~([-\d.]+)/, name: 'bing_cp' },
            { regex: /pos\.([-\d.]+)_([-\d.]+)/, name: 'bing_pos' },
            { regex: /point\.([-\d.]+)_([-\d.]+)/, name: 'bing_point' }
        ];

        for (const {regex, name} of patterns) {
            const match = normalized.match(regex);
            if (match) {
                const lat = parseFloat(match[1]);
                const lng = parseFloat(match[2]);
                if (this.isValidCoordinate(lat, lng)) {
                    return { success: true, lat, lng, type: name, confidence: 10, source: 'Bing Maps', original };
                }
            }
        }
        return null;
    }

    /**
     * HERE WeGo / HERE Maps URLs
     */
    detectHEREMaps(normalized, original) {
        if (!normalized.includes('here.com') && !normalized.includes('wego.here')) return null;

        const patterns = [
            { regex: /map=([-\d.]+),([-\d.]+)/, name: 'here_map' },
            { regex: /\/l\/([-\d.]+),([-\d.]+)/, name: 'here_share' },
            { regex: /lat=([-\d.]+).*lon=([-\d.]+)/i, name: 'here_params' }
        ];

        for (const {regex, name} of patterns) {
            const match = normalized.match(regex);
            if (match) {
                const lat = parseFloat(match[1]);
                const lng = parseFloat(match[2]);
                if (this.isValidCoordinate(lat, lng)) {
                    return { success: true, lat, lng, type: name, confidence: 10, source: 'HERE Maps', original };
                }
            }
        }
        return null;
    }

    /**
     * OsmAnd URLs
     */
    detectOsmAnd(normalized, original) {
        if (!normalized.includes('osmand.net')) return null;

        const latMatch = normalized.match(/lat=([-\d.]+)/i);
        const lonMatch = normalized.match(/lon=([-\d.]+)/i);

        if (latMatch && lonMatch) {
            const lat = parseFloat(latMatch[1]);
            const lng = parseFloat(lonMatch[1]);
            if (this.isValidCoordinate(lat, lng)) {
                return { success: true, lat, lng, type: 'osmand', confidence: 10, source: 'OsmAnd', original };
            }
        }
        return null;
    }

    /**
     * Yandex Maps URLs (attention: ll=lng,lat - ordre inversé)
     */
    detectYandexMaps(normalized, original) {
        if (!normalized.includes('yandex.')) return null;

        const patterns = [
            { regex: /ll=([-\d.]+),([-\d.]+)/, name: 'yandex_ll', inverted: true },
            { regex: /pt=([-\d.]+),([-\d.]+)/, name: 'yandex_pt', inverted: true }
        ];

        for (const {regex, name, inverted} of patterns) {
            const match = normalized.match(regex);
            if (match) {
                // Yandex uses lng,lat order
                const lat = parseFloat(inverted ? match[2] : match[1]);
                const lng = parseFloat(inverted ? match[1] : match[2]);
                if (this.isValidCoordinate(lat, lng)) {
                    return { success: true, lat, lng, type: name, confidence: 10, source: 'Yandex Maps', original };
                }
            }
        }
        return null;
    }

    /**
     * Short URLs (Google Maps raccourcis)
     */
    detectShortURL(normalized, original) {
        const shortUrlPatterns = [
            'maps.app.goo.gl',
            'goo.gl/maps',
            'g.page',
            'maps.google.com/?cid='
        ];

        for (const pattern of shortUrlPatterns) {
            if (normalized.includes(pattern)) {
                return {
                    success: false,
                    error: 'SHORT_URL_DETECTED',
                    type: 'short_url',
                    message: 'Les URLs raccourcies doivent être ouvertes dans un navigateur pour obtenir l\'URL complète',
                    original
                };
            }
        }

        return null;
    }

    // ========================================
    // DÉTECTEURS - Formats de coordonnées
    // ========================================

    /**
     * Plus Code (Open Location Code)
     */
    detectPlusCode(normalized, original) {
        const pattern = /\b([23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,})\b/i;
        const match = normalized.match(pattern);

        if (match) {
            return {
                success: true,
                type: 'plus_code',
                plusCode: match[1].toUpperCase(),
                needsDecoding: true,
                confidence: 8,
                original
            };
        }

        return null;
    }

    /**
     * GeoURI (RFC 5870)
     */
    detectGeoURI(normalized, original) {
        const pattern = /geo:(-?\d+(?:\.\d*)?),(-?\d+(?:\.\d*)?)(?:,(-?\d+(?:\.\d*)?))?(?:\?.*)?/i;
        const match = normalized.match(pattern);

        if (match) {
            const lat = parseFloat(match[1]);
            const lng = parseFloat(match[2]);
            const alt = match[3] ? parseFloat(match[3]) : undefined;

            if (this.isValidCoordinate(lat, lng)) {
                return {
                    success: true,
                    lat,
                    lng,
                    altitude: alt,
                    type: 'geouri',
                    confidence: 9,
                    original
                };
            }
        }

        return null;
    }

    /**
     * Format JSON
     */
    detectJSON(normalized, original) {
        if (!normalized.includes('{') || !normalized.includes('}')) return null;

        try {
            const json = JSON.parse(normalized);

            // Supporter différentes variantes - vérification de nullité explicite pour lat=0
            const lat = json.lat !== undefined ? json.lat : (json.latitude !== undefined ? json.latitude : json.LAT);
            const lng = json.lng !== undefined ? json.lng : (json.lon !== undefined ? json.lon : (json.longitude !== undefined ? json.longitude : (json.LNG !== undefined ? json.LNG : json.LON)));

            if (lat !== undefined && lng !== undefined) {
                const latNum = parseFloat(lat);
                const lngNum = parseFloat(lng);

                if (this.isValidCoordinate(latNum, lngNum)) {
                    return {
                        success: true,
                        lat: latNum,
                        lng: lngNum,
                        type: 'json',
                        confidence: 8,
                        original
                    };
                }
            }
        } catch (e) {
            // Pas du JSON valide
        }

        return null;
    }

    /**
     * DMS complet (48°51'30.24"N 2°17'40.20"E)
     */
    detectDMSFull(normalized, original) {
        const pattern = /(?:^|\D)(\d+)°\s*(\d+)'\s*([\d.]+)"?\s*([NS])[,\s]+(\d+)°\s*(\d+)'\s*([\d.]+)"?\s*([EOW])/i;
        const match = normalized.match(pattern);

        if (match) {
            const lat = this.dmsToDecimal(
                parseInt(match[1]),
                parseInt(match[2]),
                parseFloat(match[3]),
                match[4]
            );
            const lng = this.dmsToDecimal(
                parseInt(match[5]),
                parseInt(match[6]),
                parseFloat(match[7]),
                match[8]
            );

            if (this.isValidCoordinate(lat, lng)) {
                return {
                    success: true,
                    lat,
                    lng,
                    type: 'dms_full',
                    confidence: 9,
                    original
                };
            }
        }

        return null;
    }

    /**
     * DMS avec préfixe (N48°51'30.24" E2°17'40.20")
     */
    detectDMSPrefix(normalized, original) {
        const pattern = /([NS])\s*(\d+)°\s*(\d+)'\s*([\d.]+)"?[,\s]*([EOW])\s*(\d+)°\s*(\d+)'\s*([\d.]+)"?/i;
        const match = normalized.match(pattern);

        if (match) {
            const lat = this.dmsToDecimal(
                parseInt(match[2]),
                parseInt(match[3]),
                parseFloat(match[4]),
                match[1]
            );
            const lng = this.dmsToDecimal(
                parseInt(match[6]),
                parseInt(match[7]),
                parseFloat(match[8]),
                match[5]
            );

            if (this.isValidCoordinate(lat, lng)) {
                return {
                    success: true,
                    lat,
                    lng,
                    type: 'dms_prefix',
                    confidence: 9,
                    original
                };
            }
        }

        return null;
    }

    /**
     * DMS sans secondes (51°30'N 0°7'W)
     */
    detectDMSNoSeconds(normalized, original) {
        const pattern = /(?:^|\D)(\d+)°\s*(\d+)'\s*([NS])[,\s]+(\d+)°\s*(\d+)'\s*([EOW])/i;
        const match = normalized.match(pattern);

        if (match) {
            const lat = this.dmsToDecimal(
                parseInt(match[1]),
                parseInt(match[2]),
                0,
                match[3]
            );
            const lng = this.dmsToDecimal(
                parseInt(match[4]),
                parseInt(match[5]),
                0,
                match[6]
            );

            if (this.isValidCoordinate(lat, lng)) {
                return {
                    success: true,
                    lat,
                    lng,
                    type: 'dms_no_seconds',
                    confidence: 8,
                    original
                };
            }
        }

        return null;
    }

    /**
     * Degrés décimaux minutes (48°51.5024'N 2°17.6700'E)
     */
    detectDDM(normalized, original) {
        const pattern = /(?:^|\D)(\d+)°\s*([\d.]+)'\s*([NS])[,\s]+(\d+)°\s*([\d.]+)'\s*([EOW])/i;
        const match = normalized.match(pattern);

        if (match) {
            const lat = this.dmsToDecimal(
                parseInt(match[1]),
                parseFloat(match[2]),
                0,
                match[3]
            );
            const lng = this.dmsToDecimal(
                parseInt(match[4]),
                parseFloat(match[5]),
                0,
                match[6]
            );

            if (this.isValidCoordinate(lat, lng)) {
                return {
                    success: true,
                    lat,
                    lng,
                    type: 'ddm',
                    confidence: 8,
                    original
                };
            }
        }

        return null;
    }

    /**
     * DMS with spaces instead of symbols (48 51 30.24 N 2 17 40.20 E)
     */
    detectDMSSpaces(normalized, original) {
        const pattern = /(?:^|\D)(\d+)\s+(\d+)\s+([\d.]+)\s*([NS])\s*,?\s*(\d+)\s+(\d+)\s+([\d.]+)\s*([EOW])/i;
        const match = normalized.match(pattern);

        if (match) {
            const lat = this.dmsToDecimal(parseInt(match[1]), parseInt(match[2]), parseFloat(match[3]), match[4]);
            const lng = this.dmsToDecimal(parseInt(match[5]), parseInt(match[6]), parseFloat(match[7]), match[8]);

            if (this.isValidCoordinate(lat, lng)) {
                return { success: true, lat, lng, type: 'dms_spaces', confidence: 8, original };
            }
        }
        return null;
    }

    /**
     * Décimal avec direction (33.89747°N 6.99057°W)
     */
    detectDecimalWithDirection(normalized, original) {
        const pattern = /(?:^|[^\d.])([\d.]+)°?\s*([NS])[,\s]+([\d.]+)°?\s*([EOW])/i;
        const match = normalized.match(pattern);

        if (match) {
            let lat = parseFloat(match[1]);
            let lng = parseFloat(match[3]);

            if (match[2].toUpperCase() === 'S') lat = -lat;
            if (match[4].toUpperCase() === 'W' || match[4].toUpperCase() === 'O') lng = -lng;

            if (this.isValidCoordinate(lat, lng)) {
                return {
                    success: true,
                    lat,
                    lng,
                    type: 'decimal_with_direction',
                    confidence: 7,
                    original
                };
            }
        }

        return null;
    }

    /**
     * Format NMEA (4807.038,N,01131.000,E)
     */
    detectNMEA(normalized, original) {
        const pattern = /(\d{2})(\d{2}\.\d+),([NS]),(\d{3})(\d{2}\.\d+),([EOW])/i;
        const match = normalized.match(pattern);

        if (match) {
            const lat = this.dmsToDecimal(
                parseInt(match[1]),
                parseFloat(match[2]),
                0,
                match[3]
            );
            const lng = this.dmsToDecimal(
                parseInt(match[4]),
                parseFloat(match[5]),
                0,
                match[6]
            );

            if (this.isValidCoordinate(lat, lng)) {
                return {
                    success: true,
                    lat,
                    lng,
                    type: 'nmea',
                    confidence: 8,
                    original
                };
            }
        }

        return null;
    }

    /**
     * UTM (Universal Transverse Mercator) : "31U 448251 5412678", "UTM 31U 448251E 5412678N".
     * La lettre est la bande de latitude (C-X sans I ni O), comme dans la sortie GPSwitch.
     */
    detectUTM(normalized, original) {
        const pattern = /^(?:utm\s*(?:zone)?\s*:?\s*)?(\d{1,2})\s*([C-HJ-NP-X])\s+(\d{5,7}(?:\.\d+)?)\s*(?:mE|m|E)?[,\s]+(\d{1,8}(?:\.\d+)?)\s*(?:mN|m|N)?$/i;
        const match = normalized.match(pattern);

        if (match) {
            return {
                success: true,
                type: 'utm',
                zone: parseInt(match[1]),
                band: match[2].toUpperCase(),
                easting: parseFloat(match[3]),
                northing: parseFloat(match[4]),
                needsConversion: true,
                confidence: 7,
                original
            };
        }

        return null;
    }

    /**
     * MGRS (Military Grid Reference System) : "31UDQ4825112678", "31U DQ 48251 12678", "31U DQ 4825 1267".
     * Chiffres : un bloc de longueur paire (2 à 10) ou deux blocs de même longueur (1 à 5).
     */
    detectMGRS(normalized, original) {
        const pattern = /^(?:mgrs\s*:?\s*)?(\d{1,2})\s*([C-HJ-NP-X])\s*([A-HJ-NP-Z][A-HJ-NP-V])\s*(\d[\d\s]*)$/i;
        const match = normalized.match(pattern);
        const digits = match ? this.mgrsDigits(match[4]) : null;

        if (digits) {
            return {
                success: true,
                type: 'mgrs',
                zone: parseInt(match[1]),
                band: match[2].toUpperCase(),
                square: match[3].toUpperCase(),
                coordinates: digits,
                needsConversion: true,
                confidence: 7,
                original
            };
        }

        return null;
    }

    /**
     * Normalise le bloc numérique MGRS : retourne la chaîne de chiffres (E puis N) ou null.
     */
    mgrsDigits(raw) {
        const blocks = raw.trim().split(/\s+/);
        if (blocks.length === 1 && blocks[0].length % 2 === 0 && blocks[0].length <= 10) return blocks[0];
        if (blocks.length === 2 && blocks[0].length === blocks[1].length && blocks[0].length <= 5) return blocks[0] + blocks[1];
        return null;
    }

    /**
     * Geohash : "u09tunqu", "geohash: u09tunqu".
     * Sans préfixe, il faut 6 à 12 caractères dont au moins un chiffre et une lettre, pour ne pas
     * prendre un mot ou un code postal pour un geohash.
     */
    detectGeohash(normalized, original) {
        const match = normalized.match(/^(geohash\s*:?\s*)?([0-9b-hjkmnp-z]{1,12})$/i);
        if (!match) return null;
        const hash = match[2];
        const plausible = match[1] || (hash.length >= 6 && /\d/.test(hash) && /[a-z]/i.test(hash));
        if (!plausible) return null;
        const point = GeoCodecs.decodeGeohash(hash);

        return {
            success: true,
            lat: point.lat,
            lng: point.lng,
            type: 'geohash',
            geohash: hash.toLowerCase(),
            precisionDegrees: Math.max(point.latErr, point.lngErr),
            confidence: 6,
            original
        };
    }

    /**
     * Degrés séparés par des espaces ou des deux-points, une direction par axe :
     * "N48 51.5 E2 17.67", "48 51.5 N 2 17.67 E", "48:51:30N 2:17:40E", "N48:51:30 E2:17:40".
     * Les formes avec °, ' et " restent lues par les détecteurs DMS/DDM existants.
     */
    detectSeparatedDegrees(normalized, original) {
        const axis = (deg, dirs) => `(?:([${dirs}])\\s*)?(\\d{1,${deg}})[:\\s]\\s*(\\d{1,2}(?:\\.\\d+)?)(?:[:\\s]\\s*(\\d{1,2}(?:\\.\\d+)?))?\\s*([${dirs}])?`;
        const pattern = new RegExp(`^${axis(2, 'NS')}[,;\\s]+${axis(3, 'EWO')}$`, 'i');
        const m = normalized.match(pattern);
        if (!m) return null;

        const lat = this.axisToDecimal(m[1], m[2], m[3], m[4], m[5], 90);
        const lng = this.axisToDecimal(m[6], m[7], m[8], m[9], m[10], 180);
        if (lat === null || lng === null || !this.isValidCoordinate(lat, lng)) return null;

        return { success: true, lat, lng, type: 'dms_ddm_separated', confidence: 8, original };
    }

    /**
     * Un axe lu en degrés + minutes (décimales) ou degrés + minutes + secondes.
     * Exactement une direction (préfixe ou suffixe), minutes et secondes < 60.
     */
    axisToDecimal(dirBefore, deg, min, sec, dirAfter, maxDeg) {
        if (!dirBefore === !dirAfter) return null;
        const hasSec = sec !== undefined;
        if (hasSec && min.includes('.')) return null;
        const minutes = parseFloat(min);
        const seconds = hasSec ? parseFloat(sec) : 0;
        if (parseInt(deg) > maxDeg || minutes >= 60 || seconds >= 60) return null;
        return this.dmsToDecimal(parseInt(deg), minutes, seconds, dirBefore || dirAfter);
    }

    /**
     * Lettre d'hémisphère AVANT le nombre, en décimal, DDM ou DMS, avec ou sans espaces et symboles :
     * "S33.5 W70.5", "S 33.5, W 70.5", "S33 W70", "N 48°51.5' E 2°17.7'", "S 33° 52.1' W 70° 30.5'".
     * Entrée entière, une lettre N/S pour la latitude et une lettre E/W/O pour la longitude (dans un ordre ou l'autre).
     */
    detectHemisphereFirst(normalized, original) {
        const axis = `([NSEWO])\\s*(\\d{1,3}(?:\\.\\d+)?)(?!\\d)\\s*°?(?:\\s*(\\d{1,2}(?:\\.\\d+)?)(?!\\d)\\s*['′]?(?:\\s*(\\d{1,2}(?:\\.\\d+)?)(?!\\d)\\s*["″]?)?)?`;
        const m = normalized.trim().match(new RegExp(`^${axis}[\\s,;]*${axis}$`, 'i'));
        if (!m) return null;

        const a = this.axisLetterFirst(m[1], m[2], m[3], m[4]);
        const b = this.axisLetterFirst(m[5], m[6], m[7], m[8]);
        if (!a || !b || a.isLat === b.isLat) return null;
        const lat = a.isLat ? a.value : b.value;
        const lng = a.isLat ? b.value : a.value;
        if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || !this.isValidCoordinate(lat, lng)) return null;

        return { success: true, lat, lng, type: 'hemisphere_first', confidence: 8, original };
    }

    /** Un axe lettre en tête : degrés décimaux, ou degrés entiers + minutes (décimales), ou + secondes. */
    axisLetterFirst(letter, deg, min, sec) {
        if (min !== undefined && deg.includes('.')) return null;
        if (sec !== undefined && min.includes('.')) return null;
        const minutes = min === undefined ? 0 : parseFloat(min);
        const seconds = sec === undefined ? 0 : parseFloat(sec);
        if (minutes >= 60 || seconds >= 60) return null;
        const dir = letter.toUpperCase();
        return { isLat: dir === 'N' || dir === 'S', value: this.dmsToDecimal(parseFloat(deg), minutes, seconds, dir) };
    }

    /**
     * Deux blocs « hémisphère + nombres », la lettre ou le mot avant ou après les nombres, dans l'ordre qu'on veut :
     * "Sud 33.5, Ouest 70.5", "South 33.5, West 70.5", "Lat 33.5S Lon 70.5W", "70.5W 33.5S", "Nord 48.8584 Est 2.2945".
     * Les étiquettes lat/lng/lon/long/latitude/longitude sont ignorées ; tout autre mot refuse l'entrée.
     * Exactement deux blocs, un pour la latitude (N/S) et un pour la longitude (E/W/O) ; pas de saut de nombre.
     */
    detectHemisphereWords(normalized, original) {
        const text = this.stripAltitude(normalized).trim();
        if (text.length > 200 || !/\d/.test(text)) return null;
        const blocks = this.hemisphereBlocks(text);
        if (!blocks || blocks.length !== 2) return null;

        const axes = blocks.map(b => this.axisLetterFirst(b.hemi, b.nums[0], b.nums[1], b.nums[2]));
        if (axes.some(a => !a) || axes[0].isLat === axes[1].isLat) return null;
        const lat = axes.find(a => a.isLat).value;
        const lng = axes.find(a => !a.isLat).value;
        if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || !this.isValidCoordinate(lat, lng)) return null;

        return { success: true, lat, lng, type: 'hemisphere_words', confidence: 8, original };
    }

    /** Découpe en blocs { hemi, nums } (1 à 3 nombres chacun) ; null si un mot est inconnu ou un bloc incomplet. */
    hemisphereBlocks(text) {
        const WORDS = { n: 'N', nord: 'N', north: 'N', s: 'S', sud: 'S', south: 'S',
            e: 'E', est: 'E', east: 'E', w: 'W', o: 'W', ouest: 'W', west: 'W' };
        const LABELS = ['lat', 'latitude', 'lng', 'lon', 'long', 'longitude'];
        const token = /(\p{L}+)|(\d+(?:\.\d+)?)|[°º'"]|[,;:=\s]+/uy;
        const blocks = [];
        let cur = null;
        for (let pos = 0; pos < text.length;) {
            token.lastIndex = pos;
            const m = token.exec(text);
            if (!m) return null;
            pos = token.lastIndex;
            if (m[1] !== undefined) {
                const word = m[1].toLowerCase();
                if (LABELS.includes(word)) continue;
                const hemi = WORDS[word];
                if (!hemi) return null;
                if (cur && !cur.hemi && cur.nums.length) { cur.hemi = hemi; cur.closed = true; continue; }
                cur = { hemi, nums: [], closed: false };
                blocks.push(cur);
            } else if (m[2] !== undefined) {
                if (!cur || cur.closed) { cur = { hemi: null, nums: [], closed: false }; blocks.push(cur); }
                cur.nums.push(m[2]);
            }
        }
        return blocks.every(b => b.hemi && b.nums.length >= 1 && b.nums.length <= 3) ? blocks : null;
    }

    /**
     * Retire une altitude écrite après la position ("48.8584, 2.2945, alt 35", "..., 35 m") : elle ne fait pas partie
     * du point. Seulement quand deux nombres la précèdent, jamais un nombre de la paire.
     */
    stripAltitude(text) {
        if (text.length > 200) return text; // une position écrite ne fait pas 200 caractères : pas de travail inutile
        const unit = '(?:m|mètres?|metres?|meters?)';
        const patterns = [
            new RegExp(`[,;\\s]+(?:alt(?:itude)?|elev(?:ation)?|[ée]l[ée]vation)\\.?\\s*[:=]?\\s*-?\\d+(?:[.,]\\d+)?\\s*${unit}?(?![\\p{L}\\d])`, 'giu'),
            new RegExp(`[,;\\s]+-?\\d+(?:[.,]\\d+)?\\s*${unit}(?![\\p{L}\\d])`, 'giu')
        ];
        let out = text;
        for (const re of patterns) {
            out = out.replace(re, (m, off, whole) => ((whole.slice(0, off).match(/\d+(?:[.,]\d+)?/g) || []).length >= 2 ? '' : m));
        }
        return out;
    }

    /** Un morceau du décimal standard = exactement un nombre (virgule ou point décimal, ponctuation finale tolérée). */
    isPlainNumberPart(part) {
        return /^\s*-?(?:\d+(?:[.,]\d*)?|[.,]\d+)[.,]?\s*$/.test(part);
    }

    /**
     * Le décimal standard perdrait le signe ou les minutes : lettre d'hémisphère collée ou adjacente à un
     * nombre ("S33.5 W70.5", "48.5 S"), minutes ou secondes (' ou "), ou deux paires de nombres à décimale
     * (deux points dans une même saisie). Ces entrées ne donnent jamais un point décimal brut.
     */
    isNotPlainDecimal(normalized) {
        if (/(?:^|\P{L})[NSEWO]\s*[-+]?\.?\d|\d\s*[NSEWO](?!\p{L})/iu.test(normalized)) return true;
        if (/(?:^|\P{L})(?:nord|north|sud|south|est|east|ouest|west)\s*[-+]?\.?\d|\d\s*(?:nord|north|sud|south|est|east|ouest|west)(?!\p{L})/iu.test(normalized)) return true;
        if (/\d\s*['"]/.test(normalized)) return true;
        return this.hasSeveralPairs(normalized);
    }

    /** Deux paires de nombres à décimale ("48.1234, 2.1234 et 47.1234, 1.1234") : deux points dans une saisie. */
    hasSeveralPairs(normalized) {
        return (normalized.match(/(?:^|\D)-?\d+\.\d+[,;\s]+-?\d+\.\d+/g) || []).length >= 2;
    }

    /**
     * Garde : une entrée qui ne contient qu'UN axe avec une direction ("N48 51.5", "48:51:30N",
     * "48.8584N") est incomplète. Erreur bloquante : ni faux point, ni envoi au géocodeur.
     */
    detectSingleAxis(normalized, original) {
        // Un Plus Code coupé ("8FW4V75V+", "8FW4V75V", "8FW4+") contient des chiffres collés à des
        // lettres : sans cette garde, le décimal standard en extrait deux nombres et donne un faux point.
        const compact = normalized.trim();
        if (/^[23456789CFGHJMPQRVWX]{2,8}\+?[23456789CFGHJMPQRVWX]?$/i.test(compact)
            && /\d/.test(compact) && /[A-Z]/i.test(compact)) {
            return { success: false, error: 'invalidPlusCode', blocking: true, type: 'incomplete', original };
        }
        const pattern = /^([NSEWO])?\s*(\d{1,3}(?:\.\d+)?)((?:[:\s°'"]+\d{1,2}(?:\.\d+)?){0,2})[:\s°'"]*([NSEWO])?$/i;
        // Un nombre décimal seul ("48.8583", "-48.8583") est aussi une moitié de coordonnée.
        if (/^[+-]?\d{1,3}\.\d+$/.test(normalized.trim())) {
            return { success: false, error: 'incompleteCoordinate', blocking: true, type: 'incomplete', original };
        }
        const m = normalized.match(pattern);
        if (!m || !m[1] === !m[4]) return null;
        const groups = 1 + (m[3].match(/\d+(?:\.\d+)?/g) || []).length;
        if (groups < 2 && !m[2].includes('.')) return null;

        return { success: false, error: 'incompleteCoordinate', blocking: true, type: 'incomplete', original };
    }

    /**
     * Décimal explicite (lat: 48.8584, lng: 2.2945)
     */
    detectDecimalExplicit(normalized, original) {
        const patterns = [
            /lat(?:itude)?[:\s=]+(-?\d+(?:\.\d*)?)[,\s]+(?:lng|lon(?:gitude)?)[:\s=]+(-?\d+(?:\.\d*)?)/i,
            /(?:lng|lon(?:gitude)?)[:\s=]+(-?\d+(?:\.\d*)?)[,\s]+lat(?:itude)?[:\s=]+(-?\d+(?:\.\d*)?)/i
        ];

        for (const pattern of patterns) {
            const match = normalized.match(pattern);
            if (match) {
                // Premier pattern: lat, lng ; Second: lng, lat
                const isFirstPattern = pattern === patterns[0];
                const lat = parseFloat(isFirstPattern ? match[1] : match[2]);
                const lng = parseFloat(isFirstPattern ? match[2] : match[1]);

                if (this.isValidCoordinate(lat, lng)) {
                    return {
                        success: true,
                        lat,
                        lng,
                        type: 'decimal_explicit',
                        confidence: 7,
                        original
                    };
                }
            }
        }

        return null;
    }

    /**
     * Décimal avec @ (@48.8584,2.2945)
     */
    detectDecimalAtPrefix(normalized, original) {
        const pattern = /@(-?\d+(?:\.\d*)?)[,\s]+(-?\d+(?:\.\d*)?)/;
        const match = normalized.match(pattern);

        if (match) {
            const lat = parseFloat(match[1]);
            const lng = parseFloat(match[2]);

            if (this.isValidCoordinate(lat, lng)) {
                return {
                    success: true,
                    lat,
                    lng,
                    type: 'decimal_at_prefix',
                    confidence: 6,
                    original
                };
            }
        }

        return null;
    }

    /**
     * Deux entiers sans décimale tirés d'une entrée qui contient encore des lettres ("9q9hvumn",
     * "CC 12 34", "N48 51;;;;x") : ce sont des morceaux d'un code ou d'un texte, pas une coordonnée.
     * Un vrai point écrit en décimal ("Tour Eiffel 48.8584, 2.2945") garde au moins une décimale.
     */
    isHalfReadIntegerPair(parts, normalized) {
        return parts.every(p => /^[\s\d-]+$/.test(p)) && /\p{L}/u.test(normalized);
    }

    /**
     * Décimal standard (48.8584, 2.2945)
     */
    detectDecimalStandard(normalized, original) {
        // Nettoyer pour isoler les nombres
        normalized = this.stripAltitude(normalized);
        if (this.isNotPlainDecimal(normalized)) return null;
        // Un tiret de mot ("Rendez-vous") n'est pas un signe moins : seul un tiret collé à un chiffre reste
        const cleaned = normalized.replace(/[^\d.,\-\s]/g, ' ').replace(/-(?!\d)/g, ' ').trim();

        // Tous les séparateurs possibles
        const separators = [',', ';', '|', '/', '\t', '  ', ' '];

        for (const sep of separators) {
            const parts = cleaned.split(sep).filter(p => p.trim());

            if (parts.length === 2 && parts.every(p => this.isPlainNumberPart(p))) {
                const val1 = parseFloat(parts[0].replace(',', '.'));
                const val2 = parseFloat(parts[1].replace(',', '.'));

                if (!isNaN(val1) && !isNaN(val2)) {
                    if (this.isHalfReadIntegerPair(parts, normalized)) return null;
                    // Essayer dans l'ordre normal
                    if (this.isValidCoordinate(val1, val2)) {
                        return {
                            success: true,
                            lat: val1,
                            lng: val2,
                            type: 'decimal_standard',
                            confidence: 5,
                            original
                        };
                    }
                }
            }
        }

        return null;
    }

    /**
     * Décimal inversé (2.2945, 48.8584) - lng, lat
     */
    detectDecimalInverted(normalized, original) {
        normalized = this.stripAltitude(normalized);
        if (this.isNotPlainDecimal(normalized)) return null;
        const cleaned = normalized.replace(/[^\d.,\-\s]/g, ' ').replace(/-(?!\d)/g, ' ').trim();
        const separators = [',', ';', '|', '/', '\t', '  ', ' '];

        for (const sep of separators) {
            const parts = cleaned.split(sep).filter(p => p.trim());

            if (parts.length === 2 && parts.every(p => this.isPlainNumberPart(p))) {
                const val1 = parseFloat(parts[0].replace(',', '.'));
                const val2 = parseFloat(parts[1].replace(',', '.'));

                if (!isNaN(val1) && !isNaN(val2)) {
                    if (this.isHalfReadIntegerPair(parts, normalized)) return null;
                    // Détecter inversion: si val1 > 90 (donc longitude) et val2 <= 90 (latitude)
                    if (Math.abs(val1) > 90 && Math.abs(val1) <= 180 && Math.abs(val2) <= 90) {
                        return {
                            success: true,
                            lat: val2,
                            lng: val1,
                            type: 'decimal_inverted',
                            confidence: 4,
                            wasInverted: true,
                            original
                        };
                    }
                }
            }
        }

        return null;
    }

    /**
     * Adresse texte (fallback)
     */
    detectAddress(normalized, original) {
        // Des chiffres et des lettres collées, sans aucun mot ("CC 12 34", "N48 51;;;;x", "8FW4V75V+CCCCCCA") :
        // ni coordonnée lisible ni adresse, donc une erreur plutôt qu'un envoi au géocodeur.
        // Un token collé autour d'un « + » n'est pas un mot (Plus Code mal formé).
        const sansCodes = normalized.split(' ').filter(t => !/[\p{L}\d]\+[\p{L}\d]/u.test(t)).join(' ');
        if (/\d\D+\d/.test(normalized) && !/(?:^|[^\p{L}\d])\p{L}{3,}(?![\p{L}\d])/u.test(sansCodes)) {
            return { success: false, error: 'NO_PATTERN_MATCH', type: null, original };
        }
        // Deux paires de nombres à décimale hors lien ("entre 48.1234, 2.1234 et 47.1234, 1.1234") : deux points dans
        // une même saisie, on ne choisit pas à la place de l'utilisateur.
        if (!/:\/\//.test(normalized) && this.hasSeveralPairs(normalized)) {
            return { success: false, error: 'NO_PATTERN_MATCH', type: null, original };
        }
        // Si ça contient des mots et au moins 3 caractères
        if (normalized.length >= 3 && /[\p{L}]/u.test(normalized)) {
            return {
                success: true,
                type: 'address',
                address: original.trim(),
                needsGeocoding: true,
                confidence: 0, // Priorité la plus basse
                original
            };
        }

        return null;
    }

    // ========================================
    // UTILITAIRES
    // ========================================

    /**
     * Convertir DMS en décimal
     */
    dmsToDecimal(degrees, minutes, seconds, direction) {
        let decimal = degrees + minutes / 60 + seconds / 3600;
        decimal = Math.round(decimal * 1000000) / 1000000; // 6 décimales

        const dir = direction.toUpperCase();
        if (dir === 'S' || dir === 'W' || dir === 'O') {
            decimal = -decimal;
        }

        return decimal;
    }

    /**
     * Valider des coordonnées
     */
    isValidCoordinate(lat, lng) {
        return !isNaN(lat) &&
               !isNaN(lng) &&
               lat >= -90 &&
               lat <= 90 &&
               lng >= -180 &&
               lng <= 180 &&
               (lat !== 0 || lng !== 0); // Éviter 0,0 (océan Atlantique)
    }
}

// Export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = InputDetector;
} else {
    window.InputDetector = InputDetector;
}
