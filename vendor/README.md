# Vendored conversion engine

These four files are the conversion engine of the GPSwitch website (version 6.1.9), copied byte for byte from the production site on 2026-12-25. Only the file extension changed (`.js` to `.cjs`) so that Node loads them as CommonJS modules. The website was updated later the same day: `detector.js` and `geo-codecs.js` now have other fingerprints there.

| File | Copied from | sha256 |
|---|---|---|
| detector.cjs | https://gpswitch.app/js/core/detector.js?v=619 | 2b18689a25033cadd805e212b3716926032655a3ee7d9380664fb16588441238 |
| converter.cjs | https://gpswitch.app/js/core/converter.js?v=618 | d491c9e8b6e8cf068b34ab03f713aada79b6069664703577d455fee097575352 |
| geo-codecs.cjs | https://gpswitch.app/js/core/geo-codecs.js?v=619 | b6492edf9a64930856a9dcc639f2c2ee050562200532cd0c37fd982566f6df80 |
| geo-errors.cjs | https://gpswitch.app/js/core/geo-errors.js?v=618 | c56f0afbfba520d8f5902e0db1e5ca1ddf511f437a5921fd36fae7f47e1abccf |

When this package gives a position, it is the one version 6.1.9 of the website gave for the same text. The website now opens the marker of an OpenStreetMap, Bing Maps, HERE or Yandex Maps link; this package still reads the centre of the map. It refuses more: it does not look up a street address or a place name online, and it does not know the language of the page, which decides a few letters (`O` is east in German, west in Spanish). To update, copy the new production files and run `npm test`.
