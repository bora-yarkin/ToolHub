# SPDX-FileCopyrightText: 2026 Bora Yarkın
# SPDX-License-Identifier: GPL-3.0-only

import unittest

from toolhub import create_app


class AppSmokeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = create_app().test_client()

    def test_health_and_security_headers(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json, {"status": "ok"})
        self.assertEqual(response.headers["X-Content-Type-Options"], "nosniff")

    def test_pdf_pages_render(self):
        for path in (
            "/",
            "/tools/pdf/",
            "/tools/pdf/convert/from",
            "/tools/pdf/convert/to",
            "/tools/pdf/merge",
            "/tools/pdf/split",
            "/tools/pdf/organize",
            "/tools/pdf/rotate",
            "/tools/pdf/redact",
            "/tools/pdf/protect",
            "/tools/pdf/compress",
        ):
            with self.subTest(path=path):
                self.assertEqual(self.client.get(path).status_code, 200)


if __name__ == "__main__":
    unittest.main()
