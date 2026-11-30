# Archived

This repository is archived and will not be updated.

## Project

PDF Studio is a Flask-based PDF hub with no accounts, database, history, admin area, or persistent upload storage.

It provides tools to:

- convert PDFs to and from common document formats;
- merge, split, rotate, remove, and extract pages;
- redact text or selected regions;
- protect, unlock, and compress PDFs.

Each request uses an operating-system temporary directory. Files are returned immediately and the temporary workspace is removed after the response closes.

## Installation

Requirements: Python 3.11 or newer, plus the system tools required by the PDF features you use.

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
```

## Usage

Start the local server:

```bash
python -m toolhub
```

Then open http://localhost:5001.

The server honors `HOST`, `PORT`, and `FLASK_DEBUG` environment variables. LibreOffice, Poppler, Tesseract, Ghostscript, and Pandoc may also be required for specific conversion and OCR features.
