# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

from pathlib import Path

from flask import Blueprint, render_template, request

from toolhub.routes.common import zip_dir
from toolhub.routes.web.pdf.common import download_file, save_pdf, workspace_action
from toolhub.services import pdf_ops

bp = Blueprint("pdf_split", __name__, url_prefix="/tools/pdf")


@bp.get("/split")
def page():
    return render_template("tools/pdf/split.html", title="Split PDF")


@bp.post("/split/action")
@workspace_action
def action(work_dir: Path):
    saved = save_pdf(request.files.get("pdf_file"), work_dir)
    parts_dir = work_dir / "split"
    points = [
        int(value.strip())
        for value in request.form.get("split_points", "").split(",")
        if value.strip().isdigit()
    ]
    if request.form.get("mode") == "points":
        pdf_ops.split_pdf_by_points(saved, parts_dir, points)
        archive_name = f"{saved.stem}_splitpoints.zip"
    else:
        pdf_ops.split_pdf(saved, parts_dir)
        archive_name = f"{saved.stem}_split.zip"
    return download_file(zip_dir(parts_dir, work_dir / archive_name), archive_name)
