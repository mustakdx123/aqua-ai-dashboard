"""Local development web server for the AQUA-AI dashboard (Windows friendly).

Serves this folder at http://localhost:8080 with:
  * correct JavaScript MIME types (Windows can report .js as text/plain,
    which stops the dashboard's JavaScript modules from loading), and
  * caching turned off, so edits show up on a normal reload.

Usage:
    python serve.py                 # http://localhost:8080, opens the browser
    python serve.py --port 8081     # another port
    python serve.py --lan           # also reachable from your phone on the same Wi-Fi
    python serve.py --no-browser    # do not open a browser window

Development only. This is not a production web server.
"""

import argparse
import functools
import http.server
import sys
import threading
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent


class DashboardHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".html": "text/html; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".mjs": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".svg": "image/svg+xml",
        ".md": "text/plain; charset=utf-8",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()


class DashboardServer(http.server.ThreadingHTTPServer):
    # On Windows, address reuse lets two servers share one port silently.
    # Turning it off makes a busy port fail with a clear message instead.
    allow_reuse_address = sys.platform != "win32"
    daemon_threads = True


def main():
    parser = argparse.ArgumentParser(description="Serve the AQUA-AI dashboard locally.")
    parser.add_argument("--port", type=int, default=8080, help="port number (default 8080)")
    parser.add_argument("--lan", action="store_true", help="allow other devices on your network to connect")
    parser.add_argument("--no-browser", action="store_true", help="do not open the browser automatically")
    args = parser.parse_args()

    host = "0.0.0.0" if args.lan else "127.0.0.1"
    handler = functools.partial(DashboardHandler, directory=str(ROOT))
    try:
        server = DashboardServer((host, args.port), handler)
    except OSError as exc:
        print(f"Could not start the server on port {args.port}: {exc}")
        print(f"Another program may be using that port. Try: python serve.py --port {args.port + 1}")
        return 1

    url = f"http://localhost:{args.port}/"
    print("AQUA-AI dashboard (development server)")
    print(f"  Serving folder: {ROOT}")
    print(f"  Open:           {url}")
    if args.lan:
        print(f"  Phone/LAN:      http://<this computer's IPv4 address>:{args.port}/  (find it with: ipconfig)")
        print("  Windows may ask to allow Python through the firewall; allow it on Private networks only.")
    print("  Press Ctrl+C to stop.")

    if not args.no_browser:
        threading.Timer(0.8, webbrowser.open, args=(url,)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
