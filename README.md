# ToolHub

A local-first workspace for PDF and image work. The editor runs in the browser. The Python server serves static HTML, CSS, JavaScript, fonts, and processing engines.

## Run

From this directory:

```sh
python3 scripts/install_office.py
python3 server.py
```

Open [http://127.0.0.1:8765/](http://127.0.0.1:8765/). A recent browser is required. If the chosen port is already in use, pass --port followed by a free port. Office conversion and password protection need a secure browser context, such as localhost or HTTPS.

The first command installs the pinned ONLYOFFICE 9.3 WebAssembly browser build. The download is about 680 MiB. Python serves the unpacked files as static assets. The browser loads the required editor and conversion assets when a file is opened or converted. Standard PDF and image tools run independently of the Office runtime. For other static hosts, see the headers and allowed editor query parameters in `server.py`.

On localhost or HTTPS, ToolHub caches the app for offline use. Open each type of Office editor online once to cache its assets as well. The first Office session also caches common font families. You can install ToolHub from the browser’s app or Add to Dock menu where available. The offline cache contains application assets only. Reopen your local documents after reloading or relaunching ToolHub.

## Workspace

- Use **New** to start a Word document, Excel workbook, PowerPoint presentation, or blank PDF.
- Drop files anywhere in the editor or use **Add files**. Ctrl/Cmd-click toggles individual items. Shift-click selects a range.
- Drag file rows, page thumbnails, and merge rows. Alt plus either bracket moves the focused row with the keyboard. Right-click or use the hover menu for file or page actions.
- PDFs scroll continuously. The page list jumps to a page, and ToolHub renders pages and thumbnails as they come into view.
- **Edit** includes PDF text formatting, movable text boxes, dividers, page numbering, search, and redaction. **Open in Office** opens the original PDF in the native ONLYOFFICE PDF editor. Choose **Editing** in its top-right mode menu for text, shapes, page editing, and forms.
- Select an Office file for a read-only preview. Use **Open in Office** from its context menu to edit a document, spreadsheet, or presentation in ONLYOFFICE. **Save and close** returns the updated file to the workspace.
- **Pages** covers merge, source bookmarks, split, extract, rotate, duplicate, and delete.
- **Convert** accepts DOCX, XLSX, PPTX, ODT, ODS, ODP, DOC, XLS, PPT, RTF, CSV, HTML, Markdown, text, and browser-decodable images. PDF exports support TXT, HTML, Markdown, DOCX, XLSX, PPTX, PNG, JPEG, and WebP. Batch exports become ZIP files.
- **Review** supports text search, phrase or region redaction, and OCR. German, French, and Portuguese OCR models ship with the project. Use **Add language model** to open a local Tesseract traineddata file for English, Turkish, or another language.
- **Export** has compression and password protection. Same-format exports default to the exact source filename. Duplicate entries in one ZIP get numeric suffixes.
- **Image** has resize, fit with padding or cropping, grid composition, and tile splitting with an option to preserve remainder pixels.

All workspace state lives in the browser tab. The server disables access logging and accepts no file uploads. Exports are written only by the browser's download action. Reloading starts a fresh workspace.

## Current limits

- Supported Office files use the browser edition of ONLYOFFICE for editing, preview and PDF export. The editor bundles fonts. **Use installed fonts** can select system fonts on supported browsers. **Add custom fonts** loads optional fonts into the current tab. The editor opens a single-user session. PDF-to-XLSX export reconstructs rows and columns from extracted text. PDF-to-PPTX export uses one page image per slide.
- PDF text editing works on detected text runs. Rebuilt pages use a raster image with a searchable text layer. Redaction covers each overlapping text run or marked region and removes it from the searchable layer. Merging and simple page operations usually copy source PDF pages directly.
- Some encrypted PDF variants can be read by the viewer but require rebuilding pages to unlock them. Balanced and Smaller compression also rebuild pages, so interactive PDF elements can be flattened.
- Supported image input and output codecs depend on the browser. Large jobs are limited by browser memory.

## QA

Production has no Node or Python package dependencies. Development checks use Node where indicated.

- python3 tests/server.py checks static routes, security headers, and upload rejection.
- node tests/core.mjs exercises real PDF reading/writing, filename preservation, page ordering, geometry, bookmarks, Unicode, Office exports, and PDF encryption.
- Set TOOLHUB_FIXTURE_PYTHON to a Python with PyMuPDF, Pillow, python-docx, and openpyxl to check generated documents with independent readers. node tests/redaction.mjs additionally uses the native raster test bridge to inspect redacted pixels and extracted text.
- node tests/ocr.cjs tests/fixtures/ocr-deu.png runs the vendored OCR engine and model against a real image.
- node tests/browser.cjs runs end-to-end checks with Playwright and Chromium. Set TOOLHUB_TEST_URL to test a running instance. In a restricted macOS test environment, TOOLHUB_BROWSER_SINGLE_PROCESS=1 runs headless Chromium in one process. Set TOOLHUB_BROWSER_CHANNEL=chrome to use an installed Google Chrome.

See THIRD_PARTY.md for vendored software and licenses.
