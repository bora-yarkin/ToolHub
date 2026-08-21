# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any

from werkzeug.utils import secure_filename


def save_upload(file_storage, dest_dir: Path) -> Path:
    """Save an upload inside the request-scoped temporary workspace."""
    filename = secure_filename(file_storage.filename or "upload") or "upload"
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / filename
    stem = dest.stem
    suffix = dest.suffix
    counter = 2
    while dest.exists():
        dest = dest_dir / f"{stem}-{counter}{suffix}"
        counter += 1
    file_storage.save(dest)
    return dest


def zip_dir(src_dir: Path, out_path: Path) -> Path:
    """Create a ZIP archive inside the request-scoped temporary workspace."""
    shutil.make_archive(str(out_path.with_suffix("")), "zip", root_dir=src_dir)
    return out_path.with_suffix(".zip")


def as_bool(value: Any, default: bool = False) -> bool:
    """Coerce a loosely typed form value to bool."""
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    return str(value).strip().lower() in {"1", "true", "yes", "y", "on"}


__all__ = ["as_bool", "save_upload", "zip_dir"]
