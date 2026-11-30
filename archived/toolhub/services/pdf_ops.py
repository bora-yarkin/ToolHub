# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

from __future__ import annotations

import logging
import shutil
import subprocess
import tempfile
from collections.abc import Sequence
from pathlib import Path

from toolhub.services.utils import ensure_out_dir, require_dependency

LOGGER = logging.getLogger(__name__)

COMMON_LANGS = [
    ("English", "eng"),
    ("Turkish", "tur"),
    ("German", "deu"),
    ("French", "fra"),
    ("Spanish", "spa"),
    ("Italian", "ita"),
    ("Portuguese", "por"),
    ("Dutch", "nld"),
    ("Polish", "pol"),
    ("Russian", "rus"),
    ("Chinese (Simplified)", "chi_sim"),
    ("Japanese", "jpn"),
]


def _page_range(pdf, start_page: int | None, end_page: int | None) -> tuple[int, int]:
    total = len(pdf.pages)
    s_idx = max(0, (start_page or 1) - 1)
    e_idx = min(total - 1, (end_page or total) - 1)
    if s_idx > e_idx:
        s_idx, e_idx = 0, total - 1
    return s_idx, e_idx


def _subset_pdf(
    input_pdf: Path, work_dir: Path, start_page: int | None, end_page: int | None
) -> Path:
    """Create a temporary subset of the PDF when a page range is provided."""
    if not start_page and not end_page:
        return input_pdf
    require_dependency("PyPDF2", "PyPDF2 is required for PDF extraction")
    from PyPDF2 import PdfReader, PdfWriter

    reader = PdfReader(str(input_pdf))
    s_idx, e_idx = _page_range(reader, start_page, end_page)
    writer = PdfWriter()
    for i in range(s_idx, e_idx + 1):
        writer.add_page(reader.pages[i])
    subset_path = work_dir / f"{input_pdf.stem}_p{s_idx + 1}-{e_idx + 1}.pdf"
    ensure_out_dir(subset_path.parent)
    with subset_path.open("wb") as f:
        writer.write(f)
    return subset_path


def _pages_with_text(
    input_pdf: Path, start_page: int | None, end_page: int | None
) -> set[int]:
    """Detect which 1-based pages have extractable text."""
    require_dependency("PyPDF2", "PyPDF2 is required for text detection")
    from PyPDF2 import PdfReader

    try:
        reader = PdfReader(str(input_pdf))
    except Exception as exc:
        LOGGER.debug("Could not inspect PDF text", exc_info=exc)
        return set()
    s_idx, e_idx = _page_range(reader, start_page, end_page)
    pages: set[int] = set()
    for i in range(s_idx, e_idx + 1):
        try:
            text = reader.pages[i].extract_text() or ""
        except Exception as exc:
            LOGGER.debug("Could not extract text from PDF page", exc_info=exc)
            text = ""
        if text.strip():
            pages.add(i + 1)
    return pages


def _apply_ocr(
    input_pdf: Path, lang: str, dpi: int, work_dir: Path, force: bool = False
) -> Path:
    """OCR a PDF and return the searchable copy."""
    ocrmypdf = require_dependency("ocrmypdf", "ocrmypdf is required for OCR operations")
    ocr_pdf = work_dir / f"{input_pdf.stem}.ocr.pdf"
    ensure_out_dir(ocr_pdf.parent)
    ocrmypdf.ocr(
        str(input_pdf),
        str(ocr_pdf),
        language=lang,
        deskew=True,
        force_ocr=force,
        optimize=3,
        output_type="pdf",
        progress_bar=False,
        # Avoid forcing OCR on pages that already have text; improves docx fidelity on mixed PDFs
        skip_text=not force,
    )
    return ocr_pdf


def _ocr_pages_to_text_blocks(
    pdf_path: Path,
    dpi: int,
    lang: str,
    start_page: int | None = None,
    end_page: int | None = None,
) -> list[tuple[int, str]]:
    """Render pages to images and run Tesseract, returning page-numbered text blocks."""
    require_dependency(
        "pdf2image", "pdf2image and pytesseract are required for OCR text"
    )
    pytesseract = require_dependency(
        "pytesseract", "pdf2image and pytesseract are required for OCR text"
    )
    from pdf2image import convert_from_path

    images = convert_from_path(
        str(pdf_path),
        dpi=dpi,
        first_page=start_page or 1,
        last_page=end_page or 2_147_483_647,
    )
    blocks: list[tuple[int, str]] = []
    start_num = start_page or 1
    for idx, page_img in enumerate(images, start=start_num):
        text = pytesseract.image_to_string(page_img, lang=lang).strip()
        blocks.append((idx, text))
    return blocks


