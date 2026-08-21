# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

from pathlib import Path

from flask import Blueprint, render_template, request

from toolhub.routes.web.pdf.common import download_file, save_pdf, workspace_action
from toolhub.services import pdf_ops

bp = Blueprint("pdf_protect", __name__, url_prefix="/tools/pdf")


@bp.get("/protect")
def page():
    return render_template("tools/pdf/protect.html", title="Protect / Unlock PDF")


@bp.post("/protect/action")
@workspace_action
def action(work_dir: Path):
    saved = save_pdf(request.files.get("pdf_file"), work_dir)
    password = request.form.get("password", "")
    if not password:
        raise ValueError("Provide a password.")
    if request.form.get("operation") == "decrypt":
        output = work_dir / f"{saved.stem}_unlocked.pdf"
        pdf_ops.decrypt_pdf(saved, output, password)
    else:
        output = work_dir / f"{saved.stem}_protected.pdf"
        pdf_ops.encrypt_pdf(saved, output, password)
    return download_file(output)
