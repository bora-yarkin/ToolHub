# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

import json
from pathlib import Path

from flask import Blueprint, render_template, request

from toolhub.routes.web.pdf.common import download_file, save_pdf, workspace_action
from toolhub.services import pdf_ops

bp = Blueprint("pdf_rotate", __name__, url_prefix="/tools/pdf")


@bp.get("/rotate")
def page():
    return render_template("tools/pdf/rotate.html", title="Rotate Pages")


@bp.post("/rotate/action")
@workspace_action
def action(work_dir: Path):
    saved = save_pdf(request.files.get("pdf_file"), work_dir)
    raw_rotate_all = (
        request.form.get("rotate_all_deg") or request.form.get("rotate_deg") or "0"
    )
    try:
        rotate_all = int(raw_rotate_all)
    except ValueError as exc:
        raise ValueError("Rotation must be a number.") from exc
    rotations: list[int] = []
    raw_rotations = request.form.get("page_rotations") or ""
    if raw_rotations:
        try:
            parsed = json.loads(raw_rotations)
            if isinstance(parsed, list):
                rotations = [int(value or 0) for value in parsed]
        except (json.JSONDecodeError, TypeError, ValueError) as exc:
            raise ValueError("Page rotations must be valid JSON.") from exc
    output = work_dir / f"{saved.stem}_rotated.pdf"
    pdf_ops.rotate_pages(saved, output, rotate_all, rotations)
    return download_file(output)
