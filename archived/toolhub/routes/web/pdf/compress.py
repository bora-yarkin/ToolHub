# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

from pathlib import Path

from flask import Blueprint, render_template, request

from toolhub.routes.web.pdf.common import download_file, save_pdf, workspace_action
from toolhub.services import pdf_ops

bp = Blueprint("pdf_compress", __name__, url_prefix="/tools/pdf")


@bp.get("/compress")
def page():
    return render_template("tools/pdf/compress.html", title="Optimize PDF")


@bp.post("/compress/action")
@workspace_action
def action(work_dir: Path):
    saved = save_pdf(request.files.get("pdf_file"), work_dir)
    output = work_dir / f"{saved.stem}_compressed.pdf"
    pdf_ops.compress_pdf(saved, output, request.form.get("compression_level", "medium"))
    return download_file(output)
