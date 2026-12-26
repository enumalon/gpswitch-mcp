# Vendored conversion engine

These four files are the conversion engine of the GPSwitch website (version 6.1.12), copied byte for byte from the production site on 2026-12-26. Only the file extension changed (`.js` to `.cjs`) so that Node loads them as CommonJS modules.

| File | Copied from | sha256 |
|---|---|---|
| detector.cjs | https://gpswitch.app/js/core/detector.js?v=622 | 7bd0a01e606130bbf611b4d7fa15dd067950fb40da41116f661114edf9307ef8 |
| converter.cjs | https://gpswitch.app/js/core/converter.js?v=618 | d491c9e8b6e8cf068b34ab03f713aada79b6069664703577d455fee097575352 |
| geo-codecs.cjs | https://gpswitch.app/js/core/geo-codecs.js?v=622 | b8c0b1f307d3b5af8edc99d87a341e334c924ae7368452c97a07afaa2ce5f1a7 |
| geo-errors.cjs | https://gpswitch.app/js/core/geo-errors.js?v=618 | c56f0afbfba520d8f5902e0db1e5ca1ddf511f437a5921fd36fae7f47e1abccf |

When this package gives a position, it is the one the website gives for the same text, once double and no-break spaces are made single and accents joined to their letters. It refuses more: it does not look up a street address or a place name online, and it does not know the language of the page, which decides a few letters (`O` is east in German, west in Spanish). To update, copy the new production files and run `npm test`.
