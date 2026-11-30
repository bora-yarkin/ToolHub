# Vendored dependencies

| Component | Source | License |
| --- | --- | --- |
| PDF.js 6.2.108 browser build | Mozilla PDF.js distribution mirrored in conradhunter/pdf-viewer, vendor/pdfjs | Apache-2.0 |
| pdf-lib browser build | Hopding/pdf-lib distribution mirrored in conradhunter/pdf-viewer, vendor/pdf-lib | MIT |
| Project Nayuki QR Code generator 1.8.0 | [Pinned TypeScript source](https://github.com/nayuki/QR-Code-generator/blob/720f62bddb7226106071d4728c292cb1df519ceb/typescript-javascript/qrcodegen.ts), compiled to ES2022 with TypeScript 5.9.3 and exported as a browser module | MIT |
| JSZip | Stuk/jszip, dist/jszip.min.js | MIT or GPL-3.0 |
| pdf-lib-encrypt 1.0.3 | bodnar777/pdf-lib-encrypt, src/index.js | MIT |
| Noto Sans | notofonts/noto-fonts, hinted/ttf/NotoSans | SIL Open Font License 1.1 |
| Liberation Sans | [Liberation Fonts](https://github.com/liberationfonts/liberation-fonts), unmodified copies from the bundled LibreOffice distribution | SIL Open Font License 1.1 |
| Tesseract.js Core 7.0.0 | naptha/tesseract.js-core, tesseract-core.wasm.js | Apache-2.0 |
| Tesseract German, French, Portuguese models | naptha/tessdata, gh-pages branch, 4.0.0_fast | Apache-2.0 |
| ONLYOFFICE browser editors 9.3 and x2t WebAssembly | [OnlyofficePersonal pinned build](https://github.com/fernfei/OnlyofficePersonal/tree/7583158067fb0c9bdb312cbdc76d4f9fa32ef6c9), installed by `scripts/install_office.py`. Source projects include [sdkjs](https://github.com/ONLYOFFICE/sdkjs), [web-apps](https://github.com/ONLYOFFICE/web-apps), and [core](https://github.com/ONLYOFFICE/core). | AGPL-3.0. ONLYOFFICE GUI artwork and documentation carry upstream CC BY-SA 4.0 notices. |
| Office templates and presentation themes | The blank DOCX and PowerPoint theme inputs are from the pinned browser build. `scripts/office-themes.zip` contains browser-compiled versions of the supplied PowerPoint themes. The blank XLSX and PPTX were generated with openpyxl and python-pptx. | Upstream ONLYOFFICE notices apply to the bundled templates and themes. |
| Office spellcheck dictionaries | English, German and Turkish dictionaries from the [ONLYOFFICE dictionary repository](https://github.com/ONLYOFFICE/dictionaries/tree/d3223bbb777883db66ac3cd249f71c6ebdc992c7). | Each dictionary's license is included in `scripts/office-dictionaries.zip`. |

License notices are included in site/vendor. The embedded Tesseract build includes its WebAssembly payload. These assets are served from the same origin as the editor.
