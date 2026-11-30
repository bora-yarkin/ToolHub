# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

from flask import Blueprint, redirect, render_template, url_for

bp = Blueprint("site", __name__)


@bp.get("/")
def home():
    return render_template("pages/home.html", title="Home")


@bp.get("/pdf")
def pdf_shortcut():
    return redirect(url_for("pdf_workspace.workspace"))
