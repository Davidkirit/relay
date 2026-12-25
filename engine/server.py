"""The dashboard's server:  python3 -m engine.server

It only answers this computer, unless RELAY_HOST (or Render's own
RENDER_EXTERNAL_HOSTNAME) names the public address it is served from.
"""
import argparse
import json
import os
import re
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from engine.chain import ChainError
from engine.desks import Desks

WEB = Path(__file__).resolve().parent.parent / "web"
TYPES = {".html": "text/html", ".css": "text/css", ".js": "text/javascript",
         ".svg": "image/svg+xml", ".woff2": "font/woff2"}


def make_handler(desks, public_host=None):
    class Handler(BaseHTTPRequestHandler):
        timeout = 20  # Seconds a silent connection may hold a thread.

        def log_message(self, *_):
            pass

        def reply(self, status, body, kind="application/json", cache="no-store"):
            raw = body if isinstance(body, bytes) else json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", f"{kind}; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", cache)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "DENY")
            if self.new_cookie:
                self.send_header("Set-Cookie", self.new_cookie)
            self.end_headers()
            self.wfile.write(raw)

        def allowed(self):
            """Stops other websites from using this server through a visitor's browser."""
            host = self.headers.get("Host", "")
            origin = self.headers.get("Origin")
            if public_host:
                return host == public_host and origin in (None, f"https://{host}")
            port = self.server.server_address[1]
            return host in (f"127.0.0.1:{port}", f"localhost:{port}") and origin in (
                None, f"http://{host}")

        def visitor(self):
            """The id in the visitor's cookie. Gives them one if they have none."""
            if not public_host:
                return None
            try:
                found = SimpleCookie(self.headers.get("Cookie", "")).get("relay")
            except CookieError:
                found = None
            if found and re.fullmatch(r"[\w-]{32}", found.value):
                return found.value
            name = desks.new_visitor()
            self.new_cookie = f"relay={name}; Path=/; HttpOnly; Secure; SameSite=Lax"
            return name

        def do_GET(self):
            self.new_cookie = None
            path = self.path.split("?")[0]
            if path == "/healthz":
                return self.reply(200, {"ok": True})
            if not self.allowed():
                return self.reply(403, {"error": "Wrong address."})
            if path == "/api/state":
                return self.reply(200, desks.find(self.visitor()).state())
            file = (WEB / (path.lstrip("/") or "index.html")).resolve()
            if WEB not in file.parents or not file.is_file() or file.suffix not in TYPES:
                return self.reply(404, {"error": "Not found."})
            vendored = WEB / "vendor" in file.parents
            return self.reply(200, file.read_bytes(), TYPES[file.suffix],
                              "public, max-age=86400" if vendored else "no-store")

        def do_POST(self):
            self.new_cookie = None
            if not self.allowed() or self.headers.get("Content-Type") != "application/json":
                return self.reply(403, {"error": "Wrong address."})
            try:
                size = max(0, min(int(self.headers.get("Content-Length") or 0), 10_000))
                body = json.loads(self.rfile.read(size) or b"{}")
                if not isinstance(body, dict):
                    raise ValueError
            except ValueError:
                return self.reply(400, {"error": "Bad request."})
            visitor = self.visitor()
            if self.path == "/api/start":
                try:
                    desks.start(visitor, bool(body.get("testnet")), bool(body.get("wrong_first")))
                except ChainError as error:
                    return self.reply(409, {"error": error.detail or error.name})
                return self.reply(200, desks.find(visitor).state())
            if self.path == "/api/kill":
                desk = desks.find(visitor)
                if desk.run and desk.run.kill_agent():
                    return self.reply(200, desk.state())
                return self.reply(409, {"error": "No agent is running."})
            return self.reply(404, {"error": "Not found."})

    return Handler


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", 8420)))
    port = parser.parse_args().port
    public_host = os.environ.get("RELAY_HOST") or os.environ.get("RENDER_EXTERNAL_HOSTNAME")
    desks = Desks(public=bool(public_host), limit=int(os.environ.get("RELAY_MAX_RUNS", 4)))
    address = "0.0.0.0" if public_host else "127.0.0.1"
    server = ThreadingHTTPServer((address, port), make_handler(desks, public_host))
    where = f"https://{public_host}" if public_host else f"http://127.0.0.1:{port}"
    print(f"RELAY is at {where}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
