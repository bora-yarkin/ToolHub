# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

# Expose the PDF processing service for route modules.
from toolhub.services import pdf_ops

__all__ = ["pdf_ops"]
