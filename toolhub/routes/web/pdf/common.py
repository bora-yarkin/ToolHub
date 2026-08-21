# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

from __future__ import annotations

import mimetypes
from collections.abc import Callable
from functools import wraps
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import ParamSpec

from flask import Response, current_app, jsonify, send_file
from flask.typing import ResponseReturnValue

from toolhub.routes.common import save_upload

P = ParamSpec("P")


def error_response(message: str, status: int = 400):
    return jsonify({"error": message}), status


def require_pdf_upload(file_storage):
    if (
        not file_storage
        or not file_storage.filename
        or not file_storage.filename.lower().endswith(".pdf")
    ):
        raise ValueError("Upload a PDF file.")
    return file_storage


def save_pdf(file_storage, work_dir: Path) -> Path:
    return save_upload(require_pdf_upload(file_storage), work_dir)


def download_file(path: Path, download_name: str | None = None) -> Response:
    mimetype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return send_file(
        path,
        as_attachment=True,
        download_name=download_name or path.name,
        mimetype=mimetype,
    )


def workspace_action(view: Callable[..., Response]) -> Callable[P, ResponseReturnValue]:
    """Run a PDF action in a temporary directory and clean it after the response closes."""

    @wraps(view)
    def wrapped(*args: P.args, **kwargs: P.kwargs) -> ResponseReturnValue:
        temp_dir = TemporaryDirectory(prefix="pdf-studio-")
        try:
            result = view(Path(temp_dir.name), *args, **kwargs)
            if isinstance(result, Response):
                result.call_on_close(temp_dir.cleanup)
            else:
                temp_dir.cleanup()
            return result
        except ValueError as exc:
            temp_dir.cleanup()
            return error_response(str(exc), 400)
        except ImportError as exc:
            temp_dir.cleanup()
            current_app.logger.warning("PDF dependency unavailable: %s", exc)
            return error_response(str(exc), 500)
        except Exception:
            temp_dir.cleanup()
            current_app.logger.exception("Unhandled PDF processing error")
            return error_response(
                "PDF processing failed. Check the file and try again.", 500
            )

    return wrapped


__all__ = [
    "download_file",
    "error_response",
    "require_pdf_upload",
    "save_pdf",
    "workspace_action",
]
