#!/usr/bin/env python3
"""Smoke tests for archive-api.py: run with `python3 -m unittest discover -s tools/server`."""

import http.client
import importlib.util
import json
import os
import tempfile
import threading
import unittest
import http.server
from http.server import ThreadingHTTPServer

_spec = importlib.util.spec_from_file_location("archive_api", os.path.join(os.path.dirname(__file__), "archive-api.py"))


def load_module(archive_dir: str, documents_dir: str):
    os.environ["ARCHIVE_DIR"] = archive_dir
    os.environ["DOCUMENTS_DIR"] = documents_dir
    module = importlib.util.module_from_spec(_spec)
    _spec.loader.exec_module(module)
    return module


class ArchiveApiTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.archive = os.path.join(self.tmp.name, "archive")
        self.documents = os.path.join(self.tmp.name, "documents")
        self.module = load_module(self.archive, self.documents)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), self.module.ArchiveHandler)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.tmp.cleanup()

    def request(self, method, path, body=None, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        connection.request(method, path, body=body, headers=headers or {})
        response = connection.getresponse()
        data = response.read()
        connection.close()
        return response.status, data

    def test_record_round_trip_leaves_no_temporary_file(self):
        record = {"id": "abc-123", "name": "Load", "revision": "r1"}
        status, _ = self.request("PUT", "/api/library/abc-123", json.dumps(record), {"Content-Type": "application/json"})
        self.assertEqual(status, 201)
        status, data = self.request("GET", "/api/library/abc-123")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(data), record)
        self.assertEqual(os.listdir(os.path.join(self.archive, "library")), ["abc-123.json"])

    def test_document_round_trip(self):
        status, _ = self.request("PUT", "/api/documents/308%20Win.json", '{"format": "x"}')
        self.assertEqual(status, 201)
        status, data = self.request("GET", "/api/documents/308%20Win.json")
        self.assertEqual((status, data), (200, b'{"format": "x"}'))

    def test_document_rename_moves_the_file(self):
        status, _ = self.request("PUT", "/api/documents/vecchio.json", '{"format": "x"}')
        self.assertEqual(status, 201)
        status, data = self.request("POST", "/api/documents/vecchio.json/rename",
                                    json.dumps({"name": "nuovo nome.json"}),
                                    {"Content-Type": "application/json"})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(data), {"name": "nuovo nome.json"})
        status, data = self.request("GET", "/api/documents/nuovo%20nome.json")
        self.assertEqual((status, data), (200, b'{"format": "x"}'))
        status, _ = self.request("GET", "/api/documents/vecchio.json")
        self.assertEqual(status, 404)

    def test_document_rename_refuses_a_taken_name_and_a_missing_file(self):
        self.request("PUT", "/api/documents/uno.json", "1")
        self.request("PUT", "/api/documents/due.json", "2")
        status, _ = self.request("POST", "/api/documents/uno.json/rename",
                                 json.dumps({"name": "due.json"}), {"Content-Type": "application/json"})
        self.assertEqual(status, 409)
        status, _ = self.request("POST", "/api/documents/manca.json/rename",
                                 json.dumps({"name": "tre.json"}), {"Content-Type": "application/json"})
        self.assertEqual(status, 404)
        status, _ = self.request("POST", "/api/documents/uno.json/rename",
                                 json.dumps({"name": "no extension"}), {"Content-Type": "application/json"})
        self.assertEqual(status, 400)
        self.assertEqual(sorted(os.listdir(self.documents)), ["due.json", "uno.json"])

    def test_llm_proxy_forwards_with_the_server_key_and_forced_model(self):
        seen = {}

        class UpstreamHandler(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                length = int(self.headers.get("Content-Length", "0"))
                seen["auth"] = self.headers.get("Authorization")
                seen["body"] = json.loads(self.rfile.read(length))
                payload = json.dumps({"choices": [{"message": {"content": '{"ranking": []}'}}]}).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

            def log_message(self, *args):
                pass

        upstream = ThreadingHTTPServer(("127.0.0.1", 0), UpstreamHandler)
        thread = threading.Thread(target=upstream.serve_forever, daemon=True)
        thread.start()
        os.environ["LLM_UPSTREAM"] = f"http://127.0.0.1:{upstream.server_address[1]}/v1"
        os.environ["LLM_API_KEY"] = "server-secret"
        os.environ["LLM_MODEL"] = "forced-model"
        try:
            status, data = self.request("POST", "/api/llm/chat/completions",
                                        json.dumps({"model": "client-model", "messages": [{"role": "user", "content": "hi"}]}),
                                        {"Content-Type": "application/json"})
        finally:
            upstream.shutdown()
            upstream.server_close()
        self.assertEqual(status, 200)
        self.assertEqual(seen["auth"], "Bearer server-secret")
        self.assertEqual(seen["body"]["model"], "forced-model")
        self.assertEqual(json.loads(data)["choices"][0]["message"]["content"], '{"ranking": []}')

    def test_llm_proxy_without_upstream_answers_503(self):
        os.environ.pop("LLM_UPSTREAM", None)
        status, _ = self.request("POST", "/api/llm/chat/completions",
                                 json.dumps({"messages": []}), {"Content-Type": "application/json"})
        self.assertEqual(status, 503)

    def test_oversized_declaration_is_refused_without_reading(self):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        connection.putrequest("PUT", "/api/library/big")
        connection.putheader("Content-Length", str(self.module.MAX_BODY + 1))
        connection.endheaders()
        response = connection.getresponse()
        self.assertEqual(response.status, 413)
        response.read()
        connection.close()


if __name__ == "__main__":
    unittest.main()
