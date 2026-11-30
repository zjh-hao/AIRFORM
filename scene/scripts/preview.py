"""Serve the prebuilt town on Windows systems with Python and no Node on PATH."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen
import webbrowser


DIST = Path(__file__).resolve().parents[1] / "dist"


class Preview(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".glb": "model/gltf-binary",
    }

    def end_headers(self):
        self.send_header("X-Airform-Project", "sakuramachi")
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def list_directory(self, path):
        self.send_error(404)
        return None


def open_browser(url):
    if not os.environ.get("AIRFORM_NO_OPEN"):
        webbrowser.open(url)


def main():
    if not (DIST / ".airform-build").is_file():
        raise SystemExit("Production build missing. Run node scripts/build.mjs first.")
    port = int(os.environ.get("AIRFORM_PORT", "4173"))
    url = f"http://127.0.0.1:{port}/"
    handler = partial(Preview, directory=str(DIST))
    try:
        server = ThreadingHTTPServer(("127.0.0.1", port), handler)
    except OSError as error:
        try:
            with urlopen(url, timeout=2) as response:
                if response.headers.get("X-Airform-Project") == "sakuramachi":
                    open_browser(url)
                    return
        except (OSError, URLError):
            pass
        raise SystemExit(f"Cannot start AIRFORM at {url}: {error}") from error

    with server:
        print(f"AIRFORM - {url}", flush=True)
        open_browser(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()

