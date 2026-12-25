import http.client
import json
import threading
import unittest
from http.server import ThreadingHTTPServer

from engine.server import Desk, make_handler


class Server(unittest.TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(Desk()))
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def ask(self, method, path, headers=None, body=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        self.addCleanup(connection.close)
        connection.request(method, path, body, headers or {})
        reply = connection.getresponse()
        return reply.status, reply.read()

    def test_serves_the_page_and_state(self):
        self.assertEqual(self.ask("GET", "/")[0], 200)
        status, body = self.ask("GET", "/api/state")
        self.assertEqual((status, json.loads(body)["run"]), (200, None))

    def test_does_not_serve_other_files(self):
        for path in ("/../README.md", "/../.relay/testnet.json", "/nope.js"):
            self.assertEqual(self.ask("GET", path)[0], 404)

    def test_other_sites_cannot_use_it(self):
        json_type = {"Content-Type": "application/json"}
        evil = {**json_type, "Origin": "https://evil.example"}
        self.assertEqual(self.ask("POST", "/api/start", evil, "{}")[0], 403)
        self.assertEqual(self.ask("POST", "/api/start", {}, "{}")[0], 403)
        self.assertEqual(self.ask("GET", "/api/state", {"Host": "evil.example"})[0], 403)

    def test_kill_without_a_run(self):
        status, _ = self.ask("POST", "/api/kill", {"Content-Type": "application/json"}, "{}")
        self.assertEqual(status, 409)
