"""Desktop resource and process lifetime checks without a GUI or sensor."""
from http.client import HTTPConnection
from pathlib import Path
import socket
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit
import zipfile

from backend.astra.scene_files import scene_file
from backend.desktop import local_service


class DesktopTests(unittest.TestCase):
    def test_readonly_scene_archive(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'scene.pak'
            with zipfile.ZipFile(path, 'w') as archive:
                archive.writestr('src/window.js', 'ok')
                archive.writestr('../private.txt', 'never exposed')
            with zipfile.ZipFile(path) as archive:
                root = zipfile.Path(archive)
                self.assertEqual(scene_file(root, 'src/window.js').read_bytes(), b'ok')
                for name in ('../private.txt', '/src/window.js', 'src/../window.js',
                             'C:/secret', r'src\window.js', 'src/', 'missing.js'):
                    self.assertIsNone(scene_file(root, name), name)

    def test_busy_port_and_window_close(self):
        with socket.socket() as other, patch('backend.astra.server.CaptureManager') as capture:
            other.bind(('127.0.0.1', 0))
            other.listen()
            occupied = other.getsockname()[1]
            with local_service(None, occupied) as url:
                endpoint = urlsplit(url)
                self.assertEqual(endpoint.hostname, '127.0.0.1')
                self.assertNotEqual(endpoint.port, occupied)
                client = HTTPConnection(endpoint.hostname, endpoint.port, timeout=5)
                try:
                    client.request('GET', '/')
                    response = client.getresponse()
                    self.assertEqual(response.status, 200)
                    menu = response.read()
                    self.assertIn(b'href="/scene/?input=astra"', menu)
                    self.assertIn(b'href="/scene/lake.html?input=astra"', menu)
                    self.assertNotIn(b'airform-v11://', menu)
                finally:
                    client.close()
            capture.return_value.start.assert_not_called()
            capture.return_value.stop.assert_called_once_with(shutdown=True)
            with self.assertRaises(OSError):
                with socket.create_connection((endpoint.hostname, endpoint.port), timeout=1):
                    self.fail('Desktop server is still listening')
