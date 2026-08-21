# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

from flask import Blueprint, render_template

bp = Blueprint("pdf_workspace", __name__, url_prefix="/tools/pdf")


@bp.get("/")
def workspace():
    return render_template("tools/pdf/workspace.html", title="PDF Workspace")
