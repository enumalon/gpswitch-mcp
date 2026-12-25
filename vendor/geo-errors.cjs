/**
 * GPSwitch : messages d'erreur des entrées structurées (Plus Code, UTM, MGRS, coordonnée incomplète)
 * et des liens de carte sans lieu. Langues sans entrée : repli sur l'anglais.
 * @version 1.1.0
 */

const GeoErrors = {
    messages: {
        fr: {
            NO_PATTERN_MATCH: 'Format non reconnu : collez une latitude et une longitude (ex. 48.8584, 2.2945) ou un lien de carte.',
            shortPlusCode: 'Code court : saisissez le code complet, 8 caractères avant le « + » (ex. 8FW4V75V+9Q).',
            invalidPlusCode: 'Plus Code invalide : vérifiez les caractères (23456789CFGHJMPQRVWX).',
            invalidUtm: 'UTM invalide : vérifiez la zone (1 à 60), la bande de latitude, l\'Est et le Nord.',
            invalidMgrs: 'MGRS invalide : vérifiez la zone, la bande, le carré de 100 km et les chiffres.',
            incompleteCoordinate: 'Coordonnée incomplète : indiquez la latitude et la longitude (ex. N48 51.5 E2 17.67).',
            mapList: 'Ce lien ouvre une liste ou une carte partagée, pas un lieu précis. Ouvrez-le, choisissez un lieu, puis copiez son lien.',
            noPosition: 'Ce lien ne donne pas la position du lieu. Ouvrez-le dans votre application de cartes, choisissez le lieu, puis copiez son lien.'
        },
        en: {
            NO_PATTERN_MATCH: 'Format not recognised: paste a latitude and a longitude (e.g. 48.8584, 2.2945) or a map link.',
            shortPlusCode: 'Short code: enter the full code, 8 characters before the "+" (e.g. 8FW4V75V+9Q).',
            invalidPlusCode: 'Invalid Plus Code: check the characters (23456789CFGHJMPQRVWX).',
            invalidUtm: 'Invalid UTM: check the zone (1 to 60), the latitude band, the easting and the northing.',
            invalidMgrs: 'Invalid MGRS: check the zone, the band, the 100 km square and the digits.',
            incompleteCoordinate: 'Incomplete coordinate: enter both latitude and longitude (e.g. N48 51.5 E2 17.67).',
            mapList: 'This link opens a list or a shared map, not a single place. Open it, choose a place, then copy its link.',
            noPosition: 'This link does not give the place\'s position. Open it in your maps app, choose the place, then copy its link.'
        },
        es: {
            NO_PATTERN_MATCH: 'Formato no reconocido: pegue una latitud y una longitud (p. ej. 48.8584, 2.2945) o un enlace de mapa.',
            shortPlusCode: 'Código corto: introduzca el código completo, 8 caracteres antes del "+" (p. ej. 8FW4V75V+9Q).',
            invalidPlusCode: 'Plus Code no válido: revise los caracteres (23456789CFGHJMPQRVWX).',
            invalidUtm: 'UTM no válido: revise la zona (1 a 60), la banda de latitud, el Este y el Norte.',
            invalidMgrs: 'MGRS no válido: revise la zona, la banda, el cuadrado de 100 km y los dígitos.',
            incompleteCoordinate: 'Coordenada incompleta: indique la latitud y la longitud (p. ej. N48 51.5 E2 17.67).',
            mapList: 'Este enlace abre una lista o un mapa compartido, no un lugar concreto. Ábralo, elija un lugar y copie su enlace.',
            noPosition: 'Este enlace no indica la posición del lugar. Ábralo en su aplicación de mapas, elija el lugar y copie su enlace.'
        },
        de: {
            NO_PATTERN_MATCH: 'Format nicht erkannt: Breite und Länge einfügen (z. B. 48.8584, 2.2945) oder einen Kartenlink.',
            shortPlusCode: 'Kurzcode: Geben Sie den vollständigen Code ein, 8 Zeichen vor dem "+" (z. B. 8FW4V75V+9Q).',
            invalidPlusCode: 'Ungültiger Plus Code: Zeichen prüfen (23456789CFGHJMPQRVWX).',
            invalidUtm: 'Ungültiges UTM: Zone (1 bis 60), Breitenband, Ost- und Nordwert prüfen.',
            invalidMgrs: 'Ungültiges MGRS: Zone, Band, 100-km-Quadrat und Ziffern prüfen.',
            incompleteCoordinate: 'Unvollständige Koordinate: Breite und Länge angeben (z. B. N48 51.5 E2 17.67).',
            mapList: 'Dieser Link öffnet eine Liste oder eine geteilte Karte, keinen einzelnen Ort. Öffnen Sie ihn, wählen Sie einen Ort und kopieren Sie dessen Link.',
            noPosition: 'Dieser Link enthält keine Position des Ortes. Öffnen Sie ihn in Ihrer Karten-App, wählen Sie den Ort und kopieren Sie dessen Link.'
        },
        it: {
            NO_PATTERN_MATCH: 'Formato non riconosciuto: incolli latitudine e longitudine (es. 48.8584, 2.2945) o un link di mappa.',
            shortPlusCode: 'Codice breve: inserisca il codice completo, 8 caratteri prima del "+" (es. 8FW4V75V+9Q).',
            invalidPlusCode: 'Plus Code non valido: controlli i caratteri (23456789CFGHJMPQRVWX).',
            invalidUtm: 'UTM non valido: controlli la zona (da 1 a 60), la fascia di latitudine, Est e Nord.',
            invalidMgrs: 'MGRS non valido: controlli zona, fascia, quadrato di 100 km e cifre.',
            incompleteCoordinate: 'Coordinata incompleta: indichi latitudine e longitudine (es. N48 51.5 E2 17.67).',
            mapList: 'Questo link apre un elenco o una mappa condivisa, non un luogo preciso. Lo apra, scelga un luogo e copi il suo link.',
            noPosition: 'Questo link non indica la posizione del luogo. Lo apra nell\'app di mappe, scelga il luogo e copi il suo link.'
        },
        pt: {
            NO_PATTERN_MATCH: 'Formato não reconhecido: cole uma latitude e uma longitude (ex. 48.8584, 2.2945) ou um link de mapa.',
            shortPlusCode: 'Código curto: introduza o código completo, 8 caracteres antes do "+" (ex. 8FW4V75V+9Q).',
            invalidPlusCode: 'Plus Code inválido: verifique os caracteres (23456789CFGHJMPQRVWX).',
            invalidUtm: 'UTM inválido: verifique a zona (1 a 60), a faixa de latitude, o Este e o Norte.',
            invalidMgrs: 'MGRS inválido: verifique a zona, a faixa, o quadrado de 100 km e os dígitos.',
            incompleteCoordinate: 'Coordenada incompleta: indique a latitude e a longitude (ex. N48 51.5 E2 17.67).',
            mapList: 'Este link abre uma lista ou um mapa partilhado, não um local específico. Abra-o, escolha um local e copie o respetivo link.',
            noPosition: 'Este link não indica a posição do local. Abra-o na sua aplicação de mapas, escolha o local e copie o respetivo link.'
        },
        pl: {
            NO_PATTERN_MATCH: 'Nierozpoznany format: wklej szerokość i długość geograficzną (np. 48.8584, 2.2945) lub link do mapy.',
            shortPlusCode: 'Kod skrócony: wpisz pełny kod, 8 znaków przed "+" (np. 8FW4V75V+9Q).',
            invalidPlusCode: 'Nieprawidłowy Plus Code: sprawdź znaki (23456789CFGHJMPQRVWX).',
            invalidUtm: 'Nieprawidłowy UTM: sprawdź strefę (1 do 60), pas szerokości, wartość Easting i Northing.',
            invalidMgrs: 'Nieprawidłowy MGRS: sprawdź strefę, pas, kwadrat 100 km i cyfry.',
            incompleteCoordinate: 'Niepełna współrzędna: podaj szerokość i długość geograficzną (np. N48 51.5 E2 17.67).',
            mapList: 'Ten link otwiera listę lub udostępnioną mapę, a nie konkretne miejsce. Otwórz go, wybierz miejsce i skopiuj jego link.',
            noPosition: 'Ten link nie zawiera położenia miejsca. Otwórz go w aplikacji z mapami, wybierz miejsce i skopiuj jego link.'
        },
        tr: {
            NO_PATTERN_MATCH: 'Biçim tanınmadı: bir enlem ve boylam (örn. 48.8584, 2.2945) ya da bir harita bağlantısı yapıştırın.',
            shortPlusCode: 'Kısa kod: tam kodu girin, "+" işaretinden önce 8 karakter (örn. 8FW4V75V+9Q).',
            invalidPlusCode: 'Geçersiz Plus Code: karakterleri kontrol edin (23456789CFGHJMPQRVWX).',
            invalidUtm: 'Geçersiz UTM: bölgeyi (1 ile 60), enlem bandını, Doğu ve Kuzey değerlerini kontrol edin.',
            invalidMgrs: 'Geçersiz MGRS: bölgeyi, bandı, 100 km karesini ve rakamları kontrol edin.',
            incompleteCoordinate: 'Eksik koordinat: enlem ve boylamı birlikte girin (örn. N48 51.5 E2 17.67).',
            mapList: 'Bu bağlantı tek bir yeri değil, bir listeyi veya paylaşılan bir haritayı açıyor. Bağlantıyı açın, bir yer seçin ve o yerin bağlantısını kopyalayın.',
            noPosition: 'Bu bağlantı yerin konumunu içermiyor. Bağlantıyı harita uygulamanızda açın, yeri seçin ve o yerin bağlantısını kopyalayın.'
        },
        ar: {
            NO_PATTERN_MATCH: 'صيغة غير معروفة: الصق خط العرض وخط الطول (مثال 48.8584, 2.2945) أو رابط خريطة.',
            shortPlusCode: 'رمز مختصر: أدخل الرمز الكامل، 8 أحرف قبل "+" (مثال 8FW4V75V+9Q).',
            invalidPlusCode: 'Plus Code غير صالح: تحقق من الأحرف (23456789CFGHJMPQRVWX).',
            invalidUtm: 'UTM غير صالح: تحقق من المنطقة (1 إلى 60) وشريط خط العرض والإحداثي الشرقي والشمالي.',
            invalidMgrs: 'MGRS غير صالح: تحقق من المنطقة والشريط ومربع 100 كم والأرقام.',
            incompleteCoordinate: 'إحداثية غير مكتملة: أدخل خط العرض وخط الطول (مثال N48 51.5 E2 17.67).',
            mapList: 'يفتح هذا الرابط قائمة أو خريطة مشتركة، وليس مكانًا محددًا. افتحه، واختر مكانًا، ثم انسخ رابطه.',
            noPosition: 'لا يحدد هذا الرابط موقع المكان. افتحه في تطبيق الخرائط، واختر المكان، ثم انسخ رابطه.'
        }
    },

    /** Message traduit pour un code d'erreur, ou null si le code n'est pas géré ici. */
    message(code, lang) {
        const table = this.messages[lang] || this.messages.en;
        return table[code] || this.messages.en[code] || null;
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = GeoErrors;
} else {
    window.GeoErrors = GeoErrors;
}
