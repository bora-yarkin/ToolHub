# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

from __future__ import annotations

import shutil
from pathlib import Path

from flask import Blueprint, render_template, request

from toolhub.routes.common import save_upload, zip_dir
from toolhub.routes.web.pdf.common import (
    download_file,
    require_pdf_upload,
    workspace_action,
)
from toolhub.services import pdf_ops

bp = Blueprint("pdf_convert", __name__, url_prefix="/tools/pdf/convert")
ALLOWED_INPUT_EXTENSIONS = {
    ".docx",
    ".pptx",
    ".xlsx",
    ".html",
    ".htm",
    ".md",
    ".markdown",
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".bmp",
    ".txt",
}
ALLOWED_OCR_LANGUAGES = {code for _, code in pdf_ops.COMMON_LANGS}


def _optional_int(value: str | None, label: str) -> int | None:
    if not value:
        return None
    try:
        return int(value)
    except ValueError as exc:
        raise ValueError(f"{label} must be a number.") from exc


def _positive_int(value: str | None, label: str, default: int) -> int:
    parsed = _optional_int(value, label)
    if parsed is None:
        return default
    if parsed <= 0:
        raise ValueError(f"{label} must be greater than zero.")
    return parsed


@bp.get("/from")
def from_page():
    return render_template(
        "tools/pdf/convert_from.html",
        languages=pdf_ops.COMMON_LANGS,
        title="Convert from PDF",
    )


@bp.post("/from/action")
@workspace_action
def from_action(work_dir: Path):
    target_format = request.form.get("target_format", "docx").lower()
    use_ocr = request.form.get("use_ocr") == "on" and target_format != "images"
    lang = request.form.get("lang", "eng")
    ocr_dpi = _positive_int(
        request.form.get("ocr_dpi", request.form.get("dpi", "300")), "OCR DPI", 300
    )
    render_dpi = _positive_int(request.form.get("render_dpi", "220"), "Render DPI", 220)
    start_page = _optional_int(request.form.get("start_page"), "Start page")
    end_page = _optional_int(request.form.get("end_page"), "End page")
    if (start_page is not None and start_page < 1) or (
        end_page is not None and end_page < 1
    ):
        raise ValueError("Page numbers must be greater than zero.")
    if start_page is not None and end_page is not None and start_page > end_page:
        raise ValueError("Start page cannot be after end page.")
    if lang not in ALLOWED_OCR_LANGUAGES:
        raise ValueError("Unsupported OCR language.")

    uploads = request.files.getlist("pdf_files")
    pdfs = [
        save_upload(require_pdf_upload(upload), work_dir)
        for upload in uploads
        if upload and upload.filename
    ]
    if not pdfs:
        raise ValueError("Upload at least one PDF to convert.")

    outputs = []
    for index, pdf in enumerate(pdfs, start=1):
        name_hint = pdf.stem if len(pdfs) == 1 else f"{index:02d}_{pdf.stem}"
        output_name = (
            f"{name_hint}.{target_format if target_format != 'images' else 'zip'}"
        )
        outputs.append(
            pdf_ops.convert_pdf_file(
                pdf,
                work_dir,
                target_format,
                use_ocr=use_ocr,
                lang=lang,
                dpi=render_dpi if target_format == "images" else ocr_dpi,
                start_page=start_page,
                end_page=end_page,
                output_name=output_name,
            )
        )

    if len(outputs) == 1:
        return download_file(outputs[0])

    bundle_dir = work_dir / "bulk"
    bundle_dir.mkdir(parents=True, exist_ok=True)
    for output in outputs:
        shutil.copy2(output, bundle_dir / output.name)
    return download_file(
        zip_dir(bundle_dir, work_dir / f"pdf_batch_{target_format}.zip")
    )


@bp.get("/to")
def to_page():
    return render_template("tools/pdf/convert_to.html", title="Convert to PDF")


@bp.post("/to/action")
@workspace_action
def to_action(work_dir: Path):
    render_dpi = _positive_int(request.form.get("render_dpi", "220"), "Render DPI", 220)
    uploads = request.files.getlist("office_files")
    saved_files = []
    for upload in uploads:
        if not upload or not upload.filename:
            continue
        suffix = Path(upload.filename).suffix.lower()
        if suffix not in ALLOWED_INPUT_EXTENSIONS:
            raise ValueError(f"Unsupported input format: {suffix or 'unknown'}.")
        saved_files.append(save_upload(upload, work_dir))

    if not saved_files:
        raise ValueError("Upload at least one file to convert to PDF.")

    as_image = request.form.get("pdf_output_mode", "selectable") == "image"
    outputs = []
    for index, source in enumerate(saved_files, start=1):
        name_hint = (
            source.stem if len(saved_files) == 1 else f"{index:02d}_{source.stem}"
        )
        output = work_dir / f"{name_hint}.pdf"
        pdf_ops.office_to_pdf(source, output, as_image=as_image, dpi=render_dpi)
        outputs.append(output)

    if len(outputs) == 1:
        return download_file(outputs[0])

    bundle_dir = work_dir / "bulk_pdf"
    bundle_dir.mkdir(parents=True, exist_ok=True)
    for output in outputs:
        shutil.copy2(output, bundle_dir / output.name)
    return download_file(zip_dir(bundle_dir, work_dir / "pdf_bulk_outputs.zip"))
