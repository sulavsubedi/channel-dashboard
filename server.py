"""Runs the dashboard on this computer only (http://127.0.0.1:8765).

Serves the page, saves what you tick or type, and fetches fresh numbers.
Nothing here is reachable from another device.
"""
import http.server
import json
import os
import sys
import threading
import webbrowser
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import collect  # noqa: E402
import publish  # noqa: E402
import scan  # noqa: E402

HERE, PORT = collect.HERE, int(os.environ.get("PORT", 8765))
HOSTS = {"127.0.0.1:%d" % PORT, "localhost:%d" % PORT}
TYPES = {".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
         ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml"}
SAVEABLE = {"config": "config.json", "stats": "stats.json", "board": "board.json"}
LOCK = threading.Lock()


class Handler(http.server.BaseHTTPRequestHandler):
    def send(self, status, body=b"", kind="application/json"):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", kind + ("; charset=utf-8" if not kind.startswith("image/p") and kind != "image/webp" else ""))
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def trusted(self):
        return self.headers.get("Host") in HOSTS

    def do_GET(self):
        if not self.trusted():
            return self.send(403)
        path = self.path.split("?")[0]
        if path == "/api/state":
            with LOCK:
                state = {name: collect.load(file, {}) for name, file in SAVEABLE.items()}
            return self.send(200, {**state, "canPublish": publish.ready()})
        target = (HERE / (path.lstrip("/") or "index.html")).resolve()
        if HERE not in target.parents or target.suffix not in TYPES or not target.is_file():
            return self.send(404)
        self.send(200, target.read_bytes(), TYPES[target.suffix])

    do_HEAD = do_GET

    def do_POST(self):
        # The custom header can't be sent by another website without permission, so other pages can't post here.
        if not self.trusted() or self.headers.get("X-Dashboard") != "1":
            return self.send(403)
        size = int(self.headers.get("Content-Length") or 0)
        if size > 2_000_000:
            return self.send(413)
        try:
            body = json.loads(self.rfile.read(size) or b"{}")
        except ValueError:
            return self.send(400)

        if self.path == "/api/save":
            file, value = SAVEABLE.get(body.get("name")), body.get("value")
            if not file or not isinstance(value, dict):
                return self.send(400)
            with LOCK:
                collect.save(file, value)
            return self.send(200, {"ok": True})

        if self.path == "/api/refresh":
            with LOCK:
                scan.run()
                return self.send(200, collect.run())

        if self.path == "/api/publish":
            with LOCK:
                try:
                    return self.send(200, publish.run())
                except Exception as error:
                    print("Couldn't update the web page:", error, flush=True)
                    return self.send(502, {"ok": False})

        if self.path == "/api/folder":
            video = next((v for v in collect.load("board.json", {}).get("videos", []) if v["id"] == body.get("id")), None)
            folder = (scan.PROJECT / video["folder"]).resolve() if video else None
            if not folder or scan.PROJECT not in folder.parents or not folder.is_dir():
                return self.send(404)
            os.startfile(folder)  # opens it in File Explorer
            return self.send(200, {"ok": True})

        self.send(404)

    def log_message(self, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address = False  # on Windows, reuse would let two copies run at once
    daemon_threads = True


if __name__ == "__main__":
    scan.run()
    try:
        server = Server(("127.0.0.1", PORT), Handler)
    except OSError:
        server = None  # already running, so just open the page
    address = "http://127.0.0.1:%d" % PORT
    if "--open" in sys.argv:
        webbrowser.open(address)
    if server:
        print("Dashboard is running at", address, flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
