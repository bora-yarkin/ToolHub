# ToolHub handoff

## Resume the pending push

GitHub rejected the push because `bora-yarkin/ToolHub` is archived. The commit is in `.handoff/ToolHub-main.bundle` in the original checkout. Import it from the project directory in a local session with Git write access.

```sh
git bundle verify .handoff/ToolHub-main.bundle
git fetch .handoff/ToolHub-main.bundle refs/heads/main:refs/heads/toolhub-handoff
git reset --mixed toolhub-handoff
git status --short --branch
```

The mixed reset advances the checked-out local `main` and preserves the workspace files. Once the owner unarchives `origin`, run `git push origin main`. A push to a replacement remote requires its destination to be chosen first.

## Run locally

```sh
python3 scripts/install_office.py
python3 server.py
```

Open [ToolHub](http://127.0.0.1:8765/). The installer fetches the pinned ONLYOFFICE build, verifies its checksum, and installs it under the ignored `site/vendor/onlyoffice-9.3/` directory. The download is about 680 MiB. The first run requires that download. Production uses Python to serve static assets and runs document processing in the browser. Node and Playwright are development dependencies.

## Product and code

- `site/js/app.mjs` manages the workspace, continuous previews, file actions, and conversion.
- `site/js/office-editor.mjs` manages Office sessions and the save-back dialog. `site/js/office-editor-engine.js` bridges ToolHub to the native ONLYOFFICE editors for Word, spreadsheets, presentations, and PDFs. `site/js/office-render.mjs` uses the same bridge for PDF preview and conversion.
- `site/sw.js` caches application assets and Office resources for offline use. Open each editor online once before using it offline. Documents and edits live in tab memory. Reloading clears the workspace, and the server accepts no uploads.
- `archived/` contains the previous Flask application. The active application starts from `server.py`.

## Latest fixes and verification

- XLSX-to-PDF export now invokes ONLYOFFICE's workbook PDF renderer directly. The previous path threw while constructing a print settings dialog in the hidden editor. A two-sheet workbook exported both visible sheets.
- Word preview and PDF conversion now wait for page layout to finish. If a scheduled layout callback stalls, the bridge advances ONLYOFFICE's existing layout loop in batches. Preview shows page counts and offers **Cancel preview** and **Retry preview**.
- The original 256-page DOCX from the report exported in Chromium with and without deliberately delayed layout timers. The PDFs matched in page count, geometry, extracted text, and text placement. The test document and exported copies are outside the repository.
- Chromium end-to-end checks passed, including the delayed Word layout regression, cancel and retry, XLSX export, native Office editing, and offline preview and conversion. Automated WebKit could not launch in the restricted local environment, so verify in the affected browser if the report persists.

## QA commands

```sh
python3 tests/server.py
node tests/core.mjs
node tests/browser.cjs
```

The browser suite expects Playwright with Chromium installed. Set `TOOLHUB_TEST_URL=http://127.0.0.1:8765` to test a running instance. Use `TOOLHUB_BROWSER_SINGLE_PROCESS=1` if multiprocess Chromium cannot launch in the local test environment. Set `TOOLHUB_FIXTURE_PYTHON` to a Python executable with PyMuPDF for independent PDF inspection.

If an already-open tab still shows the old spinner, open ToolHub in a fresh tab and reopen the document there. This leaves the old tab's workspace available.
