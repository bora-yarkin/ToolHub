# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

from flask import jsonify

from toolhub.routes.web import register_web_blueprints


def register_blueprints(app):
    register_web_blueprints(app)

    @app.route("/health")
    def health():
        return jsonify({"status": "ok"})
