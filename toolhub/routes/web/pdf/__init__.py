# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

from toolhub.routes.web.pdf import (
    compress,
    convert,
    merge,
    organize,
    protect,
    redact,
    rotate,
    split,
    workspace,
)


def register_pdf_blueprints(app):
    for module in (
        workspace,
        convert,
        merge,
        split,
        organize,
        rotate,
        redact,
        protect,
        compress,
    ):
        app.register_blueprint(module.bp)


__all__ = ["register_pdf_blueprints"]
