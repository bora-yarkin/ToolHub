import importlib.util
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path


spec = importlib.util.spec_from_file_location('toolhub_server', Path(__file__).resolve().parents[1] / 'server.py')
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)


class StaticServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.listener = server.ThreadingHTTPServer(('127.0.0.1', 0), server.StaticFiles)
        cls.thread = threading.Thread(target=cls.listener.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.listener.shutdown()
        cls.listener.server_close()
        cls.thread.join()

    def request(self, method, path, body=None):
        connection = HTTPConnection('127.0.0.1', self.listener.server_port, timeout=4)
        try:
            connection.request(method, path, body)
            response = connection.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            connection.close()

    def test_serves_editor_and_local_dependencies(self):
        status, headers, body = self.request('GET', '/')
        self.assertEqual(status, 200)
        self.assertIn(b'/js/app.mjs', body)
        self.assertIn("connect-src 'self'", headers['Content-Security-Policy'])
        self.assertIn("'wasm-unsafe-eval'", headers['Content-Security-Policy'])
        self.assertNotIn("'unsafe-eval'", headers['Content-Security-Policy'])
        self.assertEqual(headers['Cross-Origin-Opener-Policy'], 'same-origin')
        self.assertEqual(headers['Cross-Origin-Embedder-Policy'], 'require-corp')
        self.assertNotIn('Set-Cookie', headers)
        for path in ('/js/app.mjs', '/js/pdf-worker.mjs', '/vendor/pdf.mjs', '/vendor/pdf.worker.mjs',
                     '/vendor/tesseract-core.wasm.js', '/vendor/deu.traineddata.gz'):
            self.assertEqual(self.request('HEAD', path)[0], 200, path)

    def test_rejects_uploads_directory_listing_and_query_strings(self):
        self.assertEqual(self.request('POST', '/', b'real documents are never uploaded')[0], 501)
        self.assertEqual(self.request('GET', '/vendor/')[0], 404)
        self.assertEqual(self.request('GET', '/?filename=private')[0], 404)
        self.assertEqual(self.request('GET', '/%2e%2e/server.py')[0], 404)

    def test_office_editor_isolation(self):
        status, headers, _ = self.request('HEAD', '/office-editor.html')
        self.assertEqual(status, 200)
        self.assertIn("'unsafe-eval'", headers['Content-Security-Policy'])
        self.assertIn("frame-ancestors 'self'", headers['Content-Security-Policy'])
        _, headers, _ = self.request('HEAD', '/js/office-render.mjs')
        self.assertNotIn("'unsafe-eval'", headers['Content-Security-Policy'])
        self.assertEqual(self.request('HEAD', '/vendor/libreoffice-27.2-alpha/soffice.js')[0], 404)
        self.assertEqual(self.request('HEAD', '/vendor/onlyoffice-9.3/themes.json?filename=private')[0], 404)


if __name__ == '__main__':
    unittest.main()
