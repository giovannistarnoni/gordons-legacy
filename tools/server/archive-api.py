#!/usr/bin/env python3
"""
The archive API: the user's loads, guns, own components and warehouse as JSON records on the
server, so that one archive serves every browser instead of living in each one's IndexedDB
(docs/PROGRESS.md, Decisions).

Served by balistica-archive.service on 127.0.0.1:8787; Caddy proxies `/api/*` to it.

    GET    /api/health           → liveness, and the stores it holds
    GET    /api/library          → every record of the store, as a list
    GET    /api/library/<id>     → one record, or 404
    PUT    /api/library/<id>     → write the record (the body is the record)
    DELETE /api/library/<id>     → remove it

A PUT may carry `X-Expected-Revision`: the revision of the record as it was read (an empty value means
none was stored), and the write is refused with 409 when the stored record has moved on since. That is
the compare-and-swap behind the app's revision checks (#32), between devices instead of tabs; without
the header the write is unconditional.

Records live one file each under $ARCHIVE_DIR/<store>/<id>.json. A write is a temporary file flushed
and fsynced, then renamed into place (file and directory), so a reader never sees half a record and a
crash leaves the old one; one lock guards the directory, which is ample on a LAN serving a handful of
browsers. Bodies are capped at 8 MiB.

The documents are the same archive seen as files: every load the app saves is also written to
$DOCUMENTS_DIR as a JSON file, and the app's Open-from-archive lists, reads, writes and removes them.

    GET    /api/documents             → every file, as {name, size, modified}
    GET    /api/documents/<name>      → the file's text, or 404
    PUT    /api/documents/<name>      → write the file (the body is its text)
    POST   /api/documents/<name>/rename → rename it (the body is {"name": "<new name>"})
    DELETE /api/documents/<name>      → remove it
"""

import json
import os
import re
import threading
import urllib.error
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

ARCHIVE_DIR = os.environ.get("ARCHIVE_DIR", "/srv/balistica/archive")
DOCUMENTS_DIR = os.environ.get("DOCUMENTS_DIR", "/srv/balistica/documents")
STORES = ("library", "firearms", "components", "inventory", "sessions")
PORT = int(os.environ.get("PORT", "8787"))
# A load or a record is a few kilobytes, photos included; 8 MiB is room to spare and a bound, so a
# declared length is never read without limit into memory.
MAX_BODY = 8 * 1024 * 1024
# The LLM proxy (POST /api/llm/chat/completions) forwards a ranking request to an
# OpenAI-compatible upstream whose key lives only in this server's environment (LLM_API_KEY,
# from /etc/balistica/llm.env): the browser calls the proxy and never sees the key. An
# unconfigured upstream (LLM_UPSTREAM unset) answers 503 and the app falls back to its local
# ranking. LLM_MODEL, when set, replaces whatever model the client asked for.
LLM_MAX_BODY = 1024 * 1024
LLM_TIMEOUT = 120

# Record ids are the app's UUIDs; the check also keeps a path out of the file system.
ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
# Document names are the load's name plus .json: letters, digits, spaces and the punctuation a
# handloader types, no slashes and no leading dot, so the name can only ever be one file in the folder.
# Comma included: European calibre names use it as a decimal separator (6,5 Creedmoor).
NAME = re.compile(r"[A-Za-z0-9 ., _()'\-]{1,120}\.json")
LOCK = threading.Lock()


def record_path(store: str, record_id: str) -> str:
    return os.path.join(ARCHIVE_DIR, store, record_id + ".json")


def read_record(store: str, record_id: str):
    """The record stored under the id, or None when there is none or the file is damaged."""
    try:
        with open(record_path(store, record_id), encoding="utf-8") as handle:
            return json.load(handle)
    except FileNotFoundError:
        return None
    except (json.JSONDecodeError, OSError):
        return None


def _fsync_directory(directory: str) -> None:
    """Flushes the directory entry, so the rename survives a power loss, not just the process."""
    try:
        descriptor = os.open(directory, os.O_RDONLY | getattr(os, "O_DIRECTORY", 0))
    except OSError:
        return
    try:
        os.fsync(descriptor)
    except OSError:
        pass
    finally:
        os.close(descriptor)


def atomic_write(path: str, write) -> None:
    """Writes `path` through a temporary file renamed into place, flushed to disk first.

    A reader never sees a half-written file, and after the rename the file's bytes and its directory
    entry are both on stable storage, so a crash between the two leaves the old file, not a hole.
    """
    os.makedirs(os.path.dirname(path), exist_ok=True)
    temporary = path + ".tmp"
    with open(temporary, "w", encoding="utf-8") as handle:
        write(handle)
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temporary, path)
    _fsync_directory(os.path.dirname(path))


def write_record(store: str, record_id: str, record) -> None:
    def write(handle) -> None:
        json.dump(record, handle, ensure_ascii=False, indent=1)
        handle.write("\n")

    atomic_write(record_path(store, record_id), write)


