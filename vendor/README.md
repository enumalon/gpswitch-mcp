# Vendored conversion engine

These four files are the conversion engine of the GPSwitch website, copied byte for byte from the production site on 2026-12-10. Only the file extension changed (`.js` to `.cjs`) so that Node loads them as CommonJS modules.

| File | Served at | sha256 |
|---|---|---|
| detector.cjs | https://gpswitch.app/js/core/detector.js?v=613 | aa281d691fcd7dcbd953696246c995d638d361d9d1bc188ebf07a677aa147283 |
| converter.cjs | https://gpswitch.app/js/core/converter.js?v=537 | 3cfbc99cae37467b22ab04cbc42888427eb551bb262628f042756160e14a55da |
| geo-codecs.cjs | https://gpswitch.app/js/core/geo-codecs.js?v=537 | 24dc33de1e32a9fba73a5d08b4bebb0f093cb8e74c6ec8137c269109f518c229 |
| geo-errors.cjs | https://gpswitch.app/js/core/geo-errors.js?v=537 | d7f5afc30a5dc15a4bb009cc955e00180a2d52ee48201928eff111f171fd093d |

The website and this package therefore give the same answer for the same input. To update, copy the new production files and run `npm test`.