def pdf_to_text(
    input_pdf: Path,
    output_txt: Path,
    start_page: int | None = None,
    end_page: int | None = None,
    use_ocr: bool = False,
    lang: str = "eng",
    dpi: int = 300,
) -> None:
    """
    Extract text from a PDF with optional OCR and range selection.
    Prefers DOCX conversion for closer formatting; falls back to PyPDF2.
    """
    ensure_out_dir(output_txt.parent)
    work_dir = output_txt.parent

    if use_ocr:
        try:
            blocks = _ocr_pages_to_text_blocks(
                input_pdf, dpi, lang, start_page, end_page
            )
            with output_txt.open("w", encoding="utf-8") as f:
                for page_num, text in blocks:
                    f.write(f"[page {page_num}]\n{text}\n\n")
            return
        except ImportError:
            LOGGER.debug("OCR dependencies unavailable; using standard text extraction")
        except Exception as exc:
            # fall back to docx/PyPDF2 route
            LOGGER.debug(
                "OCR text extraction failed; using standard text extraction",
                exc_info=exc,
            )

    try:
        # Prefer docx path for layout preservation
        temp_docx = work_dir / f"{input_pdf.stem}_tmp.docx"
        pdf_to_docx(
            input_pdf,
            temp_docx,
            use_ocr=use_ocr,
            lang=lang,
            dpi=dpi,
            start_page=start_page,
            end_page=end_page,
        )
        try:
            docx_to_format(temp_docx, output_txt, "txt")
            return
        finally:
            if temp_docx.exists():
                temp_docx.unlink()
    except ImportError:
        LOGGER.debug("DOCX conversion dependencies unavailable; using PyPDF2")
    except Exception as exc:
        # fall back to lightweight extraction below
        LOGGER.debug("DOCX text extraction failed; using PyPDF2", exc_info=exc)

    require_dependency("PyPDF2", "PyPDF2 is required for PDF extraction")
    from PyPDF2 import PdfReader

    source_pdf = _subset_pdf(input_pdf, work_dir, start_page, end_page)
    cleanup_paths = [source_pdf] if source_pdf != input_pdf else []
    if use_ocr:
        source_pdf = _apply_ocr(source_pdf, lang, dpi, work_dir, force=False)
        cleanup_paths.append(source_pdf)

    try:
        pdf = PdfReader(str(source_pdf))
        with output_txt.open("w", encoding="utf-8") as f:
            s_idx, e_idx = _page_range(pdf, start_page, end_page)
            for i in range(s_idx, e_idx + 1):
                page = pdf.pages[i]
                text = page.extract_text() or ""
                f.write(f"[page {i + 1}]\n{text.strip()}\n\n")
    finally:
        for tmp in cleanup_paths:
            try:
                if tmp.exists():
                    tmp.unlink()
            except Exception as exc:
                LOGGER.debug("Could not remove temporary PDF file", exc_info=exc)


def pdf_to_docx(
    input_pdf: Path,
    output_docx: Path,
    use_ocr: bool = False,
    lang: str = "eng",
    dpi: int = 300,
    start_page: int | None = None,
    end_page: int | None = None,
) -> None:
    """Convert PDF to DOCX with optional OCR and page selection; prefers LibreOffice."""
    work_dir = output_docx.parent
    ensure_out_dir(work_dir)
    subset_pdf = _subset_pdf(input_pdf, work_dir, start_page, end_page)
    source_pdf = subset_pdf
    cleanup_subset = subset_pdf != input_pdf
    intermediate = None
    if use_ocr:
        intermediate = _apply_ocr(source_pdf, lang, dpi, work_dir, force=False)
        source_pdf = intermediate

    # Try LibreOffice first for layout fidelity
    docx_candidate = _convert_with_soffice(source_pdf, "docx", work_dir)
    if docx_candidate and docx_candidate.exists():
        shutil.move(str(docx_candidate), str(output_docx))
    else:
        require_dependency(
            "pdf2docx", "pdf2docx is required for PDF to DOCX conversion"
        )
        from pdf2docx import Converter

        cv = Converter(str(source_pdf))
        cv.convert(str(output_docx), start=0)
        cv.close()

    if intermediate and intermediate.exists():
        intermediate.unlink()
    if cleanup_subset and subset_pdf.exists():
        subset_pdf.unlink()