def list_records(store: str) -> list:
    directory = os.path.join(ARCHIVE_DIR, store)
    records = []
    names = sorted(os.listdir(directory)) if os.path.isdir(directory) else []
    for name in names:
        if not name.endswith(".json"):
            continue
        try:
            with open(os.path.join(directory, name), encoding="utf-8") as handle:
                record = json.load(handle)
        except (json.JSONDecodeError, OSError):
            continue  # damaged on disk: left out, as a bad record is left out of the app's list
        if isinstance(record, dict) and isinstance(record.get("id"), str):
            records.append(record)
    return records


def revision_of(record) -> str | None:
    """The revision of a record read without trusting its shape, as the app reads it."""
    revision = record.get("revision") if isinstance(record, dict) else None
    return revision if isinstance(revision, str) else None


def document_path(name: str) -> str:
    return os.path.join(DOCUMENTS_DIR, name)


def list_documents() -> list:
    """Every file of the documents folder, as {name, size, modified}."""
    documents = []
    names = sorted(os.listdir(DOCUMENTS_DIR)) if os.path.isdir(DOCUMENTS_DIR) else []
    for name in names:
        if not NAME.fullmatch(name):
            continue
        try:
            stat = os.stat(document_path(name))
        except OSError:
            continue  # gone between the listing and the stat
        documents.append({
            "name": name,
            "size": stat.st_size,
            "modified": datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
        })
    return documents


