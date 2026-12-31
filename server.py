"""Loopback-only host. No remote model or external table service."""
import argparse
import hmac
import json
import os
from pathlib import Path
import secrets
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import threading
import webbrowser

ROOT = Path(__file__).resolve().parent
FILES = {"/": ("index.html", "text/html; charset=utf-8"),
         "/style.css": ("style.css", "text/css; charset=utf-8"),
         "/tracker.js": ("tracker.js", "text/javascript; charset=utf-8"),
         "/app.js": ("app.js", "text/javascript; charset=utf-8")}


class Session:
    def __init__(self, directory):
        directory = Path(directory)
        directory.mkdir(exist_ok=True, parents=True)
        self.name = datetime.now().strftime("%Y-%m-%d_%H-%M-%S") + "_" + secrets.token_hex(3)
        self.path = directory / (self.name + ".jsonl")
        self.lock = threading.Lock()
        self.write({"event": "run_started"})

    def write(self, record):
        if not isinstance(record, dict) or not isinstance(record.get("event"), str):
            raise ValueError("Expected an event.")
        record["received"] = datetime.now(timezone.utc).isoformat()
        line = json.dumps(record, ensure_ascii=True, allow_nan=False)
        with self.lock, self.path.open("a", encoding="utf-8") as file:
            file.write(line + "\n")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, body, kind="application/json"):
        if not isinstance(body, bytes):
            body = json.dumps(body, allow_nan=False).encode("utf8")
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; "
                         "img-src 'self' data: blob:; media-src blob: 'self'; "
                         "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(body)

    def host_ok(self):
        return self.headers.get("Host") == self.server.address

    def do_GET(self):
        if not self.host_ok():
            return self.reply(403, {"error": "Loopback only."})
        if self.path == "/status":
            info = self.server.engine.status() if self.server.engine else dict(
                ready=False, provider="Manual", secondary=False, note=self.server.note)
            return self.reply(200, {**info, "session": self.server.session.name})
        if self.path not in FILES:
            return self.reply(404, {"error": "Unknown path."})
        name, kind = FILES[self.path]
        body = (ROOT / name).read_bytes()
        if self.path == "/":
            body = body.replace(b"ACE_LOCAL_TOKEN", self.server.token.encode("ascii"))
        self.reply(200, body, kind)

    def do_POST(self):
        if (not self.host_ok() or self.headers.get("Origin") != "http://" + self.server.address or
                not hmac.compare_digest(self.headers.get("X-Ace", "").encode(), self.server.token.encode())):
            return self.reply(403, {"error": "Use the tab opened by AceTrack."})
        if self.path not in ("/frame", "/event"):
            return self.reply(404, {"error": "Unknown path."})
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= (3500000 if self.path == "/frame" else 256000):
                return self.reply(413, {"error": "Bad payload size."})
            data = self.rfile.read(length)
            if self.path == "/event":
                self.server.session.write(json.loads(data))
                return self.reply(200, {"ok": True})
            if not self.server.engine:
                return self.reply(409, {"error": "No active rank detector."})
            if not self.server.active.acquire(False):
                return self.reply(429, {"error": "A frame is already in flight."})
            try:
                result = self.server.engine.process(data, self.headers.get("X-Source", "")[:80])
            finally:
                self.server.active.release()
            self.reply(200, result)
        except (ConnectionError, BrokenPipeError):
            return
        except Exception as exc:
            self.reply(400, {"error": str(exc)[:320]})


def make_server(port, session, engine=None, note=""):
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.token = secrets.token_urlsafe(32)
    server.address = "127.0.0.1:" + str(server.server_port)
    server.session, server.engine, server.note = session, engine, note
    server.active = threading.Lock()
    return server


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cpu", action="store_true")
    parser.add_argument("--manual", action="store_true")
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    engine, note = None, "Add your rank models and run START.bat to enable detection."
    if not args.manual and (ROOT / "models/primary.onnx").is_file():
        try:
            from vision import Vision
            engine = Vision(ROOT / "models", args.cpu)
        except Exception as exc:
            note = "Detector unavailable. Try START_CPU.bat. " + str(exc)[:230]
            print(note)
    try:
        server = make_server(8766, Session(ROOT / "sessions"), engine, note)
    except OSError as exc:
        print("Could not open AceTrack. Check the folder and port 8766.", exc)
        raise SystemExit(1)
    url = "http://" + server.address + "/"
    print("AceTrack 6 | " + url, flush=True)
    print("Keep this window open. Press Ctrl+C to exit. Sessions are saved locally.")
    if engine:
        print("Provider:", engine.main.provider, "| Verification:", bool(engine.verify))
    if not args.no_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        if engine:
            engine.close()


if __name__ == "__main__":
    os.chdir(ROOT)
    main()