def docx_to_format(input_docx: Path, output_path: Path, target_format: str) -> None:
    """
    Convert DOCX to another format.
    Prefers LibreOffice; falls back to pandoc for formats it does not support (e.g., md).
    """
    ensure_out_dir(output_path.parent)
    fmt = target_format.lower()
    soffice_formats = {"pptx", "xlsx", "html", "htm", "txt"}

    if fmt in soffice_formats:
        converted = _convert_with_soffice(input_docx, fmt, output_path.parent)
        if converted and converted.exists():
            if converted.resolve() != output_path.resolve():
                shutil.move(str(converted), str(output_path))
            return

    pypandoc = require_dependency(
        "pypandoc", "pypandoc (pandoc) required for this conversion"
    )
    pandoc_fmt = "plain" if fmt in {"txt", "text"} else fmt
    pypandoc.convert_file(str(input_docx), pandoc_fmt, outputfile=str(output_path))


# ---- new utilities ----
def merge_pdfs(
    pdf_paths: Sequence[Path], output_pdf: Path, add_bookmarks: bool = False
) -> None:
    require_dependency("PyPDF2", "PyPDF2 is required for merging")
    from PyPDF2 import PdfMerger

    merger = PdfMerger()
    for pdf in pdf_paths:
        if add_bookmarks:
            try:
                # Newer PyPDF2 versions prefer outline_item over bookmark
                merger.append(str(pdf), outline_item=pdf.name)
            except TypeError:
                merger.append(str(pdf), bookmark=pdf.name)  # type: ignore[call-arg]
        else:
            merger.append(str(pdf))
    ensure_out_dir(output_pdf.parent)
    with open(output_pdf, "wb") as f:
        merger.write(f)
    merger.close()


def split_pdf(input_pdf: Path, output_dir: Path) -> list[Path]:
    require_dependency("PyPDF2", "PyPDF2 is required for splitting")
    from PyPDF2 import PdfReader, PdfWriter

    ensure_out_dir(output_dir)
    reader = PdfReader(str(input_pdf))
    outputs: list[Path] = []
    for idx, page in enumerate(reader.pages):
        writer = PdfWriter()
        writer.add_page(page)
        out_path = output_dir / f"{input_pdf.stem}_p{idx + 1}.pdf"
        with open(out_path, "wb") as f:
            writer.write(f)
        outputs.append(out_path)
    return outputs


def split_pdf_by_points(
    input_pdf: Path, output_dir: Path, points: Sequence[int]
) -> list[Path]:
    """Split a PDF into segments using 1-based page breakpoints."""
    require_dependency("PyPDF2", "PyPDF2 is required for splitting")
    from PyPDF2 import PdfReader, PdfWriter

    ensure_out_dir(output_dir)
    reader = PdfReader(str(input_pdf))
    total = len(reader.pages)
    # normalize and sort points within [1, total-1]
    cuts = sorted({p for p in points if 1 <= p < total})
    segments = []
    start_idx = 0
    seg_num = 1
    for cut in cuts + [total]:
        writer = PdfWriter()
        for idx in range(start_idx, cut):
            writer.add_page(reader.pages[idx])
        out_path = output_dir / f"{input_pdf.stem}_part{seg_num}.pdf"
        with open(out_path, "wb") as f:
            writer.write(f)
        segments.append(out_path)
        start_idx = cut
        seg_num += 1
    return segments


def encrypt_pdf(input_pdf: Path, output_pdf: Path, password: str) -> None:
    require_dependency("PyPDF2", "PyPDF2 is required for encryption")
    from PyPDF2 import PdfReader, PdfWriter

    reader = PdfReader(str(input_pdf))
    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    writer.encrypt(password)
    ensure_out_dir(output_pdf.parent)
    with open(output_pdf, "wb") as f:
        writer.write(f)


def decrypt_pdf(input_pdf: Path, output_pdf: Path, password: str) -> None:
    require_dependency("PyPDF2", "PyPDF2 is required for decryption")
    from PyPDF2 import PdfReader, PdfWriter

    reader = PdfReader(str(input_pdf))
    if reader.is_encrypted and not reader.decrypt(password):
        raise ValueError("Incorrect PDF password.")
    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    ensure_out_dir(output_pdf.parent)
    with open(output_pdf, "wb") as f:
        writer.write(f)


