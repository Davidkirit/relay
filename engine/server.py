"""The dashboard's local server:  python3 -m engine.server"""
import argparse
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from engine import verifier
from engine.chain import ChainError, PracticeChain
from engine.run import Run
from engine.testnet import CONFIG, TestnetChain

WEB = Path(__file__).resolve().parent.parent / "web"
TYPES = {".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".woff2": "font/woff2"}


class Desk:
    """Holds the one run the dashboard shows."""

    def __init__(self):
        self.lock = threading.Lock()
        self.run = self.thread = None

    def start(self, testnet, wrong_first):
        with self.lock:
            if self.thread and self.thread.is_alive():
                raise ChainError("Busy", "A job is already running.")
            chain = TestnetChain() if testnet else PracticeChain()
            self.run = Run(chain, wrong_first=wrong_first)
            self.thread = threading.Thread(target=self.run.execute, daemon=True)
            self.thread.start()

    def state(self):
        run = self.run
        return {
            "testnet_ready": CONFIG.exists(),
            "running": bool(self.thread and self.thread.is_alive()),
            "task": verifier.load_task(),
            "run": run.view.snapshot() if run else None,
        }


def make_handler(desk):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def reply(self, status, body, kind="application/json"):
            raw = body if isinstance(body, bytes) else json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", f"{kind}; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(raw)

        def is_local(self):
            """Stops other websites from reaching this server through the browser."""
            host = self.headers.get("Host", "")
            origin = self.headers.get("Origin")
            port = self.server.server_address[1]
            return host in (f"127.0.0.1:{port}", f"localhost:{port}") and origin in (
                None, f"http://{host}")

        def do_GET(self):
            if not self.is_local():
                return self.reply(403, {"error": "Local use only."})
            path = self.path.split("?")[0]
            if path == "/api/state":
                return self.reply(200, desk.state())
            file = (WEB / (path.lstrip("/") or "index.html")).resolve()
            if WEB not in file.parents or not file.is_file() or file.suffix not in TYPES:
                return self.reply(404, {"error": "Not found."})
            return self.reply(200, file.read_bytes(), TYPES[file.suffix])

        def do_POST(self):
            if not self.is_local() or self.headers.get("Content-Type") != "application/json":
                return self.reply(403, {"error": "Local use only."})
            try:
                size = min(int(self.headers.get("Content-Length") or 0), 10_000)
                body = json.loads(self.rfile.read(size) or b"{}")
                if not isinstance(body, dict):
                    raise ValueError
            except ValueError:
                return self.reply(400, {"error": "Bad request."})
            if self.path == "/api/start":
                try:
                    desk.start(bool(body.get("testnet")), bool(body.get("wrong_first")))
                except ChainError as error:
                    return self.reply(409, {"error": str(error)})
                return self.reply(200, desk.state())
            if self.path == "/api/kill":
                if desk.run and desk.run.kill_agent():
                    return self.reply(200, desk.state())
                return self.reply(409, {"error": "No agent is running."})
            return self.reply(404, {"error": "Not found."})

    return Handler


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8420)
    port = parser.parse_args().port
    server = ThreadingHTTPServer(("127.0.0.1", port), make_handler(Desk()))
    print(f"RELAY is at http://127.0.0.1:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
