# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

from os import getenv

from toolhub import create_app

# Standard entrypoint so you can run: python -m toolhub
# Honors HOST/PORT env vars; defaults to 0.0.0.0:5001.


def main():
    app = create_app()
    host = getenv("HOST", "0.0.0.0")
    port = int(getenv("PORT", "5001"))
    debug = getenv("FLASK_DEBUG", "").lower() in {"1", "true", "yes"}
    app.run(host=host, port=port, debug=debug)


if __name__ == "__main__":
    main()