def compress_pdf(input_pdf: Path, output_pdf: Path, level: str = "medium") -> None:
    require_dependency("fitz", "PyMuPDF (fitz) is required for PDF compression")
    import fitz as _fitz  # type: ignore

    if not hasattr(_fitz.Document, "rewrite_images"):
        raise ImportError("PyMuPDF version too old for compression; upgrade to 1.22+")

    presets = {
        "low": {"quality": 85, "dpi_target": 220, "dpi_threshold": 260},
        "medium": {"quality": 65, "dpi_target": 150, "dpi_threshold": 180},
        "high": {"quality": 45, "dpi_target": 110, "dpi_threshold": 120},
    }
    preset = presets.get((level or "medium").lower(), presets["medium"])

    ensure_out_dir(output_pdf.parent)

    doc = _fitz.open(str(input_pdf))
    try:
        doc.rewrite_images(
            dpi_threshold=preset["dpi_threshold"],
            dpi_target=preset["dpi_target"],
            quality=preset["quality"],
            lossy=True,
            lossless=True,
            bitonal=True,
            color=True,
            gray=True,
            set_to_gray=False,
        )
        doc.save(str(output_pdf), deflate=True, garbage=4)
    finally:
        doc.close()


def redact_pdf(
    input_pdf: Path,
    output_pdf: Path,
    terms: Sequence[str],
    regions: Sequence[dict[str, float]] | None = None,
    mode: str = "blackout",
) -> None:
    require_dependency("fitz", "PyMuPDF (fitz) required for redaction")
    import fitz as _fitz  # type: ignore

    doc = _fitz.open(str(input_pdf))
    normalized_regions = list(regions or [])
    mode_normalized = (mode or "blackout").lower()
    blackout = mode_normalized != "remove"
    default_fill = (0, 0, 0) if blackout else (1, 1, 1)

    def _search(page: _fitz.Page, term: str):
        """PyMuPDF compatibility: older versions use max=, newer use hit_max=."""
        try:
            return page.search_for(term, hit_max=1000)  # type: ignore[call-arg]
        except TypeError:
            try:
                return page.search_for(term, max=1000)  # type: ignore[arg-type]
            except TypeError:
                return page.search_for(term)

    for page_index in range(len(doc)):
        page = doc[page_index]
        page_text = page.get_text("text") or ""
        page_has_text = bool(str(page_text).strip())
        page_fill = default_fill if page_has_text else (0, 0, 0)
        added = False

        for region in normalized_regions:
            try:
                region_page = int(region.get("page", -1))
            except Exception as exc:
                LOGGER.debug("Ignoring invalid redaction page number", exc_info=exc)
                continue
            if region_page != page_index:
                continue
            try:
                x = float(region.get("x", 0))
                y = float(region.get("y", 0))
                w = float(region.get("width", 0))
                h = float(region.get("height", 0))
            except Exception as exc:
                LOGGER.debug("Ignoring invalid redaction coordinates", exc_info=exc)
                continue
            if w <= 0 or h <= 0:
                continue
            x = max(0.0, min(x, 1.0))
            y = max(0.0, min(y, 1.0))
            w = max(0.0, min(w, 1.0 - x))
            h = max(0.0, min(h, 1.0 - y))
            page_w = float(page.rect.width)
            page_h = float(page.rect.height)
            x1 = x * page_w
            x2 = (x + w) * page_w
            # pdf coords use bottom-left origin, our overlay uses top-left
            y_top = page_h - (y * page_h)
            y_bottom = page_h - ((y + h) * page_h)
            rect = _fitz.Rect(x1, y_bottom, x2, y_top)
            page.add_redact_annot(rect, fill=page_fill)
            added = True

        for term in terms:
            if not term:
                continue
            areas = _search(page, term)
            for rect in areas:
                page.add_redact_annot(
                    rect, text="█" if blackout else "", fill=page_fill
                )
                added = True

        if added:
            page.apply_redactions()
    ensure_out_dir(output_pdf.parent)
    doc.save(str(output_pdf), garbage=4, deflate=True)
    doc.close()


def rotate_pages(
    input_pdf: Path, output_pdf: Path, angle: int, per_page: Sequence[int] | None = None
) -> None:
    require_dependency("PyPDF2", "PyPDF2 required for rotate")
    from PyPDF2 import PdfReader, PdfWriter

    reader = PdfReader(str(input_pdf))
    writer = PdfWriter()
    rotations = list(per_page) if per_page else []
    for idx, page in enumerate(reader.pages):
        target_angle = angle
        if idx < len(rotations):
            target_angle = rotations[idx]
        target_angle = ((target_angle % 360) + 360) % 360
        if target_angle:
            page.rotate(target_angle)
        writer.add_page(page)
    ensure_out_dir(output_pdf.parent)
    with open(output_pdf, "wb") as f:
        writer.write(f)


