# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

from pathlib import Path

from flask import Blueprint, render_template, request

from toolhub.routes.common import save_upload
from toolhub.routes.web.pdf.common import (
    download_file,
    require_pdf_upload,
    workspace_action,
)
from toolhub.services import pdf_ops

bp = Blueprint("pdf_merge", __name__, url_prefix="/tools/pdf")


@bp.get("/merge")
def page():
    return render_template("tools/pdf/merge.html", title="Merge PDFs")


@bp.post("/merge/action")
@workspace_action
def action(work_dir: Path):
    uploads = request.files.getlist("pdf_files")
    pdfs = [
        save_upload(require_pdf_upload(upload), work_dir)
        for upload in uploads
        if upload and upload.filename
    ]
    if len(pdfs) < 2:
        raise ValueError("Select at least two PDFs.")

    order = [
        int(value.strip()) - 1
        for value in request.form.get("merge_order", "").split(",")
        if value.strip().isdigit()
    ]
    if order:
        if sorted(order) != list(range(len(pdfs))):
            raise ValueError("Order must include each file exactly once.")
        pdfs = [pdfs[index] for index in order]

    output = work_dir / "merged.pdf"
    pdf_ops.merge_pdfs(
        pdfs, output, add_bookmarks=request.form.get("bookmark_files") == "on"
    )
    return download_file(output)
