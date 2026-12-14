import http.server
import json
import re
import ssl
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from xml.sax.saxutils import escape

BUCKET = Path("/tmp/backup-bucket")
BUCKET.mkdir(exist_ok=True)
OBJECT = re.compile(r"/backup-smoke/zonallm/v1/(\d{4}-\d{2}-\d{2}\.tar)")


class Fixture(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, code, body=b"", content_type="application/xml"):
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def object_path(self):
        match = OBJECT.fullmatch(urlsplit(self.path).path)
        return BUCKET / match[1] if match else None

    def authenticated(self):
        if self.headers.get("Authorization", "").startswith("AWS4-HMAC-SHA256 "):
            return True
        self.reply(403, b"<Error><Code>AccessDenied</Code></Error>")
        return False

    def do_GET(self):
        if self.path == "/health":
            self.reply(200)
            return
        if not self.authenticated():
            return
        url = urlsplit(self.path)
        if url.path.rstrip("/") == "/backup-smoke" and parse_qs(url.query).get("list-type") == ["2"]:
            contents = "".join(
                f"<Contents><Key>zonallm/v1/{escape(entry.name)}</Key></Contents>"
                for entry in sorted(BUCKET.glob("*.tar"))
            )
            self.reply(200, f"<ListBucketResult><IsTruncated>false</IsTruncated>{contents}</ListBucketResult>".encode())
            return
        key = self.object_path()
        if key is None or not key.is_file():
            self.reply(404, b"<Error><Code>NoSuchKey</Code></Error>")
            return
        self.reply(200, key.read_bytes(), "application/x-tar")

    def do_PUT(self):
        if not self.authenticated():
            return
        key = self.object_path()
        size = int(self.headers.get("Content-Length", "0"))
        if key is None or not 0 < size < 8 * 1024 * 1024:
            self.reply(400)
            return
        temporary = key.with_suffix(".tmp")
        temporary.write_bytes(self.rfile.read(size))
        temporary.replace(key)
        self.reply(200)

    def do_DELETE(self):
        if not self.authenticated():
            return
        key = self.object_path()
        if key is None:
            self.reply(404)
            return
        key.unlink(missing_ok=True)
        self.reply(204)

    def do_POST(self):
        if self.path != "/v1/embeddings":
            self.reply(404)
            return
        if self.headers.get("Authorization") != "Bearer isolated-provider-fixture":
            self.reply(401)
            return
        json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        body = {"object": "list", "data": [{"object": "embedding", "index": 0, "embedding": [0.25] * 1536}]}
        self.reply(200, json.dumps(body).encode(), "application/json")


server = http.server.ThreadingHTTPServer(("0.0.0.0", 443), Fixture)
tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
tls.load_cert_chain("/fixture/tls.crt", "/fixture/tls.key")
server.socket = tls.wrap_socket(server.socket, server_side=True)
server.serve_forever()