def remove_pages(
    input_pdf: Path, output_pdf: Path, remove_indices: Sequence[int]
) -> None:
    require_dependency("PyPDF2", "PyPDF2 required for page removal")
    from PyPDF2 import PdfReader, PdfWriter

    reader = PdfReader(str(input_pdf))
    writer = PdfWriter()
    remove_set = {i for i in remove_indices}
    for idx, page in enumerate(reader.pages):
        if idx in remove_set:
            continue
        writer.add_page(page)
    if not writer.pages:
        raise ValueError("At least one page must remain.")
    ensure_out_dir(output_pdf.parent)
    with open(output_pdf, "wb") as f:
        writer.write(f)


def extract_pages(input_pdf: Path, output_pdf: Path, indices: Sequence[int]) -> None:
    require_dependency("PyPDF2", "PyPDF2 required for extraction")
    from PyPDF2 import PdfReader, PdfWriter

    reader = PdfReader(str(input_pdf))
    writer = PdfWriter()
    for idx in indices:
        if 0 <= idx < len(reader.pages):
            writer.add_page(reader.pages[idx])
    if not writer.pages:
        raise ValueError("Select at least one valid page.")
    ensure_out_dir(output_pdf.parent)
    with open(output_pdf, "wb") as f:
        writer.write(f)


def office_to_pdf(
    input_path: Path,
    output_pdf: Path,
    as_image: bool = False,
    dpi: int = 220,
) -> Path:
    """
    Convert docx/pptx/xlsx/markdown/images to PDF using LibreOffice only.
    When as_image=True, the PDF is flattened to images (non-selectable text).
    """
    ensure_out_dir(output_pdf.parent)
    temp_pdf = output_pdf.with_suffix(".tmp.pdf") if as_image else output_pdf
    cleanup: list[Path] = []

    soffice_bin = _find_soffice()
    if not soffice_bin:
        raise RuntimeError(
            "LibreOffice ('soffice') is required for PDF conversion. "
            "Install via 'brew install --cask libreoffice' or 'apt-get install libreoffice'."
        )

    def _markdown_to_html(md_path: Path) -> Path:
        """Render markdown to HTML for LibreOffice conversion with readable styling."""
        import html as _html

        html_path = output_pdf.parent / f"{md_path.stem}.md.html"
        text = md_path.read_text(encoding="utf-8")
        try:
            md_mod = require_dependency(
                "markdown", "Install the 'markdown' package to convert Markdown to PDF."
            )
            md_html = md_mod.markdown(
                text,
                extensions=[
                    "extra",
                    "fenced_code",
                    "tables",
                    "toc",
                    "sane_lists",
                    "smarty",
                    "codehilite",
                ],
                output_format="html5",
            )
            css = _markdown_css()
            style = f"<style>{css}</style>"
            base = f"<base href='file://{md_path.parent.resolve().as_posix()}/'>"
            html_doc = f"<html><head><meta charset='UTF-8'>{base}{style}</head><body><article class='markdown-body'>{md_html}</article></body></html>"
        except ImportError:
            html_body = "<pre>" + _html.escape(text) + "</pre>"
            html_doc = (
                "<html><head><meta charset='UTF-8'></head><body>"
                + html_body
                + "</body></html>"
            )
        html_path.write_text(html_doc, encoding="utf-8")
        return html_path

    source = input_path
    suffix = source.suffix.lower()
    if suffix in {".md", ".markdown"}:
        source = _markdown_to_html(source)
        cleanup.append(source)
    elif suffix == ".svg":
        raise ValueError("SVG conversion is not supported in this build.")
    elif not suffix:
        raise ValueError("Input file must have an extension for conversion.")

    cmd = [
        soffice_bin,
        f"-env:UserInstallation=file://{(temp_pdf.parent / 'lo-profile').resolve().as_posix()}",
        "--headless",
        "--nologo",
        "--nodefault",
        "--nofirststartwizard",
        "--norestore",
        "--convert-to",
        "pdf",
        "--outdir",
        str(temp_pdf.parent),
        str(source),
    ]

    proc = subprocess.run(cmd, capture_output=True, check=False)
    generated = temp_pdf.parent / f"{source.stem}.pdf"
    if proc.returncode != 0 or not generated.exists():
        stderr = (proc.stderr or b"").decode("utf-8", errors="ignore")
        stdout = (proc.stdout or b"").decode("utf-8", errors="ignore")
        raise RuntimeError(
            f"LibreOffice failed to convert to PDF (exit {proc.returncode}). "
            f"stdout: {stdout.strip()} stderr: {stderr.strip()}"
        )

    if generated.resolve() != temp_pdf.resolve():
        shutil.move(str(generated), str(temp_pdf))

    if as_image:
        pdf_to_image_pdf(temp_pdf, output_pdf, dpi=dpi)
        if temp_pdf.exists():
            temp_pdf.unlink()

    for tmp in cleanup:
        try:
            if tmp.exists():
                tmp.unlink()
        except Exception as exc:
            LOGGER.debug("Could not remove conversion temporary file", exc_info=exc)
    return output_pdf


