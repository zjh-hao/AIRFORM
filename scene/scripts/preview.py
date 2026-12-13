"""Serve the standalone source or build on loopback. No Astra session is opened."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import urlopen
import webbrowser


SCENE = Path(__file__).resolve().parents[1]
DIST = SCENE / 'dist'


class Preview(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
        '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2',
        '.svg': 'image/svg+xml', '.webp': 'image/webp', '.glb': 'model/gltf-binary',
        '.wasm': 'application/wasm',
    }

    def end_headers(self):
        self.send_header('X-Airform-Project', 'sakuramachi')
        self.send_header('Cache-Control', 'no-store' if self.server.dev else 'no-cache')
        super().end_headers()

    def send_head(self):
        # Both GET and HEAD go through this whitelist. Keep scripts, build files
        # and the rest of the repository outside the public static surface.
        if urlsplit(self.path).path == '/':
            self.path = '/index.html'
        try:
            root = Path(self.directory).resolve()
            path = Path(self.translate_path(self.path)).resolve()
            rel = path.relative_to(root)
            page = str(rel) in ('index.html', 'lake.html')
            asset = len(rel.parts) > 1 and rel.parts[0] in ('src', 'vendor', 'assets')
            if (page or asset) and path.is_file():
                return super().send_head()
        except (ValueError, OSError):
            pass
        self.send_error(404, 'Not found')
        return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dev', action='store_true')
    parser.add_argument('--open', dest='open_browser', action=argparse.BooleanOptionalAction, default=True)
    args = parser.parse_args()
    root = SCENE if args.dev else DIST
    if not args.dev and not (root / '.airform-build').is_file():
        parser.error('Production build missing. Run python scripts/build.py first.')
    port = int(os.environ.get('AIRFORM_PORT') or (5174 if args.dev else 4173))
    url = f'http://127.0.0.1:{port}/'
    show = args.open_browser and not os.environ.get('AIRFORM_NO_OPEN')
    handler = partial(Preview, directory=str(root))
    try:
        server = ThreadingHTTPServer(('127.0.0.1', port), handler)
    except OSError as error:
        if args.open_browser:
            try:
                with urlopen(url, timeout=2) as response:
                    if response.headers.get('X-Airform-Project') == 'sakuramachi':
                        if show:
                            webbrowser.open(url)
                        return
            except (OSError, URLError):
                pass
        raise SystemExit(f'Cannot start AIRFORM at {url}: {error}') from error

    with server:
        server.dev = args.dev
        print(f'AIRFORM - {url}', flush=True)
        if show:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
