# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

import json
from pathlib import Path

from flask import Blueprint, render_template, request

from toolhub.routes.web.pdf.common import download_file, save_pdf, workspace_action
from toolhub.services import pdf_ops

bp = Blueprint("pdf_redact", __name__, url_prefix="/tools/pdf")


@bp.get("/redact")
def page():
    return render_template("tools/pdf/redact.html", title="Redact PDF")


@bp.post("/redact/action")
@workspace_action
def action(work_dir: Path):
    saved = save_pdf(request.files.get("pdf_file"), work_dir)
    terms = [
        term.strip()
        for term in request.form.get("redact_terms", "").split(",")
        if term.strip()
    ]
    regions = []
    raw_regions = request.form.get("redact_regions") or "[]"
    try:
        parsed = json.loads(raw_regions)
        if isinstance(parsed, list):
            regions = [region for region in parsed if isinstance(region, dict)]
    except json.JSONDecodeError as exc:
        raise ValueError("Redaction regions must be valid JSON.") from exc
    if not terms and not regions:
        raise ValueError("Select areas or provide words to redact.")
    output = work_dir / f"{saved.stem}_redacted.pdf"
    pdf_ops.redact_pdf(
        saved, output, terms, regions, request.form.get("redact_mode", "blackout")
    )
    return download_file(output)