def images_to_pdf(image_paths: Sequence[Path], output_pdf: Path) -> None:
    require_dependency("PIL.Image", "Pillow required for image to PDF")
    from PIL import Image

    if not image_paths:
        raise ValueError("No images provided")
    ensure_out_dir(output_pdf.parent)
    with Image.open(image_paths[0]) as first_img:
        first = first_img.convert("RGB")
        rest = []
        for image_path in image_paths[1:]:
            with Image.open(image_path) as image:
                rest.append(image.convert("RGB"))
        first.save(str(output_pdf), save_all=True, append_images=rest)
        first.close()
        for image in rest:
            image.close()


def pdf_to_images(
    input_pdf: Path,
    output_dir: Path,
    dpi: int = 200,
    img_format: str = "png",
    start_page: int | None = None,
    end_page: int | None = None,
) -> list[Path]:
    require_dependency("pdf2image", "pdf2image required for PDF to images")
    from pdf2image import convert_from_path

    ensure_out_dir(output_dir)
    pages = convert_from_path(
        str(input_pdf),
        dpi=dpi,
        first_page=start_page or 1,
        last_page=end_page or 2_147_483_647,
    )
    outputs: list[Path] = []
    for idx, page in enumerate(pages, start=1):
        out_path = output_dir / f"{input_pdf.stem}_p{idx}.{img_format}"
        page.save(out_path, img_format.upper())
        outputs.append(out_path)
    return outputs


def pdf_to_image_pdf(
    input_pdf: Path,
    output_pdf: Path,
    dpi: int = 200,
    start_page: int | None = None,
    end_page: int | None = None,
) -> None:
    """Flatten a PDF to images to produce non-selectable output."""
    with tempfile.TemporaryDirectory() as tmpdir:
        images = pdf_to_images(
            input_pdf, Path(tmpdir), dpi=dpi, start_page=start_page, end_page=end_page
        )
        if not images:
            raise ValueError("No pages rendered while flattening PDF")
        images_to_pdf(images, output_pdf)


def _emu_from_pixels(px: int, dpi: int) -> int:
    """Convert pixel dimension at given DPI to PowerPoint EMUs."""
    return int((px / dpi) * 914400)


def pdf_to_pptx(
    input_pdf: Path,
    output_pptx: Path,
    dpi: int = 200,
    start_page: int | None = None,
    end_page: int | None = None,
    add_ocr_notes: bool = False,
    ocr_lang: str = "eng",
) -> None:
    """Render each PDF page to a slide image for maximum fidelity with optional OCR notes."""
    require_dependency("python_pptx", "python-pptx is required for PPTX export")
    from pptx import Presentation  # type: ignore[import-not-found]

    ensure_out_dir(output_pptx.parent)
    text_pages = _pages_with_text(input_pdf, start_page, end_page)
    with tempfile.TemporaryDirectory() as tmpdir:
        images = pdf_to_images(
            input_pdf, Path(tmpdir), dpi=dpi, start_page=start_page, end_page=end_page
        )
        if not images:
            raise ValueError("No pages rendered for PPTX conversion")

        # Optional OCR notes per page
        ocr_notes: dict[int, str] = {}
        if add_ocr_notes:
            try:
                blocks = _ocr_pages_to_text_blocks(
                    input_pdf, dpi, ocr_lang, start_page, end_page
                )
                ocr_notes = {
                    page: text for page, text in blocks if page not in text_pages
                }
            except Exception as exc:
                LOGGER.debug("Could not add OCR notes to PPTX", exc_info=exc)
                ocr_notes = {}

        prs = Presentation()
        # Set slide size to first image dimensions to avoid scaling artifacts
        from PIL import Image

        with Image.open(images[0]) as first_img:
            prs.slide_width = _emu_from_pixels(first_img.width, dpi)
            prs.slide_height = _emu_from_pixels(first_img.height, dpi)

        blank_layout = prs.slide_layouts[6]
        for idx, img_path in enumerate(images, start=1):
            slide = prs.slides.add_slide(blank_layout)
            slide.shapes.add_picture(
                str(img_path), 0, 0, width=prs.slide_width, height=prs.slide_height
            )
            if ocr_notes and idx in ocr_notes:
                slide.notes_slide.notes_text_frame.text = ocr_notes[idx]

        prs.save(str(output_pptx))


