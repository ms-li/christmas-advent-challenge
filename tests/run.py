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

legacy_html = subprocess.check_output(
    ["git", "show", "7b2aac95e2e5a3ba61ccebd7953011056aba4130:index.html"],
    cwd=ROOT, text=True,
)
APPROVED_CARDS = json.loads(legacy_html.split("const BANK=", 1)[1].split(";\nconst PICTURE_ILLUSTRATIONS=", 1)[0])
finished = threading.Event()
results = []


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/cards.js":
            # The legacy Classroom suite checks the exact teacher wording.
            # Serve its fixture on this temporary loopback-only test server.
            cards = APPROVED_CARDS
            script = ("const BANK = " + json.dumps(cards) + ";\n"
                      "window.classroomTestNotes = BANK.map(card => card[4]);").encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript")
            self.end_headers()
            self.wfile.write(script)
            return
        if path == "/tests/game.js":
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript")
            self.end_headers()
            self.wfile.write((ROOT / "tests/game.js").read_bytes())
            return
        if path == "/tests/":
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
    ("127.0.0.1", 0), functools.partial(Handler, directory=ROOT / "dist")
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
