# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

from pathlib import Path

from flask import Blueprint, render_template, request

from toolhub.routes.web.pdf.common import download_file, save_pdf, workspace_action
from toolhub.services import pdf_ops

bp = Blueprint("pdf_organize", __name__, url_prefix="/tools/pdf")


@bp.get("/organize")
def page():
    return render_template("tools/pdf/organize.html", title="Organize Pages")


@bp.post("/organize/action")
@workspace_action
def action(work_dir: Path):
    saved = save_pdf(request.files.get("pdf_file"), work_dir)
    operation = request.form.get("operation", "remove")
    if operation == "remove":
        pages = [
            int(value.strip()) - 1
            for value in request.form.get("remove_pages", "").split(",")
            if value.strip().isdigit()
        ]
        output = work_dir / f"{saved.stem}_clean.pdf"
        pdf_ops.remove_pages(saved, output, pages)
    elif operation == "extract":
        pages = [
            int(value.strip()) - 1
            for value in request.form.get("extract_pages", "").split(",")
            if value.strip().isdigit()
        ]
        output = work_dir / f"{saved.stem}_extract.pdf"
        pdf_ops.extract_pages(saved, output, pages)
    else:
        raise ValueError("Unsupported page operation.")
    return download_file(output)
