"""Run the browser checks with Python 3 and a local Firefox installation."""

import functools
import http.server
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading

ROOT = Path(__file__).resolve().parents[1]
FIREFOX = os.environ.get("FIREFOX") or shutil.which("firefox")
if not FIREFOX:
    mac_firefox = Path("/Applications/Firefox.app/Contents/MacOS/firefox")
    if mac_firefox.is_file():
        FIREFOX = str(mac_firefox)
if not FIREFOX:
    raise SystemExit("Install Firefox or set FIREFOX to its executable.")

finished = threading.Event()
results = []


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split("?", 1)[0] == "/tests/":
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(b'<!doctype html><meta charset="utf-8"><title>Advent checks</title>'
                             b'<script src="/tests/game.js" defer></script>')
            return
        super().do_GET()

    def do_POST(self):
        if self.path != "/results":
            self.send_error(404)
            return
        results.extend(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
        self.send_response(204)
        self.end_headers()
        finished.set()

    def log_message(self, *_):
        pass


with http.server.ThreadingHTTPServer(
    ("127.0.0.1", 0), functools.partial(Handler, directory=ROOT)
) as server, tempfile.TemporaryDirectory() as profile:
    if "--reduced-motion" in sys.argv:
        Path(profile, "user.js").write_text('user_pref("ui.prefersReducedMotion", 1);\n')
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/tests/"
    if "--reduced-motion" in sys.argv:
        url += "?reduced-motion"

    with subprocess.Popen([FIREFOX, "--headless", "--no-remote", "--profile", profile, url]) as browser:
        try:
            if not finished.wait(30):
                raise SystemExit("Firefox did not report test results within 30 seconds.")
        finally:
            if browser.poll() is None:
                browser.terminate()
                browser.wait(timeout=10)
        server.shutdown()

for result in results:
    print(result)
raise SystemExit(not results or any(result.startswith("FAIL") for result in results))
