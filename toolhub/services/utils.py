# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

from __future__ import annotations

from pathlib import Path
from typing import Any


def ensure_out_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)


def safe_import(module_name: str):
    try:
        return __import__(module_name)
    except ImportError:
        return None


def require_dependency(module_name: str, reason: str) -> Any:
    """Import an optional dependency and provide a clear error when absent."""
    module = safe_import(module_name)
    if not module:
        raise ImportError(reason)
    return module
