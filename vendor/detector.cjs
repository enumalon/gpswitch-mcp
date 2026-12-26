/**
 * GPSwitch Input Detector - Advanced Pattern Recognition
 * Détecte TOUS les formats GPS possibles avec système de scoring
 * @version 4.1.0
 */
// simplicity-justified: analyseur à table de détecteurs ; la classe regroupe une quarantaine de méthodes courtes, une par format reconnu.

class InputDetector {
    constructor(formatsForPoint = () => []) {
        this.formatsForPoint = formatsForPoint;
        // Priorité de détection (du plus spécifique au plus général)
        this.detectors = [
            // URLs d'apps (haute priorité - très spécifiques)
            { name: 'google_maps', handler: this.detectGoogleMaps, priority: 95 },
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
            { name: 'degrees_without_letters', handler: this.detectBareDegrees, priority: 71 },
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

        const link = this.detectLink(input);
        if (link) return link;
        // À proximité d'un axe, le QR peut contenir 1e-7. Aucun autre détecteur
        // ne doit en extraire uniquement le « -7 ».
        if (/\de-\d/i.test(input)) {
            const point = this.pointFromPair(input);
            if (point) return { success: true, ...point, type: 'decimal_standard', original: input };
        }
        const read = this.detectApart(input, this.detectText(input));
        // « 40.7128°nord 74.006°oest », dans une langue non lue : un message plutôt qu'une recherche d'adresse. Un lien a son propre message.
        const isLost = read.needsGeocoding && GeoCodecs.hasTwoNumbers(this.characters(input)) && !this.links(input).length;
        return isLost ? { success: false, error: 'NO_PATTERN_MATCH', type: null, input } : read;
    }

    /** « 48.8584, 2.2945⏎5 avenue Anatole France, 75007 Paris », « Longitude : 2.2945⏎O'Tacos » : une position écrite à part se lit sans l'adresse, la date
     *  ou le nom qui l'entoure. Un mot qui peut être sa direction (« W Barcelona », « Ouest » seul sur sa ligne) laisse un doute : un message. */
    detectApart(input, whole) {
        const part = GeoCodecs.positionPart(this.characters(input), this.lang), isRead = this.isPoint(whole), refused = { success: false, error: 'NO_PATTERN_MATCH', type: null, input };
        if (!part || (!isRead && !whole.needsGeocoding && whole.error !== 'NO_PATTERN_MATCH')) return whole;
        if (part.side === 'alone') return isRead && (part.isLat ? whole.lat : whole.lng) < 0 ? refused : whole;
        if ((isRead ? !part.side || part.isHalf : !part.isSure) || this.hasSeveralPairs(this.normalize(input))) return whole;
        if (!isRead && part.isVague) return refused;
        const point = this.detectText(part.text);
        if (!this.isPoint(point) || (isRead && point.lat === whole.lat && point.lng === whole.lng)) return whole;
        const text = this.normalize(part.text), { numbers } = GeoCodecs.plainWords(text, this.lang), isDoubt = part.side === 'doubt' || part.isHalf || this.isOrderUnsure(point, numbers, text);
        const isSideLost = !isRead && ((part.isSouth && point.lat > 0) || (part.isWest && point.lng > 0)); // « Breite: 33.8688 Süd⏎Länge: 151.2093 »
        return isDoubt || isSideLost || this.isHemisphereLost(input, point, { numbers }) ? refused : { ...point, original: input };
    }

    /** « Longitude et latitude : 2.2945 48.8584⏎5 avenue Anatole France » : on écrit ce titre au-dessus des deux ordres, seule une direction trancherait. */
    isOrderUnsure({ lat, lng }, numbers, text) {
        const isTold = [lat, lng].some(value => numbers.find(n => this.isNear(n.degrees, value))?.seen);
        return Math.abs(lng) <= 90 && !isTold && GeoCodecs.isLngTitled(text, lat, lng);
    }

    /** Un texte sans lien : ses mots, puis ses nombres ; la lecture est ensuite comparée à celle du texte tel qu'il est écrit. */
    detectText(input) {
        const text = this.normalize(input), { pair, words, first, ...marks } = GeoCodecs.plainWords(text, this.lang);
        const result = pair ? this.readText(this.decimalCommas(pair), input) : this.readWhole(this.decimalCommas(words), input);
        if (!this.isPoint(result) && !first) return result;
        const [raw, plain] = this.literalReadings(input, words);
        // Deux positions : la première, lue telle qu'elle est écrite, ou rien.
        if (first && this.isPoint(raw) && [raw.lat, raw.lng].every(value => first.some(other => this.isNear(value, other)))) return raw;
        const isSafe = !this.isPoint(result) || (!first && (this.isPoint(raw) ? this.isExplained(result, raw, marks) : this.isWritten(result, marks))
            && (!this.isPoint(plain) || this.isExplained(result, plain, marks)) && !this.isForeign(result, marks) && !this.isMisnamed(result, marks, text) && !this.isHemisphereLost(input, result, marks) && !this.isCutAngle(result, text));
        return isSafe ? result : { success: false, error: 'NO_PATTERN_MATCH', type: null, input };
    }

    /** « Porte Sud⏎Latitude : 48.8584 » : une ligne qui finit par un lieu se détache de la suivante, « S⏎Latitude : 33.8688 » non. */
    isHemisphereLost(input, result, { numbers }) {
        const lines = input.replace(/(\p{L}[^\S\n]{1,9}[\p{L}-]{1,40})[^\S\n]{0,9}\n/gu, '$1 | ');
        return GeoCodecs.isHemisphereLost(this.normalize(lines), this.lang, result, numbers);
    }

    /** « 40d 14.169 N, 3d 32.233 W », « N 48 51.8584, E 2.2945 », « lat 48.8584, lon 2 17.7 », « 48° 51' 30.2 N, 12.4964 E » : un axe lu n'est qu'une partie
     *  de l'angle écrit. « moins 33.8688, 151.2093 » : son signe est un mot. « 12 48.8584 N 2.2945 E » : un numéro devant le point, pas des degrés. */
    isCutAngle({ lat, lng }, text) {
        const numbers = [...text.matchAll(/\d+(?:[.,]\d+)?/g)].map(({ 0: all, index }) => ({ value: Number(all.replace(',', '.')), isWhole: /^\d{1,3}$/.test(all), start: index, end: index + all.length }));
        const isAxis = (n, axis) => Math.abs(n.value - Math.abs(axis)) < 1e-9, before = n => text.slice(Math.max(0, n.start - 24), n.start);
        // Degrés puis minutes, ou minutes puis secondes : une espace ou leur signe entre les deux
        const mark = (u, v) => (u && v && u.isWhole && v.value < 60 && !/(?:\d[-/:]|!)$/.test(before(u)) && /^(?: |[do°'] ?| [do°'] ?)$/i.exec(text.slice(u.end, v.start))) || [''];
        const isNamed = n => /(?:^|[^\p{L}])(?:[nsewo]|l(?:at|on|ng)\p{L}*)[ .:]{0,2}$/iu.test(before(n));
        const isMinus = n => /(?:^|[^\p{L}])(?:moins|minus|menos|meno) ?$/iu.test(before(n));
        return [[lat, lng], [lng, lat]].some(([axis, other]) => {
            const written = numbers.map((n, i) => [numbers[i - 1], n, numbers[i + 1]]).filter(([, n]) => isAxis(n, axis));
            return written.length > 0 && written.every(([previous, n, next]) => {
                const lead = mark(previous, n)[0];
                const isMinute = /°/.test(lead) && /^ ?'/.test(text.slice(n.end)); // « 2° 17.67', 48° 51.504' » : jamais 17.67, 2
                return isMinute || (axis > 0 && isMinus(n)) || Boolean(mark(n, next)[0] && next.value && !isAxis(next, other)) ||
                    Boolean(lead && !isAxis(previous, other) && text[n.end] !== '°' && (lead !== ' ' || isNamed(previous)));
            });
        });
    }

    /** Les deux nombres du point sont suivis de deux mots inconnus : « 33.8568 déli, 151.2153 keleti ». */
    isForeign({ lat, lng }, { numbers }) {
        const [u, v] = [lat, lng].map(value => numbers.find(n => this.isNear(n.degrees, value)));
        return Boolean(u && v) && GeoCodecs.isStrange(u, v);
    }

    /** « Longitude : 2.2945, 48.8584 » : le premier nombre, lu comme une latitude, suit le nom de l'autre axe. « y/x : 48.8584, 2.2945 », « my_lat, my_lon⏎… » nomment les deux ;
     *  « Ha Long 20.9101, 107.1839 » et « Pont Long 43.35, -0.37 » sont des lieux. « Longitude et latitude : 2.2945 48.8584 » : l'ordre annoncé n'est pas celui du point lu. */
    isMisnamed({ lat, lng }, { numbers }, text) {
        const [u, v] = [lat, lng].map(value => numbers.find(n => this.isNear(n.degrees, value))), names = u ? u.before.filter(({ sign }) => sign.length > 1) : [];
        if (!v || !names.length || u.start > v.start || names.some(({ sign }) => sign !== 'lng')) return false;
        const before = text.slice(0, u.start);
        const isTown = /(?:^|[^\p{L}])(?:H[aạ]|V[iĩ]nh) Long[ :(]*$/iu.test(before) || (/(?:^|[^\p{L}])\p{Lu}\p{L}+ Long \(?$/u.test(before) && !/(?:[ck]oord|posi|gps|point)\p{L}* Long \(?$/iu.test(before));
        const title = text.slice(0, Math.max(u.start, text.search(/\d{1,3}(?:[.,]\d| ?°)/))); // « Breite und Länge: 52.5200, 13.4050 » ; `u.start` compte les mots remplacés
        return !isTown && !/(?:^|[^\p{L}])(?:y(?!\p{L})|lat|breite|breedte|szeroko|enlem|широт|و?(?:ال)?عرض)/iu.test(title);
    }

    /** Le même nombre, au signe et à l'arrondi près. */
    isNear(a, b) {
        return Math.abs(Math.abs(a) - Math.abs(b)) < 0.002;
    }

    isPoint(result) {
        return Boolean(result.success) && typeof result.lat === 'number';
    }

    /** Le texte lu tel qu'il est écrit, sans rien interpréter ni refuser : avant, puis après le remplacement des mots par leurs signes. */
    literalReadings(input, words) {
        this.isLiteral = true;
        try {
            return [this.normalize(input), words].map(text => this.readText(this.decimalCommas(text), input));
        } finally {
            this.isLiteral = false;
        }
    }

    /** Une direction signe ce nombre, ou un tiret que ne contredit pas une direction sûre : « enlem‐48.8584 ° kuzey, boylam : 2.2945 doğu ». */
    isMinus(number, sign) {
        return number.firm.includes(sign) || (number.isDashed && !number.firm.includes(sign === 'S' ? 'N' : 'E'));
    }

    /** Une direction dit que ce nombre n'a pas de signe moins. */
    isPlus(number, sign) {
        return !number.seen.includes(sign) && (number.told.includes(sign === 'S' ? 'lat' : 'lng') || number.firm.includes(sign === 'S' ? 'N' : 'E'));
    }

    /** Pas de lecture littérale : les deux nombres du point sont écrits dans le texte, chaque signe y est prouvé, aucun nom ne dit l'autre axe,
     *  et aucun nombre plus précis n'est laissé de côté (« Lange 12 Breite : 52.52 13.405 »). */
    isWritten({ lat, lng, type }, { numbers }) {
        if (/^(?:utm|mgrs|geohash|nmea|plus|json|geo)/.test(type)) return true;
        const [u, v] = [[lat, 'S'], [lng, 'W']].map(([value, sign]) => numbers.find(n => n.isClean && !n.isRival && this.isNear(n.degrees, value)
            && (value < 0 ? this.isMinus(n, sign) : !value || (!n.told && !n.seen.includes(sign)) || this.isPlus(n, sign))));
        if (!u || !v) return false;
        const isFirst = u.start < v.start, order = isFirst ? GeoCodecs.isLatFirst(u, v) : GeoCodecs.isLatFirst(v, u), least = Math.min(u.digits, v.digits);
        const isLeft = n => n.isWhole && !n.isMeasure && n.digits > least + 1 && [u, v].every(taken => n.start < taken.start || n.start >= taken.end);
        if ((isFirst ? u.lead === 'lng' : v.lead === 'lat')) return false; // les noms du texte disent l'autre ordre
        return (order === null ? isFirst && u.axis !== 'lng' && v.axis !== 'lat' : order === isFirst) && (least > 1 || !numbers.some(isLeft));
    }

    /**
     * La lecture littérale donne un autre point : sans preuve au contact des nombres, un message plutôt qu'un choix au hasard.
     * Un signe moins ajouté : un tiret devant le nombre, ou une direction que rien ne contredit.
     * Un signe moins retiré : ni l'un ni l'autre, et une direction qui dit autre chose (« 13.405 O » est à l'est en allemand, « long 13.405 S-Bahn » n'en a pas).
     * Deux axes échangés, un numéro écarté (« WP1 N 48.8584 E 2.2945 » se lit littéralement 1, 48.8584) : chaque nombre touche son nom ou sa direction.
     */
    isExplained(point, literal, { isOnce, isLone, numbers }) {
        const mine = [point.lat, point.lng], theirs = [literal.lat, literal.lng], find = value => numbers.filter(n => this.isNear(n.degrees, value));
        const isSame = mine.every((value, i) => this.isNear(value, theirs[i]));
        const isSigned = mine.every((value, i) => {
            const other = isSame ? theirs[i] : theirs.find(v => this.isNear(v, value)), sign = i ? 'W' : 'S';
            if (value < 0) return other < 0 || find(value).some(n => this.isMinus(n, sign));
            return !(other < 0) || find(value).some(n => !n.isDashed && this.isPlus(n, sign));
        });
        if (isSame || !isSigned) return isSigned;
        const left = theirs.filter(value => !mine.some(other => this.isNear(value, other))), [lat, lng] = mine.map(value => find(value)[0]);
        const isNumber = left.length === 1 && Number.isInteger(theirs[0]) && left[0] === theirs[0] && find(theirs[0]).every(n => n.isRank) && mine.every(value => (String(value).split('.')[1] || '').length > 2);
        // Les axes ne s'échangent jamais contre les noms écrits : « enlem B 40.7128, boylam G 74.006 ».
        const isProved = Boolean(lat && lng) && !lat.isMeasure && !lng.isMeasure && (lat.start < lng.start ? (lat.lead || lat.name) !== 'lng' && GeoCodecs.isLatFirst(lat, lng) === true
            : (lng.lead || lng.name) !== 'lat' && GeoCodecs.isLatFirst(lng, lat) === false);
        return isOnce && isProved && (left.length ? isNumber : isLone);
    }

    /** « 48.85:84 N, 2.2945 E », « Lat 48.8584 Long 2. 2945 » : un nombre coupé par une faute de frappe donnerait un autre lieu. */
    readWhole(text, input) {
        const result = this.readText(text, input), isPoint = result.success && typeof result.lat === 'number';
        return isPoint && GeoCodecs.isCutPoint(text, result.lat, result.lng) ? { success: false, error: 'NO_PATTERN_MATCH', type: null, input } : result;
    }

    /** Le meilleur résultat des détecteurs sur un texte normalisé. */
    readText(normalized, input) {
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
        const read = this.letterDegrees(this.characters(input));
        return this.isLiteral ? read.replace(/\s+/g, ' ').trim() : this.dashSigns(read);
    }

    /** Les caractères d'un texte, dans leur forme simple ; ses lignes et ses tirets ne changent pas. */
    characters(input) {
        let result = input;
        // Décoder URL encoding complet
        try { result = decodeURIComponent(result); } catch(e) { /* input wasn't URL-encoded */ }
        return this.toolNames(result
            // Décoder les entités HTML
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
            .replace(/&#x2F;/g, '/')
            // Ponctuation et chiffres arabes, persans ou pleine chasse (« ٢٤٫٧١٣٦ », « ３５．６ »)
            .replace(/\u017F/g, 's').replace(/[\u060C\uFF0C\u3001\uFF64]/g, ',').replace(/[\u066B\uFF0E]/g, '.').replace(/\uFF1A/g, ':').replace(/\uFF1B/g, ';')
            .replace(/[\u0660-\u0669\u06F0-\u06F9\uFF10-\uFF19]/g, digit => digit.charCodeAt(0) & 15)
            // Normaliser les caractères Unicode de coordonnées
            .replace(/[\u2032\u2019\u0060\u00B4]/g, "'")  // prime, right single quote, grave, acute → apostrophe
            .replace(/[\u2033\u201D]/g, '"')                // double prime, right double quote → guillemet
            .replace(/[\u2018]/g, "'")                      // left single quote → apostrophe
            .replace(/[\u201C]/g, '"')                      // left double quote → guillemet
            .replace(/(\d)\s*''/g, '$1"')                    // deux apostrophes après un nombre (30.2'') → secondes
            .replace(/[\u00B0\u00BA\u02DA]/g, '°')           // º (indicateur ordinal) et ˚ (rond en chef) tapés pour °
            .replace(/([-\u2212])[\u200B-\u200F\u2060-\u2069\uFEFF]+(?=\d)/g, '$1') // un caractère invisible, venu d'un texte arabe ou hébreu, cacherait le signe
            // « 2.2945 O'Tacos », « 2.2945 O' Resto » : la lettre commence un nom, mais pas « lat='33.8688 S' lon= », dont l'apostrophe ferme un guillemet, ni « 34.6037 S 58.3816 O' centre »
            .replace(/(\d ?°?\s+)[NSEWO]'(?=\p{L}{2})(?!l(?:at|on|ng))/giu, '$1').replace(/^((?![^']*\d ?°? ?[NS](?!\p{L}))[^']*\d ?°?\s+)O'(?=\s\p{L}{2})/iu, '$1'));
    }

    /** Les noms d'axe des outils, dans l'ordre où ils sont écrits : « gps_lon,gps_lat », « POINT_X POINT_Y », « LngLat(2.2945, 48.8584) », « lonlat= », « x_coord ». */
    toolNames(text) {
        const axis = '(lat(?:itude)?|lng|lon(?:g(?:itude)?)?|[xy])', prefix = '(?:gps|geo|coords?|point|pos)_';
        // « LngLat: 13.4050° E - 52.5200° N » : les deux nombres ont leur direction, le nom n'apprend rien
        const number = '\\d{1,3}(?:[.,]\\d{1,20})?(?: ?°(?: ?\\d{1,2}(?:[.,]\\d{1,20})? ?\'(?: ?\\d{1,2}(?:[.,]\\d{1,20})? ?")?)?)?',
            told = `[^\\p{L}\\d]{0,9}${number} ?\\p{L}{1,12}[^\\p{L}\\d]{1,9}${number} ?\\p{L}`;
        return text.replace(new RegExp(`(^|[^\\p{L}])${prefix}${axis}[ \\t,;|/]{1,3}${prefix}${axis}(?![\\p{L}_])`, 'giu'), '$1$2,$3')
            .replace(new RegExp(`(^|[^\\p{L}])(lat(?:itude)?|lng|lon(?:g(?:itude)?)?)[_+]?(?=(?:lat(?:itude)?|lng|lon(?:g(?:itude)?)?)(?!\\p{L}|${told}))`, 'giu'), '$1$2,')
            .replace(/(^|[^\p{L}])([xy])_coord(?!\p{L})/giu, '$1$2');
    }

    /** « 40d 14.169' N, 3d 32.233' W », « 40o 14' N » : un d ou un o tapé pour °, si chaque degré écrit ainsi a ses minutes.
     *  Sinon, un message : « 48d 51' N, 2d 17 E » se lirait 48.85, 17. Un O majuscule peut être l'ouest. */
    letterDegrees(text) {
        const read = text.replace(/(^|[^\d.,!\p{L}])(\d{1,3})(?: ?[dD]|o) ?(?=[0-5]?\d(?:[.,]\d{1,20})? ?')/gu, '$1$2°');
        return read !== text && /(?:^|[^\d.,!\p{L}])\d{1,3}(?: ?d|o) ?\d/iu.test(read) ? '' : read;
    }

    /** Les tirets d'un texte : signe, puce ou séparation. */
    dashSigns(text) {
        return text
            .replace(/[\u2010\u2011\uFE63\uFF0D]/g, '-').replace(/^([^\u2015\d]*)\u2015([^\u2015]*)$/, '$1 $2').replace(/[\u2012\u2015]/g, '\u2013') // traits d'union → tiret ; tiret numérique, barre horizontale → tiret moyen (« Tour Eiffel ―48.8584 » : une barre qui sépare)
            // « Lat -- 48.8584 » : deux tirets puis une espace valent un tiret cadratin.
            .replace(/(^|[\s\p{L}.])--(?=\s)/gu, '$1\u2014')
            // Un numéro de liste devant des coordonnées : « 1. S 33.8568° E 151.2153° », « 2) 48.8584, 2.2945 ».
            .replace(/^\s{0,9}\d{1,2}[.)]\s{1,9}(?=[^\d\u2013\u2014-]{0,60}-?\d{1,3}(?:[.,]\d\d| ?° ?\d))(?![^\n]*\d\. \d)/, '')
            // Le vrai signe moins (Wikipédia, tableurs) signe toujours, même collé à un mot. Détaché entre deux nombres : voir isNotPlainDecimal.
            .replace(/(\p{L})\u2212 ?(?=\d)/gu, '$1 -')
            .replace(/(^|\n|[^\s\d°])([^\S\n]*)\u2212[^\S\n]*(?=\d)/g, '$1$2-')
            .replace(/\u2212(?=\d)/g, '-')
            // Un nombre seul sur sa ligne, puis « - 3.7038 », sous un nom d'axe ou non : un signe, la première ligne n'a pas de puce.
            .replace(/((?:^|\n) {0,3}-?\d{1,3}(?:[.,]\d{1,20})? {0,3}°?[,;]? {0,3}[\t\n](?: {0,3}\p{L}{1,20} {0,3}[.:]? {0,3}\n)? {0,3})[-\u2013\u2014] (?=\d)/gu, '$1-')
            // « Ubicación:\n- 40.4168, - 3.7038 » : puce ou signe, rien ne le dit. Sans « : », isNotPlainDecimal refuse ces deux tirets.
            .replace(/[:=]([^\S\n]*\n[^\S\n]*[-\u2013\u2014] \d)/g, '$1')
            // Une ligne de tirets (« - - - ») sépare deux parties du texte.
            .replace(/(^|\n)[^\S\n]*(?:[-\u2013\u2014][^\S\n]*){3,}(?=\n)/g, '$1')
            // Une puce en début de ligne n'est pas un signe (« Position :\n- 48.8584, 2.2945 »), sauf si le second nombre porte le même tiret.
            .replace(/(\n[^\S\n]*)[-\u2013\u2014]\s+(?=\d)(?!\d+(?:[.,]\d+)?\s?°?\s?[,;]\s?[-\u2013\u2014]\s\d)/g, '$1')
            // « - Lat. 38.7223\n- Long. - 9.1393 » : devant un mot, en début de ligne, le tiret est une puce.
            .replace(/((?:^|\n)[^\S\n]*)[-\u2013\u2014] (?=\p{L})/gu, '$1')
            // Normaliser les espaces
            .replace(/\s+/g, ' ')
            .trim()
            // « El punto —48.8584, 2.2945— es el mismo » : deux tirets longs collés à la position l'encadrent.
            .replace(/(^|[\s\p{Ps}])([\u2013\u2014]{1,2})(?=\d)([^\u2013\u2014]{3,80}[^\s,;:=/|\u2013\u2014])\2(?=[\s\p{Pe}.,;:!?]|$)/gu, '$1$3 $2 ')
            // Un tiret cadratin, ou deux tirets longs, sépare après un mot ou un signe fermant et leur ponctuation : « Tour Eiffel—48.8584, 2.2945 »,
            // « “Eiffel Tower” (Paris)—48.8584, 2.2945 ». Un seul tiret moyen, ou un cadratin après une espace, peut signer : voir isNotPlainDecimal.
            .replace(/([^\s\d°\p{Ps}\p{M}\p{Cf}"'«*_~.,;:=/|<-][\p{M}\p{Cf}]{0,3}(?: ?["'«*_~.]{1,3})?(?: ?[,;:/|])?|°)(?:\u2014|[\u2013\u2014]{2,99})(?=\d)/gu, '$1 ')
            .replace(/([^\s\d°\p{Ps}\p{M}\p{Cf}"'«*_~.,;:=/|<-][^\s\d,;:=/|]{0,3}) \u2014(?=\d)/gu, '$1\u2013')
            // Un tiret suivi d'une espace est un signe devant les deux nombres (« - 34.6037, - 58.3816 ») ou devant le second seul
            // (« 40.4168, - 3.7038 »). Devant le premier seul, c'est une puce. Après un mot, voir isNotPlainDecimal.
            .replace(/(^|[:=(•·*] ?)[-\u2013\u2014] (\d+(?:[.,]\d+)?(?: ?[°'"] ?(?:\d+(?:[.,]\d+)?)?){0,3} ?(?:[,;/|] ?|[-\u2013\u2014] ))[-\u2013\u2014] (?=\d)/g, '$1-$2-')
            // « 40.4168 - - 3.7038 » : après un nombre, le premier tiret sépare, le second signe. Ailleurs, « - - - » est une ligne de séparation.
            .replace(/(\d ?°? ?[-\u2013\u2014] )[-\u2013\u2014] (?=\d)/g, '$1-')
            .replace(/((?:^|[^\s\d.,°'"\u2010-\u2014-]|[-\u2013\u2014] (?=-)) ?-?\d+(?:[.,]\d+)?(?: ?[°'"] ?(?:\d+(?:[.,]\d+)?)?){0,3} ?[,;/|] ?)[-\u2013\u2014] (?=\d)/g, '$1-')
            // Un tiret long collé à son nombre, au début, après une espace, une ouverture ou un séparateur : le signe moins d'un traitement de texte.
            .replace(/((?:^|[\s\p{Ps}.,;:=/|<-])["'«*_~\p{Cf}]{0,3})[\u2013\u2014](?=\d)/gu, '$1-');
    }

    // Une virgule entre deux chiffres est décimale si chaque axe a sa direction (« 48,8584 N 2,2945 E », « 48,8584 nord,
    // 2,2945 est ») ou si l'entrée est faite de deux nombres à trois décimales au moins (« 48,8584,2,2945 »).
    decimalCommas(text) {
        const bare = text.replace(/\p{L}+/gu, word => {
            if (/^(?:lat|latitude|lng|lon|long|longitude)$/i.test(word)) return '';
            return /^(?:nord|north|sud|south|est|east|ouest|west)$/i.test(word) ? word[0] : word;
        });
        const directed = /^(?=.*[NS])(?=.*[EOW])[NSEWO\d°'":;,. ]+$/i.test(bare);
        if (directed) return text.replace(/(\d),(?=\d)/g, '$1.');
        return text.replace(/^(-?\d{1,2}),(\d{3,})[,;\s]\s*(-?\d{1,3}),(\d{3,})$/, '$1.$2, $3.$4');
    }

    // ========================================
    // DÉTECTEURS - URLs d'applications
    // ========================================

    // Inspecter chaque lien avant les détecteurs génériques, qui voient le texte entier.
    // Deux liens ne doivent jamais contribuer chacun une partie de la destination.
    links(input) {
        // Consommer d'abord l'hôte complet pour ne pas le compter une deuxième fois.
        // Après ce premier lien, un domaine nu peut suivre directement les coordonnées.
        const pattern = /(?:https?|waze|maps|comgooglemaps(?:url)?):\/\/[^/?#\s<>"»;]*|geo:(?=[+-]?\d)|(?:www\.)?(?:(?:(?:ul|embed)\.)?waze\.com|maps\.apple(?:\.com)?|maps\.app\.goo\.gl|gpswitch\.app|goo\.gl\/maps|g\.co\/kgs|g\.page|share\.google|(?:maps\.)?google\.[a-z.]+|openstreetmap\.org|osm\.org|bing\.com|(?:wego\.)?here\.com|osmand\.net|yandex\.[a-z.]+)(?=[:;/?#\s)]|$)/gi;
        const starts = [];
        for (const match of input.matchAll(pattern)) {
            const previous = input[match.index - 1] || '';
            if (!match[0].includes(':')) {
                if (/[.@]/.test(previous)) continue; // sous-domaine ou adresse e-mail
                if (!starts.length && /[\p{L}\d_/-]/u.test(previous)) continue;
            }
            starts.push(match.index);
            if (starts.length === 4) break;
        }
        return this.unwrap(starts.map((start, i) => {
            const text = this.linkText(input, start, starts[i + 1]).replace(/&amp;/gi, '&');
            // La ponctuation de la phrase ne fait pas partie du lien.
            let end = text.length;
            while (end && '.,;:!…'.includes(text[end - 1])) end--;
            return text.slice(0, input[start - 1] === '(' && text[end - 1] === ')' ? end - 1 : end);
        }));
    }

    // Un lien s'arrête à la première espace. Mais un tableur ou une appli écrit parfois la recherche telle quelle,
    // « …?q=10 rue de Rivoli, Paris » : si le lien ouvre sa ligne, ou suit « Lieu : », et que sa valeur n'est
    // ni encodée, ni déjà un point (ou un point cassé), la fin de la ligne en fait partie.
    linkText(input, start, end) {
        const line = input.slice(start, end).match(/^[^\r\n<>"»”]+/)[0], text = line.match(/^\S+/)[0];
        const raw = /(?:^google\.navigation:|[?&])(?:q|query|destination|daddr|address)=([^?&#%+]+)$|\/maps\/(?:place|search)\/([^/?&#%+]+)$/i.exec(text);
        const isWhole = /^(?:[+-]?\d+(?:\.\d+)?,[+-]?\d|(?:null|undefined|nan|-?infinity)(?:,|$))/i;
        const isCut = raw ? !isWhole.test(raw[1] || raw[2]) : /^geo:[+-]?\d+(?:\.\d+)?,?$/i.test(text);
        const before = input.slice(input.lastIndexOf('\n', start) + 1, start);
        const isFirst = !/[\p{L}\d]/u.test(before.slice(before.lastIndexOf(':') + 1));
        return isCut && isFirst && line[text.length] === ' ' ? line.trimEnd() : text;
    }

    // Messageries et pages de consentement enveloppent le lien : « …/url?q=<lien de carte> ». Garder celui du dedans.
    unwrap(links) {
        const isMap = link => /^https?:\/\/(?:maps\.|(?:www\.)?google\.[a-z.]+\/maps|goo\.gl\/maps|g\.page\/|(?:(?:www|ul)\.)?waze\.com\/)/i.test(link);
        const kept = [];
        for (let i = 0; i < links.length; i++) {
            const outer = !isMap(links[i]) && /^https?:\/\/[^?#]+\?(?:[^#]*&)?(?:url|u|q|continue)=([^&#]*)/i.exec(links[i]);
            // Encodé, le lien intérieur est dans le paramètre ; écrit tel quel, il a été compté comme le suivant.
            const raw = outer ? outer[1] || (links[i + 1] || '').split('&')[0] : '';
            let inner = '';
            try { inner = decodeURIComponent(raw); } catch { /* encodage coupé : garder le lien d'origine */ }
            kept.push(isMap(inner) ? inner : links[i]);
            if (isMap(inner) && !outer[1]) i++;
        }
        return kept;
    }

    pointFromPair(value) {
        const pair = /^([+-]?\d{1,3}(?:\.\d+)?(?:e-\d{1,3})?)(?: *, *| +)([+-]?\d{1,3}(?:\.\d+)?(?:e-\d{1,3})?)$/i.exec(value.trim());
        if (!pair || !this.isValidCoordinate(+pair[1], +pair[2])) return null;
        return { lat: +pair[1], lng: +pair[2] };
    }

    // Les SMS de GPSwitch répètent le point sur deux liens, les courriels sur trois.
    sharedPoint(original, links) {
        if (links.length !== 2 && links.length !== 3) return null;
        const lines = original.trim().split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        if (!lines[0].includes('GPSwitch')) return null;
        const geo = links.length === 3 && /^geo:/i.test(links[0]);
        const [share, waze, google] = geo ? links.slice(1) : links;
        const pair = share.match(/^https:\/\/gpswitch\.app\/\?ll=([^&?#]+)$/)?.[1];
        const point = pair && this.pointFromPair(pair);
        if (!point || waze !== 'https://waze.com/ul?ll=' + pair) return null;
        const shown = pair.replace(',', ', ');
        if (google) {
            if (google !== 'https://maps.google.com/?q=' + pair || lines.length !== 7 ||
                !lines[1].endsWith(' ' + shown) || lines[3] !== share ||
                !lines[5].endsWith(waze) || !lines[6].endsWith(google)) return null;
            return point;
        }
        if (lines.length < 4 || !lines.at(-2).endsWith(share) || !lines.at(-1).endsWith(waze)) return null;
        // Android peut ajouter le nom du lieu et imprimer l'un des neuf formats.
        const body = lines.slice(1, -2);
        const values = [shown, ...this.formatsForPoint(point.lat, point.lng).map(f => f.value)];
        return values.some(value => {
            const rows = value.split('\n').map(s => s.trim());
            if (body.length !== rows.length && body.length !== rows.length + 1) return false;
            if (body.length > rows.length && this.pointFromPair(body[0])) return false;
            return (!geo || value === links[0]) && body.slice(-rows.length).join('\n') === rows.join('\n');
        }) ? point : null;
    }

    detectLink(original) {
        const links = this.links(original);
        if (!links.length) return this.localPlusCode(this.cleanPlace(original), original);
        if (links.length > 1) {
            const point = this.sharedPoint(original, links);
            return point ? { success: true, ...point, type: 'gpswitch', original }
                : { success: false, error: 'multipleLinks' };
        }
        const link = links[0];
        // Lien court : le contenu est au bout de la redirection.
        if (/^(?:https?:\/\/)?(?:maps\.app\.goo\.gl\/|goo\.gl\/maps\/|g\.co\/kgs\/|(?:g\.page|share\.google)\/|maps\.apple\/p\/)[^/?#]/i.test(link)) {
            return { success: false, error: 'SHORT_URL_DETECTED', type: 'short_url', original };
        }
        return this.googlePlace(link, original) || this.googleShare(link, original) || this.applePlace(link, original) ||
            this.geoPlace(link, original) || this.wazeOrShare(link, original);
    }

    // Lien Waze ou GPSwitch. Les paramètres sont lus un par un, jamais dans le texte entier.
    wazeOrShare(link, original) {
        if (!/^(?:waze:\/\/|(?:https?:\/\/)?(?:(?:(?:ul|www|embed)\.)?waze\.com|(?:www\.)?gpswitch\.app)(?:[/?#]|$))/i.test(link)) {
            return /waze\.com/i.test(link) ? { success: false, error: 'invalidWaze' } : null;
        }
        const isShare = /^(?:https?:\/\/)?(?:www\.)?gpswitch\.app(?:[/?#]|$)/i.test(link);
        const invalid = { success: false, error: isShare ? 'invalidLink' : 'invalidWaze' };
        const params = this.wazeParams(link);
        if (!params) return invalid;
        if (isShare) {
            const point = this.pointFromPair(params.get('ll') || '');
            if (!point || params.has('share')) return invalid;
            return { success: true, ...point, type: 'gpswitch', original };
        }
        return this.wazeDestination(params, original) || this.wazePlace(link, params, original) || invalid;
    }

    // Le site Waze partage un lieu sans position : son identifiant (Google ou Waze) dans to= ou place=,
    // et souvent son nom dans le chemin, /live-map/directions/fr/ile-de-france/paris/tour-eiffel
    wazePlace(link, params, original) {
        const ref = /^(?:place\.)?(?:(ChIJ[\w-]{23})|ws?\.[\w.-]+)$/.exec(params.get('to') || params.get('place') || '');
        if (!ref) return null;
        const placeId = ref[1];
        const steps = /\/live-?map\/directions\/([^?#]+)/i.exec(link)?.[1] || '';
        let label = '';
        try {
            label = decodeURIComponent(steps).split('/').map(s => s.replace(/-+/g, ' ').trim()).filter(Boolean).reverse().join(', ');
        } catch { /* chemin illisible : l'identifiant peut suffire */ }
        if (!this.safePlaceLabel(label)) return placeId ? { success: false, error: 'invalidWaze', placeId, original } : null;
        return { success: true, type: 'address', address: label, needsGeocoding: true, placeLabel: label, placeId, original };
    }

    wazeParams(link) {
        const names = ['ll', 'q', 'to', 'lat', 'lon', 'from', 'share', 'navigate', 'h', 'place'];
        try {
            const url = new URL(link.includes('://') ? link : 'https://' + link);
            const params = new URLSearchParams();
            // Le partage de Waze écrit la position en geohash dans le chemin : /ul/hu09tunqu
            const hash = /^\/ul\/h([0-9a-z]+)\/?$/i.exec(url.pathname)?.[1];
            if (hash) params.append('h', hash);
            for (const [key, value] of url.searchParams) {
                const name = key.toLowerCase() === 'latlng' ? 'll' : key.toLowerCase();
                if (!names.includes(name)) continue;
                if (params.has(name) || /[\u0000-\u001f\u007f\ufffd]/.test(value)) return null;
                params.append(name, value.trim());
            }
            return params;
        } catch { return null; }
    }

    cleanPlace(text) {
        return text.replace(/[\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').trim();
    }

    // Une fiche peut porter « code + nom du bâtiment, ville ». Seule la référence
    // géographique est utile au géocodeur, jamais les paramètres du lien.
    localPlusCode(text, original) {
        const m = /^((?:[2-9CFGHJMPQRVWX]{2}){1,3}\+[2-9CFGHJMPQRVWX]{2,7})(?:[\s,،]+(.*))?$/iu.exec(text);
        if (!m) return null;
        const label = (m[2] || '').trim();
        // « La Rochelle, France » et « New York, USA » doivent rester entiers.
        const [title, ...parts] = label.split(/[,،]/u);
        const rest = parts.join(',').trim();
        const script = s => Number(/\p{Script=Arabic}/u.test(s)) - Number(/\p{Script=Latin}/u.test(s));
        const mixed = script(title) * script(rest) === -1;
        const city = mixed && /\s/u.test(title.trim()) ? rest : label;
        if (!this.safePlaceLabel(city) || label.includes('+') || !this.safePlaceLabel(label)) {
            return { success: false, error: 'shortPlusCode' };
        }
        return { success: true, type: 'plus_code', original, needsGeocoding: true,
            address: city, localCode: m[1].toUpperCase(), placeLabel: text };
    }

    // Un nom de lieu, jamais une adresse de site, un courriel ou un paramètre.
    // « Jl. Jend.Sudirman 49 », « Musée: entrée », « Café @ Parc » et « 100% Bio » sont de vrais noms.
    safePlaceLabel(text) {
        return text.length <= 300 && /\p{L}.*\p{L}/u.test(text) &&
            !/[\u0000-\u001f\u007f\ufffd<>=]|%\w|\S@\S/.test(text) &&
            !/(?:^|[\s(])(?:[a-z][\w+.-]*:(?=\S)|www\.|\/\/|(?:[\w-]+\.)+[a-z]{2,}[/?#])|^(?:[\w-]+\.)+[a-z]{2,}$/i.test(text) &&
            !/^(?:null|nan|undefined|-?infinity)(?: *, *(?:null|nan|undefined|-?infinity))?$/i.test(text);
    }

    // Les applis Google écrivent les mêmes paramètres sous leur propre schéma.
    // null : pas un lien Google Maps. false : lien Google Maps illisible.
    googleUrl(link) {
        const text = link.replace(/^comgooglemaps:\/\/\/?(?=\?)/i, 'https://maps.google.com/')
            .replace(/^comgooglemapsurl:\/\//i, 'https://')
            .replace(/^google\.navigation:(?:\/\/)?\??/i, 'https://maps.google.com/?');
        if (!/^(?:https?:\/\/)?(?:(?:www|maps)\.)?google\.[a-z.]+(?::\d+)?[/?]/i.test(text)) return null;
        let url;
        try { url = new URL(text.includes('://') ? text : 'https://' + text); } catch { return false; }
        const isMap = url.hostname.startsWith('maps.google.') || /^\/maps(?:\/|$)/i.test(url.pathname);
        return isMap ? url : null;
    }

    // Les '+' littéraux séparent les mots. Décoder %2B après cette séparation
    // pour conserver le '+' du code. Traiter l'arrivée avant le départ et le centre de vue.
    googlePlace(link, original) {
        const invalid = { success: false, error: 'invalidLink' };
        const url = this.googleUrl(link);
        if (!url) return url === false ? invalid : null;
        const params = url.searchParams;
        const dest = [...params.getAll('destination'), ...params.getAll('daddr')];
        if (dest.length > 1) return invalid;
        if (dest.length) {
            const type = params.has('daddr') ? 'google_daddr' : 'google_destination';
            const target = this.googleTarget(this.cleanPlace(dest[0]), original, type);
            return this.withPlaceId(target, this.officialPlaceId(params.get('destination_place_id')), original);
        }
        if (/^\/maps\/dir\//i.test(url.pathname)) return this.googleRoute(url.pathname, original, invalid);
        if (params.has('origin') || params.has('saddr')) return invalid;
        return this.googleSheet(url, original, invalid) || this.detectGoogleMaps(this.normalize(url.href), original) ||
            { success: false, error: 'noPosition' };
    }

    // Lieu partagé depuis la recherche Google, sans position : share.google et g.co/kgs (source=sh/x/loc/…),
    // ou fiche d'établissement g.page (ludocid). Toute autre recherche est un texte privé, jamais envoyé au géocodeur.
    googleShare(link, original) {
        if (!/^(?:https?:\/\/)?(?:www\.)?google\.[a-z.]+\/search\?/i.test(link)) return null;
        let params;
        try { params = new URL(link.includes('://') ? link : 'https://' + link).searchParams; } catch { return null; }
        const source = params.get('source') || '';
        const placeId = GeoCodecs.googlePlaceId(params.get('ludocid') || '');
        if (!placeId && !source.startsWith('sh/x/loc/')) return null;
        const name = /^(?:sh\/x\/loc\/|g\.page\.)/.test(source) ? this.shortNameWords(this.cleanPlace(params.get('q') || '')) : '';
        // Une enseigne a souvent plusieurs adresses : le nom seul n'est accepté que s'il désigne un seul lieu.
        const target = this.safePlaceLabel(name)
            ? { success: true, type: 'address', address: name, needsGeocoding: true, placeLabel: name, nameOnly: true, original }
            : { success: false, error: 'noPosition' };
        return this.withPlaceId(target, placeId, original);
    }

    // Le nom court d'une fiche g.page devient des mots : « Custos-Lubyansky », « BonoBarAndRestaurant ».
    shortNameWords(text) {
        if (/\s/.test(text)) return text;
        return text.replace(/([a-z\d])(?=[A-Z])|([A-Z])(?=[A-Z][a-z])/g, '$1$2 ').replace(/[-_]+/g, ' ').trim();
    }

    // Fiche, recherche ou liste. null : le lien ne porte que le centre de la vue.
    googleSheet(url, original, invalid) {
        const params = url.searchParams;
        const queries = [...params.getAll('q'), ...params.getAll('query')];
        if (queries.length > 1) return invalid;
        const id = this.googlePlaceId(url);
        const step = /^\/maps\/(place|search)\/([^/]*)(.*)$/i.exec(url.pathname);
        if (step && (step[2] || step[1].toLowerCase() === 'place')) return this.placePath(step, original, invalid, id);
        if (queries.length) {
            const type = params.has('query') ? 'google_query' : 'google_q';
            const target = this.googleTarget(this.cleanPlace(queries[0]), original, type);
            if (params.has('ll') && target.type === 'address') return null;
            return this.withPlaceId(target, id, original);
        }
        if (/^\/maps\/(?:(?:d|placelists)(?:\/|$)|@\/data=)|!11m\d+!2s/i.test(url.pathname)) {
            return { success: false, error: 'mapList' };
        }
        const eye = this.pointFromPair(params.get('viewpoint') || '');
        if (eye) return { success: true, type: 'google_viewpoint', ...eye, original };
        return id ? { success: false, error: 'noPosition', placeId: id, original } : null;
    }

    officialPlaceId(value) {
        return /^[\w-]{16,255}$/.test(value || '') ? value : null;
    }

    // Une fiche sans position porte l'identifiant du lieu : query_place_id, ftid, cid ou !1s0x…:0x…
    googlePlaceId(url) {
        const params = url.searchParams;
        const inQuery = /^place_id: *(\S+)$/i.exec(params.get('q') || params.get('query') || '')?.[1];
        const official = this.officialPlaceId(params.get('query_place_id') || inQuery);
        if (official) return official;
        // La fiche ouverte est le bloc « !3m » ; les autres identifiants sont ceux d'un itinéraire ou d'une recherche.
        const refs = [...url.href.matchAll(/(!3m\d+(?:!1m2)?)?!1s(0x[0-9a-f]+(?::|%3a)0x[0-9a-f]+)/gi)];
        const sheet = refs.filter(m => m[1]).at(-1) || (refs.length === 1 ? refs[0] : null);
        return GeoCodecs.googlePlaceId((params.get('ftid') || sheet?.[2] || params.get('cid') || '').replace(/%3a/i, ':'));
    }

    // Le site cherche d'abord la fiche exacte ; le nom reste le secours, et le seul moyen des applis.
    withPlaceId(target, placeId, original) {
        if (!placeId || (target.success && target.type !== 'address')) return target;
        return target.success ? { ...target, placeId } : { success: false, error: 'noPosition', placeId, original };
    }

    googleRoute(path, original, invalid) {
        const parts = path.slice('/maps/dir/'.length).split('/');
        const meta = parts.findIndex(s => s.startsWith('@') || s.startsWith('data='));
        const stops = parts.slice(0, meta === -1 ? parts.length : meta);
        if (stops.at(-1) === '') stops.pop();
        if (stops.length < 2) return invalid;
        let name;
        try { name = this.cleanPlace(decodeURIComponent(stops.at(-1).replace(/\+/g, ' '))); }
        catch { return invalid; }
        const target = this.googleTarget(name, original, 'google_dir');
        // Une arrivée nommée peut déjà avoir son point précis, ou sa fiche, dans data=.
        const arrival = this.googleArrival(path);
        const pin = target.type === 'address' && arrival.point;
        return pin ? { success: true, ...pin, type: 'google_dir_data', original }
            : this.withPlaceId(target, arrival.placeId, original);
    }

    // Dans data=, chaque étape est un bloc « !1m<n> » de n champs. Seul le dernier décrit l'arrivée.
    googleArrival(path) {
        const fields = path.split('!').slice(1);
        let last = [];
        for (let i = 0; i < fields.length; i++) {
            const size = /^1m(\d{1,3})$/.exec(fields[i])?.[1];
            if (!size) continue;
            last = fields.slice(i + 1, i + 1 + Number(size));
            i += Number(size);
        }
        const field = key => last.find(f => f.startsWith(key))?.slice(key.length) || '';
        return {
            point: this.pointFromPair(field('2d') + ',' + field('1d')),
            placeId: GeoCodecs.googlePlaceId(field('1s').replace(/%3a/i, ':'))
        };
    }

    placePath(step, original, invalid, id) {
        let name, path;
        try {
            name = this.cleanPlace(decodeURIComponent(step[2].replace(/\+/g, ' ')));
            path = decodeURIComponent(step[3]);
        } catch { return invalid; }
        if (/!3d/i.test(path)) {
            const pin = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)(?=!|\/|$)/i.exec(path);
            if (!pin || !this.isValidCoordinate(+pin[1], +pin[2])) return invalid;
            return { success: true, type: 'google_3d4d', lat: +pin[1], lng: +pin[2], original };
        }
        // Un point ou un code du titre prime sur @, souvent décalé par le panneau Google.
        const target = this.googleTarget(name, original, 'google_' + step[1].toLowerCase());
        const isName = target.type === 'address';
        const view = isName && this.mapView(path);
        if (view) target.view = view;
        if (id) return this.withPlaceId(target, id, original);
        // Sans nom, ou sans zone affichée (vue de rue, paire seule ou coupée), le lien ne vaut que par ce qui suit @.
        const isBare = !/[\p{L}\p{N}]/u.test(name) || name.startsWith('@') || (isName && !view && path.includes('/@'));
        return isBare ? null : target;
    }

    // Zone affichée par un lien de barre d'adresse (« /@48.85,2.29,17z », « 800m »). Son centre est décalé
    // du lieu, de 200 m à plusieurs kilomètres : la zone sert à écarter les homonymes, pas à répondre.
    mapView(path) {
        const [, lat, lng, size, unit] =
            /\/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?)([zm])(?=[/,]|$)/i.exec(path) || [];
        if (!unit || !this.isValidCoordinate(+lat, +lng)) return null;
        const meters = /z/i.test(unit) ? 1.6e8 / 2 ** size : 2 * size;
        return { lat: +lat, lng: +lng, meters: Math.max(500, Math.round(meters)) };
    }

    googleTarget(name, original, type) {
        const local = this.localPlusCode(name, original);
        if (local) return local;
        if (GeoCodecs.plusCodeKind(name.split(/\s+/)[0]) === 'full') return this.detectPlusCode(name, original);
        const point = this.writtenPoint(name);
        if (point) return { success: true, type, ...point, original };
        // « 1,Infinite Loop » est une adresse ; « 91,190 » ou « 48.8,Paris » est une paire cassée,
        // « 25GF+9 Rabat » un code coupé.
        const isBroken = /^[+-]?\d+(?:\.\d*,|, *(?:[+-]?\d|$))|(?:^|\s)[2-9CFGHJMPQRVWX]{2,8}\+/i.test(name);
        if (isBroken || !this.safePlaceLabel(name)) {
            return { success: false, error: 'invalidLink' };
        }
        return { success: true, type: 'address', address: name, needsGeocoding: true, placeLabel: name, original };
    }

    // Point écrit dans un champ : « 48.85,2.29 », « loc:48.85,2.29 », « 48.85,2.29(Nom) »,
    // « Nom @48.85,2.29 », ou degrés et hémisphères seuls. Jamais des nombres pris dans une adresse.
    writtenPoint(text) {
        const value = text.replace(/^loc: */i, '');
        const pair = this.pointFromPair(value) || this.pointFromPair(value.replace(/\(.*$/, '')) ||
            this.pointFromPair(/.@([^@]+)$/.exec(value)?.[1] || '');
        if (pair) return pair;
        if (!/^[\d\s.,°º'"′″’”NSEWO+-]+$/i.test(value) || !/\d *[NSEWO]|[NSEWO] *\d|["″”] *[NSEWO]/i.test(value)) return null;
        const read = this.detect(value);
        return read.success && Number.isFinite(read.lat) && Number.isFinite(read.lng) ? { lat: read.lat, lng: read.lng } : null;
    }

    // Plans : l'arrivée, puis l'épingle, puis le texte, puis le centre de la vue s'il est seul.
    // Le départ (saddr, source) n'est jamais une destination.
    applePlace(link, original) {
        if (/^(?:https?:\/\/)?guides\.apple\.com(?:[/?#]|$)/i.test(link)) return { success: false, error: 'mapList' };
        if (!/^(?:maps:\/\/|(?:https?:\/\/)?(?:beta\.)?maps\.apple(?:\.com)?(?:[/?#]|$))/i.test(link)) return null;
        const invalid = { success: false, error: 'invalidLink' };
        const url = this.appleUrl(link);
        if (!url) return invalid;
        const { path, params } = url;
        if (/^\/(?:guides|collection)(?:\/|$)/i.test(path)) return { success: false, error: 'mapList' };
        const end = ['daddr', 'destination'].find(key => params.has(key));
        if (end) return this.googleTarget(params.get(end), original, 'apple_' + end);
        if (params.has('saddr') || /^\/directions(?:\/|$)/i.test(path)) return invalid;
        const pin = ['coordinate', 'll'].find(key => params.get(key));
        if (pin) return this.applePoint(params.get(pin), 'apple_' + pin, original) || invalid;
        const text = ['address', 'q', 'query', 'name'].find(key => params.get(key));
        const center = ['center', 'sll', 'near'].map(key => params.get(key)).find(Boolean);
        if (text) {
            const target = this.googleTarget(params.get(text), original, 'apple_' + text);
            const view = text !== 'address' && target.type === 'address' && this.searchView(center, params);
            return view ? { ...target, view } : target;
        }
        if (center) return this.applePoint(center, 'apple_center', original) || invalid;
        return params.has('place-id') || params.has('auid') ? { success: false, error: 'noPosition' } : invalid;
    }

    // Zone où Plans cherche un nom : autour de « center » ou « sll », à l'étendue du lien (degrés, ou zoom), sinon 25 km.
    // Un lieu du même nom trouvé ailleurs n'est pas celui du lien.
    searchView(center, params) {
        const point = this.pointFromPair(center || '');
        if (!point) return null;
        const [, tall, wide] =
            /^(\d+(?:\.\d+)?), *(\d+(?:\.\d+)?)$/.exec(params.get('span') || params.get('sspn') || '') || [];
        const span = tall ? Math.max(tall, wide * Math.cos(point.lat * Math.PI / 180)) * 111320 : 0;
        const zoom = /^\d+(?:\.\d+)?$/.test(params.get('z')) ? +params.get('z') : 0;
        const meters = span || (zoom ? 1.6e8 / 2 ** zoom : 25000);
        return { ...point, meters: Math.max(500, Math.round(meters)) };
    }

    applePoint(value, type, original) {
        const point = this.pointFromPair(value);
        return point && { success: true, type, ...point, original };
    }

    appleUrl(link) {
        const text = link.replace(/^maps:\/\/(?:maps\.apple\.com)?\/?/i, 'https://maps.apple.com/');
        const keys = ['daddr', 'destination', 'saddr', 'coordinate', 'll', 'address', 'q', 'query', 'name',
            'center', 'sll', 'near', 'span', 'sspn', 'z', 'place-id', 'auid'];
        try {
            const url = new URL(text.includes('://') ? text : 'https://' + text);
            const params = new Map();
            for (const [key, value] of url.searchParams) {
                const name = key.toLowerCase();
                if (!keys.includes(name)) continue;
                if (params.has(name)) return null;
                params.set(name, this.cleanPlace(value));
            }
            return { path: url.pathname, params };
        } catch { return null; }
    }

    // geo:lat,lng, ou geo:0,0?q=… quand Android n'a pas de point : la destination est alors dans q.
    geoPlace(link, original) {
        const geo = /^geo:([^?;#]*)[^?#]*(?:\?([^#]*))?/i.exec(link);
        if (!geo) return null;
        const q = this.cleanPlace([...new URLSearchParams(geo[2])].find(([key]) => /^q$/i.test(key))?.[1] || '');
        const target = q ? this.googleTarget(q, original, 'geouri') : { success: false, error: 'invalidLink' };
        if (target.success && target.type !== 'address') return target;
        // Latitude et longitude, puis une altitude facultative. « geo:0,0 » veut dire « pas de point ».
        const pair = /^[+-]?\d+(?:\.\d+)?(?:e-\d+)?(?: *, *| +)[+-]?\d+(?:\.\d+)?(?:e-\d+)?/i.exec(geo[1]);
        const point = pair && this.pointFromPair(pair[0]);
        return point ? { success: true, ...point, type: 'geouri', original } : target;
    }

    wazeDestination(params, original) {
        // Le centre de la carte et le départ ne sont jamais la destination.
        if (params.has('to') ? !/^ll\./i.test(params.get('to')) : params.has('from')) return null;
        const axes = params.has('lat') || params.has('lon');
        const navigate = params.get('navigate') || '';
        const turn = navigate && !/^(?:yes|no|true|false|1|0)$/i.test(navigate);
        // Un nom peut accompagner la position ; seul, il est la destination.
        const query = params.get('q') ? this.googleTarget(this.cleanPlace(params.get('q')), original, 'waze_q') : null;
        const named = query?.success && query.needsGeocoding;
        const given = [
            params.has('to') && ['waze_ll', params.get('to').slice(3)],
            params.has('ll') && ['waze_ll', params.get('ll')],
            turn && ['waze_navigate', navigate],
            // Avec « to », lat et lon ne sont que le centre de la carte.
            axes && !params.has('to') && [/\/(?:livemap|editor)/i.test(original) ? 'waze_livemap' : 'waze_lat_lon',
                params.get('lat') + ',' + params.get('lon')],
            params.has('h') && ['waze_hash', params.get('h')],
            query && !named && ['waze_q', '']
        ].filter(Boolean);
        // Deux positions dans le même lien se contredisent : aucune n'est sûre.
        if (given.length > 1) return null;
        if (!given.length) return query;
        const [type, value] = given[0];
        if (type === 'waze_hash') return this.wazeCell(value, original);
        const point = type === 'waze_q' ? query.success && query : this.pointFromPair(value);
        if (!point) return null;
        if (type === 'waze_q' && query.needsDecoding) return query;
        const { lat, lng } = point;
        return { success: true, lat, lng, type: /waze:\/\//i.test(original) ? 'waze_deeplink' : type, source: 'Waze', original };
    }

    // Sept caractères au moins : en dessous, la case dépasse la centaine de mètres.
    wazeCell(hash, original) {
        if (!/^[0-9b-hjkmnp-z]{7,12}$/i.test(hash)) return null;
        const { lat, lng } = GeoCodecs.decodeGeohash(hash);
        return { success: true, lat, lng, type: 'waze_hash', source: 'Waze', original };
    }

    /**
     * Google Maps URLs
     */
    detectGoogleMaps(normalized, original) {
        // Exclure les URLs d'autres services de cartes
        const isGoogle = /^https?:\/\/(?:(?:www|maps)\.)?google\./i.test(normalized);
        if (!isGoogle && /apple|openstreetmap|here\.com|bing\.com|yandex|osmand/.test(normalized)) return null;
        if (!normalized.includes('google.') && !normalized.includes('goo.gl')) return null;

        const patterns = [
            // Ordre (05/12/2026) : l'épingle (!3d!4d) avant le centre de la vue (@), l'arrivée avant le départ
            // La virgule encodée est une séquence entière : lue lettre par lettre, « 48.8%2C2.29 » donnait 48.8, 2.
            { regex: /!3d(-?\d+(?:\.\d*)?)!4d(-?\d+(?:\.\d*)?)/i, name: 'google_3d4d' },
            { regex: /destination=(-?\d+(?:\.\d*)?)(?:[,+]|%2C)(-?\d+(?:\.\d*)?)/i, name: 'google_destination' },
            { regex: /daddr=(-?\d+(?:\.\d*)?)(?:[,+]|%2C)(-?\d+(?:\.\d*)?)/i, name: 'google_daddr' },
            { regex: /@(-?\d+(?:\.\d*)?),(-?\d+(?:\.\d*)?),/i, name: 'google_at_with_zoom' },
            { regex: /@(-?\d+(?:\.\d*)?),(-?\d+(?:\.\d*)?)/i, name: 'google_at' },
            { regex: /[?&]q=(-?\d+(?:\.\d*)?)(?:[,+]|%2C)(-?\d+(?:\.\d*)?)/i, name: 'google_q' },
            { regex: /[?&]query=(-?\d+(?:\.\d*)?)(?:[,+]|%2C)(-?\d+(?:\.\d*)?)/i, name: 'google_query' },
            { regex: /center=(-?\d+(?:\.\d*)?)(?:[,+]|%2C)(-?\d+(?:\.\d*)?)/i, name: 'google_center' },
            { regex: /[?&]ll=(-?\d+(?:\.\d*)?)(?:[,+]|%2C)(-?\d+(?:\.\d*)?)/i, name: 'google_ll' },
            { regex: /cbll=(-?\d+(?:\.\d*)?)(?:[,+]|%2C)(-?\d+(?:\.\d*)?)/i, name: 'google_cbll' }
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
     * Première position valable d'un lien d'une autre carte. `inverted` : longitude d'abord.
     * Le repère et l'arrivée d'un itinéraire passent avant le centre de la carte, qui peut être à des kilomètres. Un itinéraire
     * dont l'arrivée n'est pas lisible n'a pas de point : le centre de sa carte est entre deux villes.
     */
    firstPoint(normalized, original, source, patterns) {
        for (const { regex, name, inverted } of patterns) {
            const [, a, b] = normalized.match(regex) || [];
            const lat = parseFloat(inverted ? b : a), lng = parseFloat(inverted ? a : b);
            if (this.isValidCoordinate(lat, lng)) return { success: true, lat, lng, type: name, confidence: 10, source, original };
        }
        return null;
    }

    /**
     * OpenStreetMap URLs
     */
    detectOpenStreetMap(normalized, original) {
        if (!normalized.includes('openstreetmap') && !normalized.includes('osm.org')) return null;
        const place = [
            { regex: /[?&]mlat=([-\d.]+).*[?&]mlon=([-\d.]+)/, name: 'osm_params' },
            { regex: /[?&]mlon=([-\d.]+).*[?&]mlat=([-\d.]+)/, name: 'osm_params', inverted: true },
            { regex: /[?&]query=([-\d.]+)[, +]+([-\d.]+)(?=[&#]|$)/, name: 'osm_search' },
            { regex: /[?&]route=[^&#]*;([-\d.]+),([-\d.]+)(?=[&#]|$)/, name: 'osm_route' }
        ];
        const center = [
            { regex: /#map=\d+\/([-\d.]+)\/([-\d.]+)/, name: 'osm_hash' },
            { regex: /\/([-\d.]+)\/([-\d.]+)(?:\?|$)/, name: 'osm_path' }
        ];
        // Une recherche garde la carte d'avant : son centre n'est pas le lieu cherché
        const isRoute = normalized.includes('/directions') || normalized.includes('/search');
        return this.firstPoint(normalized, original, 'OpenStreetMap', isRoute ? place : [...place, ...center]);
    }

    /**
     * Bing Maps URLs
     */
    detectBingMaps(normalized, original) {
        if (!normalized.includes('bing.com')) return null;
        const place = [
            { regex: /point\.([-\d.]+)_([-\d.]+)/, name: 'bing_point' },
            // L'arrivée est la dernière étape : ni le départ ni une étape ne la remplacent
            { regex: /[?&]rtp=(?:[^&#]*~)?pos\.([-\d.]+)_([-\d.]+)(?![-\d.])[^&#~]*(?=[&#]|$)/, name: 'bing_route' }
        ];
        const center = [
            { regex: /pos\.([-\d.]+)_([-\d.]+)/, name: 'bing_pos' },
            { regex: /cp=([-\d.]+)~([-\d.]+)/, name: 'bing_cp' }
        ];
        if (!normalized.includes('rtp=')) return this.firstPoint(normalized, original, 'Bing Maps', [...place, ...center]);
        // Le nom d'une étape peut contenir « & » ou « # » : les retirer tant que le lien est encodé
        return this.firstPoint(this.normalize(original.replace(/%2[36]/g, ' ')), original, 'Bing Maps', place);
    }

    /**
     * HERE WeGo / HERE Maps URLs
     */
    detectHEREMaps(normalized, original) {
        if (!normalized.includes('here.com') && !normalized.includes('wego.here')) return null;
        const place = [
            { regex: /\/l\/([-\d.]+),([-\d.]+)/, name: 'here_share' },
            { regex: /\/directions\/[^?#]*:([-\d.]+),([-\d.]+)(?=[?#]|$)/, name: 'here_route' }
        ];
        const center = [
            { regex: /map=([-\d.]+),([-\d.]+)/, name: 'here_map' },
            { regex: /lat=([-\d.]+).*lon=([-\d.]+)/i, name: 'here_params' }
        ];
        return this.firstPoint(normalized, original, 'HERE Maps', normalized.includes('/directions/') ? place : [...place, ...center]);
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
     * Yandex Maps URLs (attention: ll=lng,lat - ordre inversé, mais rtext=lat,lng)
     */
    detectYandexMaps(normalized, original) {
        if (!normalized.includes('yandex.')) return null;
        const place = [
            { regex: /(?:[?&]pt|\[point\])=([-\d.]+),([-\d.]+)/, name: 'yandex_pt', inverted: true },
            { regex: /[?&]rtext=[^&#]*~([-\d.]+),([-\d.]+)(?=[&#]|$)/, name: 'yandex_route' }
        ];
        const center = [{ regex: /ll=([-\d.]+),([-\d.]+)/, name: 'yandex_ll', inverted: true }];
        return this.firstPoint(normalized, original, 'Yandex Maps', normalized.includes('rtext=') ? place : [...place, ...center]);
    }

    /**
     * Short URLs (Google Maps raccourcis)
     */
    detectShortURL(normalized, original) {
        const shortUrlPatterns = [
            'maps.app.goo.gl',
            'goo.gl/maps',
            'g.page'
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
                Number(match[3]),
                match[4]
            );
            const lng = this.dmsToDecimal(
                parseInt(match[5]),
                parseInt(match[6]),
                Number(match[7]),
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
                Number(match[4]),
                match[1]
            );
            const lng = this.dmsToDecimal(
                parseInt(match[6]),
                parseInt(match[7]),
                Number(match[8]),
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
                Number(match[2]),
                0,
                match[3]
            );
            const lng = this.dmsToDecimal(
                parseInt(match[4]),
                Number(match[5]),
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
            const lat = this.dmsToDecimal(parseInt(match[1]), parseInt(match[2]), Number(match[3]), match[4]);
            const lng = this.dmsToDecimal(parseInt(match[5]), parseInt(match[6]), Number(match[7]), match[8]);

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
        const pattern = /(?:^|[^\d.])([\d.]+)°?\s*([NS])[,;/|\s]+([\d.]+)°?\s*([EOW])(?!\p{L})/iu;
        const match = normalized.match(pattern);

        if (!this.isLiteral && match && /^\./.test(match[1]) && /\d$/.test(normalized.slice(0, match.index))) return null; // « 40 .4168 N » : un nombre coupé
        if (match && this.isStreetGrid(match, normalized)) return null;
        if (match) {
            let lat = Number(match[1]);
            let lng = Number(match[3]);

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
     * « 55 N 100 E, Logan, UT 84321 » : une adresse dans une ville en quadrillage, cherchée comme une adresse. Des degrés entiers
     * s'écrivent seuls (« 48N 2E »), avec leur signe (« 48° N, 2° E, Paris »), le nom des axes (« lat 48 N lon 2 E, Paris »), ou devant le lieu avec une
     * virgule entre eux (« 48 N, 2 E (Paris) »), mais pas « Unit 12 N, 45 E 20th St », ni « 55 N, 100 E (Logan, UT) ».
     */
    isStreetGrid({ 0: all, 1: lat, 3: lng, index }, normalized) {
        if (index === 0 && /[NS] ?,/i.test(all) && /^ ?(?:\([^\d,]*$|$)/.test(normalized.slice(all.length))) return false;
        if (/[.°]/.test(all) || !/\d/.test(lat + lng) || /l(?:at|ng|on)(?:g?itude)?(?!\p{L})/iu.test(normalized)) return false;
        const known = /^(?:[nsewo]|gps|wgs|[ck]oord\p{L}*|kordinat\p{L}*|po(?:s|z|si\p{L}+|zy\p{L}+|int|sto)|pun[kt]to?|konum|loc(?:ation)?|et|and|und|at)$/iu;
        return /\p{L}/u.test(normalized.replace(/\p{L}+/gu, word => (known.test(word) ? '' : word)));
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
     * Degrés et minutes sans lettre, signe moins possible, comme Google Maps les accepte :
     * "41 24.2028, 2 10.4418", "48°51'30\" 2°17'40\"", "48 51 30, 2 17 40". Les deux axes ont la même forme.
     * Sans symbole ni virgule entre les axes, seules des minutes à décimales lèvent le doute.
     */
    detectBareDegrees(normalized, original) {
        const axis = deg => `(-?\\d{1,${deg}})[°\\s]\\s*(\\d{1,2}(?:[.,]\\d+)?)(?:['\\s]\\s*(\\d{1,2}(?:[.,]\\d+)?))?\\s*['"]?`;
        const m = normalized.match(new RegExp(`^${axis(2)}([,;/\\s]+)${axis(3)}$`));
        if (!m || (m[3] === undefined) !== (m[7] === undefined)) return null;
        const minutesOnly = m[3] === undefined;
        const clear = minutesOnly ? /[.,]/.test(m[2]) && /[.,]/.test(m[6]) : /[,;/]/.test(m[4]) || normalized.includes('°');
        const lat = this.signedDegrees(m[1], m[2], m[3]);
        const lng = this.signedDegrees(m[5], m[6], m[7]);
        if (!clear || lat === null || lng === null || !this.isValidCoordinate(lat, lng)) return null;

        return { success: true, lat, lng, type: minutesOnly ? 'ddm' : 'dms_full', confidence: 8, original };
    }

    /** Degrés signés + minutes (décimales) ou + minutes entières + secondes ; null si une valeur atteint 60. */
    signedDegrees(deg, min, sec) {
        const [minutes, seconds] = [min, sec ?? '0'].map(v => parseFloat(v.replace(',', '.')));
        if (minutes >= 60 || seconds >= 60 || (sec !== undefined && /[.,]/.test(min))) return null;
        return this.dmsToDecimal(Math.abs(parseInt(deg)), minutes, seconds, deg.startsWith('-') ? 'S' : 'N');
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

        if (this.isMixed({ nums: [m[2], m[3]].filter(Boolean) }, { nums: [m[6], m[7]].filter(Boolean) })) return null;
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

        if (this.isMixed(blocks[0], blocks[1])) return null;
        const axes = blocks.map(b => this.axisLetterFirst(b.hemi, b.nums[0], b.nums[1], b.nums[2]));
        if (axes.some(a => !a) || axes[0].isLat === axes[1].isLat) return null;
        const lat = axes.find(a => a.isLat).value;
        const lng = axes.find(a => !a.isLat).value;
        if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || !this.isValidCoordinate(lat, lng)) return null;

        return { success: true, lat, lng, type: 'hemisphere_words', confidence: 8, original };
    }

    /** « 33.8568 S, 15'1.2153 E », « 35.6895 N, 13 9.6917 E » : des degrés décimaux et des minutes, l'un des deux est mal écrit. */
    isMixed(a, b) {
        if (this.isLiteral) return false;
        const isDecimal = axis => axis.nums.length === 1 && axis.nums[0].includes('.');
        return (isDecimal(a) && b.nums.length > 1) || (isDecimal(b) && a.nums.length > 1) || Boolean(a.mark && b.mark && a.mark !== b.mark);
    }

    /** Découpe en blocs { hemi, nums } (1 à 3 nombres chacun) ; null si un mot est inconnu ou un bloc incomplet. */
    hemisphereBlocks(text) {
        const WORDS = new Map(Object.entries({ n: 'N', nord: 'N', north: 'N', s: 'S', sud: 'S', south: 'S',
            e: 'E', est: 'E', east: 'E', w: 'W', o: 'W', ouest: 'W', west: 'W' }));
        const LABELS = ['lat', 'latitude', 'lng', 'lon', 'long', 'longitude', ...(this.isLiteral ? [] : ['de', 'of'])];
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
                if (LABELS.includes(word)) { if (/^l/.test(word) && cur && !this.isLiteral) cur.isNamed = !cur.hemi; continue; }
                const hemi = WORDS.get(word);
                if (!hemi) return null;
                // « Est: 48.137154 nord, 11.576124 » : deux directions pour le même nombre
                if (!this.isLiteral && cur?.hemi && cur.nums.length && /[\d°'"] ?$/.test(text.slice(0, m.index)) && /^ ?[,;]/.test(text.slice(pos))) return null;
                if (cur && !cur.hemi && cur.nums.length) { cur.hemi = hemi; cur.closed = true; continue; }
                cur = { hemi, nums: [], closed: false };
                blocks.push(cur);
            } else if (m[2] !== undefined) {
                if (!cur || cur.closed) { cur = { hemi: null, nums: [], closed: false }; blocks.push(cur); }
                if (cur.isNamed && !cur.hemi) { cur.nums = []; cur.isNamed = false; } // « 10:30 latitude 38.72 nord » : l'heure n'est pas des degrés
                if (!cur.nums.length) cur.mark = (/^ ?([°º'"])/.exec(text.slice(pos, pos + 2)) || [])[1];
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
        const text = this.isLiteral ? normalized : normalized.replace(/(\d)\s*°/g, '$1'); // « 48.8584° N » ou « 48.8584 N »
        if (/(?:^|\P{L})[NSEWO]\s*[-+]?\.?\d|\d\s*[NSEWO](?!\p{L})/iu.test(text)) return true;
        if (/(?:^|\P{L})(?:nord|north|sud|south|est|east|ouest|west)\s*[-+]?\.?\d|\d\s*(?:nord|north|sud|south|est|east|ouest|west)(?!\p{L})/iu.test(text)) return true;
        if (/\d\s*['"]/.test(normalized)) return true;
        if (this.isLiteral) return this.hasSeveralPairs(normalized);
        // « Paris-48.8584, 2.2945 », « Sydney--33.8568, 151.2153 », « Lat–34.6037, Long–58.3816 », « Sydney (Opera)–33.8568, 151.2153 » :
        // rien ne dit si le tiret signe ou sépare.
        if (/(?:^|[^\p{L}])(?!(?:lat|latitude|lng|lon|long|longitude|[xy])-)\p{L}+(?:[-\u2013]|--)\d{1,3}[.,]\d|[^\d\s]\u2013\d{1,3}[.,]\d+ ?°?[,;/| ]{1,3}[-\u2013\u2014]?\d/iu.test(normalized)) return true;
        // « Obelisco - 34.6037, - 58.3816 », « 40.4168 − 3.7038 » avec le vrai signe moins, « GPS --48.8584, 2.2945 » : pas davantage.
        if (/[-\u2013\u2014] \d+(?:[.,]\d+)? ?°? ?[,;/|] ?[-\u2013\u2014] \d|\u2212 ?\d|(?:^|[^\d°'"\s-] ?)--\d{1,3}[.,]\d/.test(normalized)) return true;
        return this.hasSeveralPairs(normalized) || this.isNumbersInText(normalized);
    }

    /**
     * Deux nombres dans un texte ne font pas toujours un point : « Ruta 8 Km 17.500, Montevideo », « Bureau 4.12, 8 rue de Paris »,
     * « 33.8568 sør, 151.2153 øst » (directions d'une langue non lue). Un mot inconnu entre deux décimaux, ou n'importe où
     * quand l'un des nombres est entier : ce texte n'est pas une paire de coordonnées.
     */
    isNumbersInText(normalized) {
        const numbers = [...normalized.matchAll(/\d+(?:[.,]\d+)?/g)];
        if (numbers.length !== 2) return false;
        const [first, second] = numbers;
        const between = normalized.slice(first.index + first[0].length, second.index);
        if (/(?:^|\P{L})(?:[NSEWO]|nord|north|sud|south|est|east|ouest|west)(?!\p{L})/iu.test(between)) return true;
        if (/lat(?:itude)?(?!\p{L})/iu.test(normalized) && /l(?:ng|on(?:g(?:itude)?)?)(?!\p{L})/iu.test(normalized)) return false;
        const text = numbers.every(n => /[.,]/.test(n[0])) ? between : normalized;
        const known = /^(?:gps|coord\p{L}*|pos(?:ition)?|loc(?:ation)?|et|and|und|ve|dan|en|de|of)$/iu;
        return /\p{L}{2}|#/u.test(text.replace(/\p{L}+/gu, word => (known.test(word) ? '' : word)));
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
        // Un nombre décimal seul ("48.8583", "-48.8583", "Lat 48.8583") est aussi une moitié de coordonnée.
        if (/^(?:(?:lat(?:itude)?|lng|lon(?:g(?:itude)?)?|[xy])[\s:=]+)?[+-]?\d{1,3}(?:\.\d+\s?°?|,\d+\s?°|\s?°)$/i.test(normalized.trim())) {
            return { success: false, error: 'incompleteCoordinate', blocking: true, type: 'incomplete', original };
        }
        // Des degrés entiers puis des minutes, sans second axe : « 48°51 », « -33°51.5 », « 48°51'30 », « 48:51 »,
        // « 41 24.2028 » (écriture de Google Maps). Lu en décimal, « 48°51 » donnait le point 48, 51.
        if (/^[+-]?\d{1,3}\s?°\s?[0-5]?\d(?:\.\d+)?(?:\s?['\s]\s?(?:[0-5]?\d(?:\.\d+)?\s?"?)?)?$/.test(compact)
            || /^[+-]?\d{1,3}(?:\s[0-5]?\d\.\d+|:[0-5]?\d(?:\.\d+)?)$/.test(compact)) {
            return { success: false, error: 'incompleteCoordinate', blocking: true, type: 'incomplete', original };
        }
        const m = normalized.match(pattern);
        if (!m || !m[1] === !m[4]) return null;
        const groups = 1 + (m[3].match(/\d+(?:\.\d+)?/g) || []).length;
        if (groups < 2 && !/[.°]/.test(compact)) return null;

        return { success: false, error: 'incompleteCoordinate', blocking: true, type: 'incomplete', original };
    }

    /**
     * Axes nommés, dans l'ordre écrit : "lat: 48.8584, lng: 2.2945", "Longitude 2,2945 Latitude 48,8584", "X=2.2945 Y=48.8584",
     * "Long/Lat : 2.2945, 48.8584". GeoJSON, WKT et KML écrivent toujours la longitude en premier.
     */
    detectDecimalExplicit(normalized, original) {
        for (const { latFirst, pattern } of this.namedAxes()) {
            const m = normalized.match(pattern);
            // « X 12 Y 34 » : deux entiers et deux lettres ne font pas un point
            if (!m || (!/lat|coord|POINT/i.test(m[0]) && this.isHalfReadIntegerPair([m[1], m[3]], normalized))) continue;
            const before = normalized.slice(0, m.index + 1), after = normalized.slice(m.index + m[0].length);
            if (!this.isLiteral && !m[4] && /^[/:h]\d/.test(after)) continue; // « long 24/12/2026 »
            if (!this.isLiteral && !m[2] && !/^-/.test(m[3]) && (latFirst ? /^[WO]/i : /^S/i).test(m[4] || '') && this.isOtherWord(m[4], after, original)) continue;
            if (!this.isLiteral && !m[4] && !/^[^\p{L}]*\p{L}+\.?["']? ?[:=]/u.test(m[0]) && this.isNameLast(before, [m[1], m[3]], after)) continue;
            // Une direction ne signe que son axe : « longitude : 2.2945 sud de Paris »
            const [first, second] = [[m[1], m[2]], [m[3], m[4]]].map(([value, dir], i) => {
                const number = parseFloat(value.replace(',', '.')), isLat = latFirst === !i;
                return (this.isLiteral ? /^[SWO]/iu : isLat ? /^S/iu : /^[WO]/iu).test(dir || '') ? -Math.abs(number) : number;
            });
            const point = latFirst ? { lat: first, lng: second } : { lat: second, lng: first };
            if (this.isValidCoordinate(point.lat, point.lng)) {
                return { success: true, ...point, type: 'decimal_explicit', confidence: 7, original };
            }
        }
        return null;
    }

    /** « 48.8584 lat 2.2945 long 35.5 m », « … long 24/12/2026 », « 40.42 lat -3.70 long, 12 bis » : chaque nombre précède son nom,
     *  le dernier est une altitude, une date ou un numéro. */
    isNameLast(before, [first, second], after) {
        const lead = /(?:^|[^\d.,/-])-?\d{1,3}[.,](\d{1,20}) ?°? ?$/.exec(before), digits = value => (value.split(/[.,]/)[1] || '').length;
        const isUnit = (lead || /° ?$/.test(before)) && /^(?:[/:h]\d| ?(?:k?m|ft|feet)(?!\p{L}| ?[:=]? ?\d))/u.test(after);
        return isUnit || Boolean(lead) && Math.abs(lead[1].length - digits(first)) <= Math.abs(digits(second) - digits(first));
    }

    /** Si un seul axe porte une direction, rien ne dit que c'en est une : « lon: 2.2945 o sea aquí » (« ou »), « lon: 36.82 W 4 » (une route),
     *  « lon: 13.4050 West Side », « 2.2945 ouest de Paris » (un lieu). Une lettre seule devant un nom propre en est une : « lon: 3.7038 W Madrid ». */
    isOtherWord(direction, after, original) {
        if (GeoCodecs.isOfPlace(after) || /^ \d{1,3}(?![\d.,]| ?\p{L})/u.test(after) || (/^[os]$/.test(direction) && /^(?:\.? \p{Ll}|\. )/u.test(after))) return true; // « s. Plan »
        return /^\.? \p{Lu}\p{L}/u.test(after) && !/\d\s?°?\s?[WOS]\s{1,3}\p{Lu}/iu.test(original);
    }

    /** Les écritures à axes nommés : deux libellés avec leur nombre, un en-tête « long/lat », puis GeoJSON, WKT et KML. */
    namedAxes() {
        const n = `(-?\\d+(?:[.,]\\d+)?)\\s*°?\\s*((?:[NSEWO]|nord|north|sud|south|est|east|ouest|west)(?!\\p{L}${this.isLiteral ? '' : '|\\d'}))?`;
        const is = '\\.?["\']?[:\\s=]*["\']?', start = '(?:^|[^\\p{L}\\d])';
        const sep = `["\']?(?:[,;/&|\\s]+${this.isLiteral ? '' : '|\\s?[-\\u2013\\u2014]\\s'})["\']?`;
        const lat = '(?:lat(?:itude)?|y)', lng = '(?:lng|lon(?:g(?:itude)?)?|x)', data = '(-?\\d+(?:\\.\\d+)?)()';
        return [
            [true, `${start}${lat}${is}${n}${sep}${lng}${is}${n}`, 'iu'],
            [false, `${start}${lng}${is}${n}${sep}${lat}${is}${n}`, 'iu'],
            [false, `${start}${lng}\\.?[\\s,;/-]+${lat}${is}${n}${sep}${n}`, 'iu'],
            // Noms écrits après les nombres : « 2.2945 long, 48.8584 lat ». « 24.12.2026 long 55.4507 » : « 12.2026 » n'est pas un nombre.
            ...(this.isLiteral ? [] : [[false, `(?:^|[^\\p{L}\\d.,])${n}\\s*lon(?:g(?:itude)?)?\\.?${sep}${n}\\s*lat(?:itude)?(?!\\p{L}| ?[:=]? ?[-+]?\\d)`, 'iu']]),
            // Casse et séparateur exacts : « point de rendez-vous (48.8584, 2.2945) » n'est pas du WKT
            [false, `(?:"coordinates"\\s*:\\s*\\[|<coordinates>)\\s*${data}\\s*,\\s*${data}`, 'u'],
            [false, `(?:^|[^\\p{L}])POINT\\s*Z?\\s*\\(\\s*${data}\\s+${data}`, 'u']
        ].map(([latFirst, text, flags]) => ({ latFirst, pattern: new RegExp(text, flags) }));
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
     * Un vrai point écrit en décimal ("Tour Eiffel 48.8584, 2.2945") garde au moins une décimale ;
     * le point ordinal de "1. Mai Straße 12" n'en est pas une.
     */
    isHalfReadIntegerPair(parts, normalized) {
        return !parts.some(p => /[.,]\d/.test(p)) && /\p{L}/u.test(normalized);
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
        // Une adresse web ou un courriel, seul, n'est pas un lieu : ne pas l'envoyer au géocodeur.
        if (/^(?:[a-z][\w+.-]*:\/|mailto:|tel:|www\.|\/\/|(?:[\w-]+\.)+[a-z]{2,}[/?#]|[^\s@]+@[\w-]+\.)\S*$/i.test(original.trim())) {
            return { success: false, error: 'invalidLink', type: null, original };
        }
        // Des chiffres et des lettres collées, sans aucun mot ("CC 12 34", "N48 51;;;;x", "8FW4V75V+CCCCCCA") :
        // ni coordonnée lisible ni adresse, donc une erreur plutôt qu'un envoi au géocodeur.
        // Un token collé autour d'un « + » n'est pas un mot (Plus Code mal formé).
        // Certaines écritures n'espacent pas les mots (« 芝公園4丁目2-8 ») : deux idéogrammes suffisent.
        const sansCodes = normalized.split(' ').filter(t => !/[\p{L}\d]\+[\p{L}\d]/u.test(t)).join(' ');
        const hasWord = /(?:^|[^\p{L}\d])\p{L}{3,}(?![\p{L}\d])|\p{Lo}\p{M}*\p{Lo}/u.test(sansCodes);
        const isPostalCode = /^(?:[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}|[A-Z]\d[A-Z] \d[A-Z]\d)$/i.test(normalized);
        // Des mètres Lambert (« Lambert 93 X 652709 Y 6862305 ») ne sont ni un point lisible ici ni une adresse.
        // Deux nombres longs : « 10 Lambert Road, 380009 Ahmedabad » reste une adresse.
        const isLambert = /lambert/i.test(normalized) && normalized.match(/\d{6,}/g)?.length > 1;
        // Une adresse ne dépasse jamais 500 caractères : au-delà, rien ne part vers la recherche.
        if (original.length > 500 || isLambert || (/\d\D+\d/.test(normalized) && !hasWord && !isPostalCode)) {
            return { success: false, error: 'NO_PATTERN_MATCH', type: null, original };
        }
        // Deux paires de nombres à décimale hors lien ("entre 48.1234, 2.1234 et 47.1234, 1.1234") : deux points dans
        // une même saisie, on ne choisit pas à la place de l'utilisateur.
        if (!/:\/\//.test(normalized) && this.hasSeveralPairs(normalized)) {
            return { success: false, error: 'NO_PATTERN_MATCH', type: null, original };
        }
        // Des mots et au moins 3 caractères, ou un nom de deux lettres (Eu, 東京)
        if ((normalized.length >= 3 && /\p{L}/u.test(normalized)) || /^\p{L}{2}$/u.test(normalized)) {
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
        // 60 tout rond vient de nos propres formats (59,999… arrondi) ; au-delà, la saisie est fausse.
        if (minutes > 60 || seconds > 60 || (minutes === 60 && seconds !== 0)) return NaN;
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
