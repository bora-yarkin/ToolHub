# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

from flask import Flask, request

from toolhub.routes import register_blueprints

APP_NAME = "PDF Studio"


def create_app() -> Flask:
    """
    Application factory for PDF Studio.
    Future growth: add new blueprints/services without changing this core.
    """
    app = Flask(__name__)

    app.config["MAX_CONTENT_LENGTH"] = 100 * 1024 * 1024

    @app.after_request
    def add_security_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault(
            "Permissions-Policy", "camera=(), microphone=(), geolocation=()"
        )
        response.headers.setdefault(
            "Content-Security-Policy",
            "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; "
            "script-src 'self' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com; "
            "style-src 'self' https://cdn.jsdelivr.net 'unsafe-inline'; "
            "font-src 'self' https://cdn.jsdelivr.net; img-src 'self' data: blob:; "
            "worker-src 'self' blob: https://cdnjs.cloudflare.com; connect-src 'self'",
        )
        return response

    @app.context_processor
    def inject_globals():
        """Expose the app name and a best-effort page title."""
        endpoint = (request.endpoint or "").split(".")[-1]
        inferred_title = (
            (endpoint.replace("_", " ").title() or "Home") if endpoint else "Home"
        )
        return {
            "APP_NAME": APP_NAME,
            "PAGE_TITLE": inferred_title,
        }

    register_blueprints(app)
    return app