def pdf_to_xlsx(
    input_pdf: Path,
    output_xlsx: Path,
    use_ocr: bool = False,
    lang: str = "eng",
    dpi: int = 300,
    start_page: int | None = None,
    end_page: int | None = None,
) -> None:
    """
    Extract tables into an editable XLSX.
    Prefers camelot (after OCR when requested); falls back to docx/html parsing.
    """
    ensure_out_dir(output_xlsx.parent)
    work_dir = output_xlsx.parent
    working_pdf = _subset_pdf(input_pdf, work_dir, start_page, end_page)
    cleanup_paths = [working_pdf] if working_pdf != input_pdf else []
    if use_ocr:
        working_pdf = _apply_ocr(working_pdf, lang, dpi, work_dir, force=False)
        cleanup_paths.append(working_pdf)

    # First try camelot for structured tables
    try:
        camelot = require_dependency(
            "camelot", "camelot is required for table extraction"
        )
        pd = require_dependency("pandas", "pandas is required for table extraction")
        tables = camelot.read_pdf(str(working_pdf), pages="all", flavor="lattice")
        if not tables:
            tables = camelot.read_pdf(str(working_pdf), pages="all", flavor="stream")
        if tables:
            with pd.ExcelWriter(output_xlsx) as writer:
                for idx, table in enumerate(tables, start=1):
                    table.df.to_excel(
                        writer, sheet_name=f"Table{idx}", index=False, header=False
                    )
            return
    except ImportError:
        # Dependencies missing; fall through to document-based approach
        LOGGER.debug("Camelot unavailable; using document fallback")
    except Exception as exc:
        # No tables detected or parsing failed; continue to fallback
        LOGGER.debug(
            "Camelot table extraction failed; using document fallback", exc_info=exc
        )

    # Fallback: convert to DOCX (LibreOffice/pdf2docx) then HTML, then capture tables with pandas
    temp_docx = work_dir / f"{working_pdf.stem}_tmp.docx"
    pdf_to_docx(working_pdf, temp_docx, use_ocr=False, lang=lang, dpi=dpi)
    try:
        pypandoc = require_dependency(
            "pypandoc", "pypandoc required for XLSX fallback conversion"
        )
        pd = require_dependency(
            "pandas", "pandas required for XLSX fallback conversion"
        )
        html_tmp = work_dir / f"{working_pdf.stem}_tmp.html"
        pypandoc.convert_file(str(temp_docx), "html", outputfile=str(html_tmp))
        tables = pd.read_html(html_tmp.read_text(encoding="utf-8"))
        with pd.ExcelWriter(output_xlsx) as writer:
            if tables:
                for idx, df in enumerate(tables, start=1):
                    df.to_excel(writer, sheet_name=f"Table{idx}", index=False)
            else:
                txt_tmp = work_dir / f"{working_pdf.stem}_tmp.txt"
                pdf_to_text(working_pdf, txt_tmp, use_ocr=False, lang=lang, dpi=dpi)
                pd.DataFrame(
                    {"text": txt_tmp.read_text(encoding="utf-8").splitlines()}
                ).to_excel(writer, sheet_name="Text", index=False)
                if txt_tmp.exists():
                    txt_tmp.unlink()
        if html_tmp.exists():
            html_tmp.unlink()
    finally:
        if temp_docx.exists():
            temp_docx.unlink()
        for tmp in cleanup_paths:
            try:
                if tmp.exists():
                    tmp.unlink()
            except Exception as exc:
                LOGGER.debug("Could not remove XLSX temporary file", exc_info=exc)


