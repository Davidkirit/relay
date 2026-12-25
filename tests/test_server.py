import http.client
import json
import threading
import unittest
from http.server import ThreadingHTTPServer

from engine.desks import Desks
from engine.server import make_handler

JSON = {"Content-Type": "application/json"}


class Case(unittest.TestCase):
    public_host = None

    def setUp(self):
        self.desks = Desks(public=bool(self.public_host), limit=2)
        handler = make_handler(self.desks, self.public_host)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def ask(self, method, path, headers=None, body=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        self.addCleanup(connection.close)
        connection.request(method, path, body, headers or {})
        reply = connection.getresponse()
        self.cookie = (reply.getheader("Set-Cookie") or "").split(";")[0]
        return reply.status, reply.read()


class Local(Case):
    def test_serves_the_page_and_state(self):
        self.assertEqual(self.ask("GET", "/")[0], 200)
        status, body = self.ask("GET", "/api/state")
        self.assertEqual((status, json.loads(body)["run"]), (200, None))

    def test_does_not_serve_other_files(self):
        for path in ("/../README.md", "/../.relay/testnet.json", "/nope.js"):
            self.assertEqual(self.ask("GET", path)[0], 404)

    def test_other_sites_cannot_use_it(self):
        evil = {**JSON, "Origin": "https://evil.example"}
        self.assertEqual(self.ask("POST", "/api/start", evil, "{}")[0], 403)
        self.assertEqual(self.ask("POST", "/api/start", {}, "{}")[0], 403)
        self.assertEqual(self.ask("GET", "/api/state", {"Host": "evil.example"})[0], 403)

    def test_kill_without_a_run(self):
        self.assertEqual(self.ask("POST", "/api/kill", JSON, "{}")[0], 409)


class Public(Case):
    public_host = "relay.example"

    def visit(self, method, path, cookie="", body=None):
        headers = {**JSON, "Host": self.public_host, "Cookie": cookie}
        return self.ask(method, path, headers, body)

    def start(self, body="{}"):
        """A new visitor starts a job. Returns the status, reply and their cookie."""
        self.visit("GET", "/api/state")
        cookie = self.cookie
        status, reply = self.visit("POST", "/api/start", cookie, body)
        desk = self.desks.visitors.get(cookie.split("=")[-1])
        if desk:
            self.addCleanup(desk.run._stop_process)
        return status, json.loads(reply), cookie

    def wait_for_agent(self, cookie):
        desk = self.desks.visitors[cookie.split("=")[1]]
        for _ in range(100):
            if desk.run.process:
                return
            threading.Event().wait(0.05)
        self.fail("The agent never started.")

    def test_only_its_own_address_works(self):
        self.assertEqual(self.visit("GET", "/")[0], 200)
        self.assertEqual(self.ask("GET", "/")[0], 403)
        self.assertEqual(self.ask("GET", "/healthz")[0], 200)
        evil = {**JSON, "Host": self.public_host, "Origin": "https://evil.example"}
        self.assertEqual(self.ask("POST", "/api/start", evil, "{}")[0], 403)

    def test_visitors_cannot_touch_each_others_runs(self):
        _, _, first = self.start()
        _, _, second = self.start()
        self.wait_for_agent(first)
        self.wait_for_agent(second)
        self.assertEqual(self.visit("POST", "/api/kill", first, "{}")[0], 200)
        states = [json.loads(self.visit("GET", "/api/state", c)[1])["run"]["agents"]["agent-a"]["state"]
                  for c in (first, second)]
        self.assertEqual(states, ["silent", "working"])
        self.assertEqual(self.visit("POST", "/api/kill", "", "{}")[0], 409)
        folders = {d.run.folder for d in self.desks.visitors.values()}
        self.assertEqual(len(folders), 2)

    def test_there_is_a_limit(self):
        self.assertEqual([self.start()[0] for _ in range(3)], [200, 200, 409])

    def test_practice_only(self):
        status, reply, _ = self.start('{"testnet": true}')
        self.assertEqual((status, reply["error"]), (409, "This site only offers practice runs."))
        self.assertFalse(json.loads(self.visit("GET", "/api/state")[1])["testnet_ready"])
