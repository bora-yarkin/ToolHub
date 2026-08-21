# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

from toolhub.routes.web import home
from toolhub.routes.web.pdf import register_pdf_blueprints


def register_web_blueprints(app):
    app.register_blueprint(home.bp)
    register_pdf_blueprints(app)