def convert_pdf_file(
    input_pdf: Path,
    output_dir: Path,
    target_format: str,
    use_ocr: bool = False,
    lang: str = "eng",
    dpi: int = 300,
    start_page: int | None = None,
    end_page: int | None = None,
    output_name: str | None = None,
) -> Path:
    """
    Unified PDF export pipeline.
    - target_format: docx/txt/pptx/xlsx/html/md/markdown/images
    - use_ocr applies to every format except images
    """
    ensure_out_dir(output_dir)
    fmt = target_format.lower()
    if fmt == "markdown":
        fmt = "md"

    supported = {"docx", "txt", "pptx", "xlsx", "html", "htm", "md", "images"}
    if fmt not in supported:
        raise ValueError(f"Unsupported target format: {target_format}")

    base_name = Path(output_name).stem if output_name else input_pdf.stem

    if fmt == "images":
        img_dir = output_dir / f"{base_name}_images"
        pdf_to_images(
            input_pdf, img_dir, dpi=dpi, start_page=start_page, end_page=end_page
        )
        zip_target = output_dir / (output_name or f"{base_name}_images.zip")
        shutil.make_archive(str(zip_target.with_suffix("")), "zip", root_dir=img_dir)
        return zip_target.with_suffix(".zip")

    if fmt == "txt":
        out_path = output_dir / f"{base_name}.txt"
        pdf_to_text(
            input_pdf,
            out_path,
            start_page=start_page,
            end_page=end_page,
            use_ocr=use_ocr,
            lang=lang,
            dpi=dpi,
        )
        return out_path

    if fmt == "docx":
        out_path = output_dir / f"{base_name}.docx"
        pdf_to_docx(
            input_pdf,
            out_path,
            use_ocr=use_ocr,
            lang=lang,
            dpi=dpi,
            start_page=start_page,
            end_page=end_page,
        )
        return out_path

    if fmt == "pptx":
        out_path = output_dir / f"{base_name}.pptx"
        pdf_to_pptx(
            input_pdf,
            out_path,
            dpi=dpi,
            start_page=start_page,
            end_page=end_page,
            add_ocr_notes=use_ocr,
            ocr_lang=lang,
        )
        return out_path

    if fmt == "xlsx":
        out_path = output_dir / f"{base_name}.xlsx"
        pdf_to_xlsx(
            input_pdf,
            out_path,
            use_ocr=use_ocr,
            lang=lang,
            dpi=dpi,
            start_page=start_page,
            end_page=end_page,
        )
        return out_path

    # For other outputs, convert via DOCX intermediate (LibreOffice/pdf2docx then pandoc)
    intermediate = output_dir / f"{base_name}_master.docx"
    pdf_to_docx(
        input_pdf,
        intermediate,
        use_ocr=use_ocr,
        lang=lang,
        dpi=dpi,
        start_page=start_page,
        end_page=end_page,
    )

    try:
        out_path = output_dir / f"{base_name}.{fmt}"
        docx_to_format(intermediate, out_path, fmt)
        return out_path
    finally:
        if intermediate.exists():
            intermediate.unlink()


def _find_soffice() -> str | None:
    """Locate LibreOffice/soffice binary for all conversions."""
    for name in ("soffice", "libreoffice"):
        found = shutil.which(name)
        if found:
            return found
    mac_path = Path("/Applications/LibreOffice.app/Contents/MacOS/soffice")
    if mac_path.exists():
        return str(mac_path)
    for path in (
        Path("/usr/bin/soffice"),
        Path("/usr/local/bin/soffice"),
        Path("/opt/homebrew/bin/soffice"),
    ):
        if path.exists():
            return str(path)
    return None


def _convert_with_soffice(src: Path, target_fmt: str, out_dir: Path) -> Path | None:
    """
    Use LibreOffice headless to convert a file to target_fmt.
    Returns the output path on success or None otherwise.
    """
    soffice_bin = _find_soffice()
    if not soffice_bin:
        return None
    ensure_out_dir(out_dir)
    cmd = [
        soffice_bin,
        f"-env:UserInstallation=file://{(out_dir / 'lo-profile').resolve().as_posix()}",
        "--headless",
        "--nologo",
        "--nodefault",
        "--nofirststartwizard",
        "--norestore",
        "--convert-to",
        target_fmt,
        "--outdir",
        str(out_dir),
        str(src),
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, check=False)
    except Exception as exc:
        LOGGER.debug("Could not run LibreOffice", exc_info=exc)
        return None
    if proc.returncode != 0:
        return None
    target_candidates = list(out_dir.glob(f"{src.stem}*.{target_fmt}"))
    if target_candidates:
        return target_candidates[0]
    return None


def _markdown_css() -> str:
    """Load markdown export CSS from static file; fallback to minimal when missing."""
    css_path = (
        Path(__file__).resolve().parents[1] / "static" / "css" / "markdown_pdf.css"
    )
    try:
        return css_path.read_text(encoding="utf-8")
    except Exception as exc:
        LOGGER.debug("Could not read Markdown export CSS", exc_info=exc)
        return (
            "body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;"
            "line-height:1.6;font-size:16px;margin:30px;}"
        )