class ArchiveHandler(BaseHTTPRequestHandler):
    server_version = "balistica-archive/1"

    def do_GET(self):
        parts = _parts(self.path)
        if parts == ["api", "health"]:
            return self._json(200, {"ok": True, "stores": list(STORES)})
        if parts == ["api", "documents"]:
            with LOCK:
                return self._json(200, list_documents())
        if len(parts) == 3 and parts[1] == "documents" and NAME.fullmatch(parts[2]):
            with LOCK:
                try:
                    with open(document_path(parts[2]), encoding="utf-8") as handle:
                        text = handle.read()
                except FileNotFoundError:
                    return self._json(404, {"error": "no document stored under that name"})
                except (OSError, UnicodeDecodeError):
                    return self._json(500, {"error": "the document could not be read"})
            self._send(200, text.encode("utf-8"), "application/json")
            return None
        if len(parts) == 2 and parts[1] in STORES:
            with LOCK:
                return self._json(200, list_records(parts[1]))
        if len(parts) == 3 and parts[1] in STORES and ID.fullmatch(parts[2]):
            with LOCK:
                record = read_record(parts[1], parts[2])
            if record is None:
                return self._json(404, {"error": "no record stored under that id"})
            return self._json(200, record)
        return self._json(404, {"error": "not found"})

    def do_POST(self):
        parts = _parts(self.path)
        if parts == ["api", "llm", "chat", "completions"]:
            return self._llm_chat()
        if len(parts) == 4 and parts[1] == "documents" and parts[3] == "rename" and NAME.fullmatch(parts[2]):
            return self._rename_document(parts[2])
        return self._json(404, {"error": "not found"})

    def _rename_document(self, name: str):
        """Renames one file in place: the bytes never move through the network, and a name already
        taken is refused rather than overwritten."""
        body, too_large = self._read_body()
        if too_large:
            return self._json(413, {"error": "the body is larger than the archive accepts"})
        try:
            payload = json.loads(body) if body is not None else None
        except (ValueError, json.JSONDecodeError):
            return self._json(400, {"error": "a JSON body is required"})
        target = payload.get("name") if isinstance(payload, dict) else None
        if not isinstance(target, str) or not NAME.fullmatch(target):
            return self._json(400, {"error": "the new name must be a document name"})
        if target == name:
            return self._json(200, {"name": name})
        with LOCK:
            source = document_path(name)
            if not os.path.isfile(source):
                return self._json(404, {"error": "no document stored under that name"})
            if os.path.exists(document_path(target)):
                return self._json(409, {"error": "a document already has that name"})
            os.rename(source, document_path(target))
            _fsync_directory(DOCUMENTS_DIR)
        return self._json(200, {"name": target})

    def _llm_chat(self):
        """Forwards one chat-completions request to the configured upstream, key server-side.

        Only the shape the app sends is forwarded: a JSON body with a `messages` list. The
        upstream's status and body come back verbatim, so the app's own validation of the answer
        (known candidate ids only) still decides what it trusts.
        """
        upstream = os.environ.get("LLM_UPSTREAM", "").rstrip("/")
        if not upstream:
            return self._json(503, {"error": "the LLM upstream is not configured on this server"})
        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self._json(400, {"error": "a JSON body is required"})
        if length <= 0 or length > LLM_MAX_BODY:
            return self._json(413, {"error": "the body is larger than the LLM proxy accepts"})
        try:
            payload = json.loads(self.rfile.read(length))
        except (ValueError, json.JSONDecodeError):
            return self._json(400, {"error": "a JSON body is required"})
        if not isinstance(payload, dict) or not isinstance(payload.get("messages"), list):
            return self._json(400, {"error": "a chat request with messages is required"})
        if os.environ.get("LLM_MODEL"):
            payload["model"] = os.environ["LLM_MODEL"]
        headers = {"Content-Type": "application/json"}
        if os.environ.get("LLM_API_KEY"):
            headers["Authorization"] = f"Bearer {os.environ['LLM_API_KEY']}"
        request = urllib.request.Request(
            upstream + "/chat/completions", data=json.dumps(payload).encode("utf-8"),
            headers=headers, method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=LLM_TIMEOUT) as response:
                return self._send(response.status, response.read(), "application/json")
        except urllib.error.HTTPError as error:
            return self._send(error.code, error.read(), "application/json")
        except (urllib.error.URLError, OSError, TimeoutError):
            return self._json(502, {"error": "the LLM upstream did not answer"})

    def do_PUT(self):
        parts = _parts(self.path)
        if len(parts) == 3 and parts[1] == "documents" and NAME.fullmatch(parts[2]):
            name = parts[2]
            body, too_large = self._read_body()
            if too_large:
                return self._json(413, {"error": "the body is larger than the archive accepts"})
            if body is None:
                return self._json(400, {"error": "a text body is required"})
            try:
                text = body.decode("utf-8")
            except UnicodeDecodeError:
                return self._json(400, {"error": "a text body is required"})
            with LOCK:
                os.makedirs(DOCUMENTS_DIR, exist_ok=True)
                path = document_path(name)
                existed = os.path.exists(path)
                atomic_write(path, lambda handle: handle.write(text))
            self._send(200 if existed else 201, b"", "application/json")
            return None
        if len(parts) != 3 or parts[1] not in STORES or not ID.fullmatch(parts[2]):
            return self._json(404, {"error": "not found"})
        store, record_id = parts[1], parts[2]
        body, too_large = self._read_body()
        if too_large:
            return self._json(413, {"error": "the body is larger than the archive accepts"})
        try:
            record = json.loads(body) if body is not None else None
        except (ValueError, json.JSONDecodeError):
            return self._json(400, {"error": "a JSON body is required"})
        if not isinstance(record, dict) or record.get("id") != record_id:
            return self._json(400, {"error": "the record's id must be the one in the path"})
        expected = self.headers.get("X-Expected-Revision")  # None: unconditional write
        with LOCK:
            stored = read_record(store, record_id)
            if expected is not None:
                # An empty expectation means the record must not be stored; else its revision must still be it.
                moved = stored is not None if expected == "" else revision_of(stored) != expected
                if moved:
                    return self._json(409, {"error": "the record changed since it was read"})
            write_record(store, record_id, record)
        return self._json(200 if stored is not None else 201, record)

    def do_DELETE(self):
        parts = _parts(self.path)
        if len(parts) == 3 and parts[1] == "documents" and NAME.fullmatch(parts[2]):
            with LOCK:
                path = document_path(parts[2])
                if os.path.exists(path):
                    os.remove(path)
            self.send_response(204)
            self.end_headers()
            return None
        if len(parts) != 3 or parts[1] not in STORES or not ID.fullmatch(parts[2]):
            return self._json(404, {"error": "not found"})
        store, record_id = parts[1], parts[2]
        with LOCK:
            path = record_path(store, record_id)
            if os.path.exists(path):
                os.remove(path)
        self.send_response(204)
        self.end_headers()

    def _read_body(self):
        """The request body, or `(None, False)` when there is none, `(None, True)` when over the cap.

        The length is checked before a byte is read, so an unbounded declaration cannot fill memory.
        """
        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return None, False
        if length < 0:
            return None, False
        if length > MAX_BODY:
            return None, True
        return self.rfile.read(length), False

    def _send(self, status: int, body: bytes, content_type: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _json(self, status: int, value) -> None:
        self._send(status, json.dumps(value, ensure_ascii=False).encode("utf-8"), "application/json")


def _parts(path: str) -> list[str]:
    # The path arrives unquoted from the wire; a name with a space in it arrives as %20.
    return [unquote(part) for part in urlparse(path).path.split("/") if part]


def main():
    for store in STORES:
        os.makedirs(os.path.join(ARCHIVE_DIR, store), exist_ok=True)
    os.makedirs(DOCUMENTS_DIR, exist_ok=True)
    server = ThreadingHTTPServer(("127.0.0.1", PORT), ArchiveHandler)
    print(f"balistica-archive listening on 127.0.0.1:{PORT}, archive in {ARCHIVE_DIR}")
    server.serve_forever()


if __name__ == "__main__":
    main()