#!/usr/bin/env python3
"""
Photo Sync - desktop receiver.

Serves the iPhone web app over your local Wi-Fi and saves every photo
it receives straight into a folder on this computer.

Usage:
    python server.py                       # saves to ~/Desktop/iPhone Photos
    python server.py --folder "D:\\Scans"  # any folder you like
    python server.py --port 8765

No extra packages needed (Python 3.8+ standard library only).
"""
import argparse
import http.server
import json
import os
import re
import secrets
import socket
import sys
import time
from datetime import datetime
from pathlib import Path
from urllib.parse import urlparse, parse_qs, unquote

HERE = Path(__file__).resolve().parent
TOKEN_FILE = HERE / ".token"
MAX_BYTES = 80 * 1024 * 1024  # 80 MB per photo
EXT_BY_TYPE = {
    "image/jpeg": ".jpg", "image/jpg": ".jpg", "image/png": ".png",
    "image/heic": ".heic", "image/heif": ".heif", "image/webp": ".webp",
    "image/gif": ".gif", "video/quicktime": ".mov", "video/mp4": ".mp4",
}
STATIC = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/manifest.json": ("manifest.json", "application/manifest+json"),
    "/icon.png": ("icon.png", "image/png"),
}


def get_token() -> str:
    if TOKEN_FILE.exists():
        t = TOKEN_FILE.read_text().strip()
        if t:
            return t
    t = secrets.token_urlsafe(9)
    TOKEN_FILE.write_text(t)
    return t


def lan_ip() -> str:
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except Exception:
        return "127.0.0.1"
    finally:
        s.close()


def clean(text: str, limit: int = 60) -> str:
    # Keeps letters in any language (Hebrew included), digits, space, - and _
    text = re.sub(r"[^\w\- ]", "", text or "").strip()
    return re.sub(r"\s+", "_", text)[:limit]


def unique_path(folder: Path, stem: str, ext: str) -> Path:
    p = folder / f"{stem}{ext}"
    n = 2
    while p.exists():
        p = folder / f"{stem}_{n}{ext}"
        n += 1
    return p


class Handler(http.server.BaseHTTPRequestHandler):
    server_version = "PhotoSync/1.0"

    def log_message(self, fmt, *args):  # quieter console
        pass

    def _send(self, code, body=b"", ctype="application/json"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _authorized(self) -> bool:
        q = parse_qs(urlparse(self.path).query)
        tok = self.headers.get("X-Token") or (q.get("k") or [""])[0]
        return secrets.compare_digest(tok, self.server.token)

    def do_GET(self):
        path = urlparse(self.path).path
        if path in STATIC:
            name, ctype = STATIC[path]
            self._send(200, (HERE / name).read_bytes(), ctype)
        elif path == "/ping":
            if not self._authorized():
                return self._send(401, {"ok": False, "error": "bad key"})
            self._send(200, {"ok": True, "folder": self.server.folder.name,
                             "host": socket.gethostname()})
        else:
            self._send(404, {"error": "not found"})

    def do_POST(self):
        if urlparse(self.path).path != "/upload":
            return self._send(404, {"error": "not found"})
        if not self._authorized():
            return self._send(401, {"ok": False, "error": "bad key"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BYTES:
            return self._send(413, {"ok": False, "error": "empty or too large"})

        ctype = (self.headers.get("Content-Type") or "").split(";")[0].lower()
        orig = unquote(self.headers.get("X-Filename", ""))
        ext = EXT_BY_TYPE.get(ctype) or (Path(orig).suffix.lower()[:6] or ".jpg")
        prefix = clean(unquote(self.headers.get("X-Prefix", "")))
        subfolder = clean(unquote(self.headers.get("X-Subfolder", "")))

        folder = self.server.folder / subfolder if subfolder else self.server.folder
        folder.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
        stem = f"{prefix}_{stamp}" if prefix else stamp
        final = unique_path(folder, stem, ext)
        tmp = final.with_name(final.name + ".part")

        remaining = length
        with open(tmp, "wb") as f:
            while remaining:
                chunk = self.rfile.read(min(1024 * 256, remaining))
                if not chunk:
                    break
                f.write(chunk)
                remaining -= len(chunk)
        if remaining:
            tmp.unlink(missing_ok=True)
            return self._send(400, {"ok": False, "error": "upload interrupted"})
        os.replace(tmp, final)  # file appears complete, never half-written

        rel = final.relative_to(self.server.folder)
        print(f"  [{datetime.now():%H:%M:%S}] saved {rel}  ({length/1024/1024:.1f} MB)")
        self._send(200, {"ok": True, "name": str(rel)})


def main():
    ap = argparse.ArgumentParser(description="Photo Sync desktop receiver")
    ap.add_argument("--folder", default=str(Path.home() / "Desktop" / "iPhone Photos"))
    ap.add_argument("--port", type=int, default=8765)
    args = ap.parse_args()

    folder = Path(args.folder).expanduser().resolve()
    folder.mkdir(parents=True, exist_ok=True)

    srv = http.server.ThreadingHTTPServer(("0.0.0.0", args.port), Handler)
    srv.folder = folder
    srv.token = get_token()
    url = f"http://{lan_ip()}:{args.port}/?k={srv.token}"

    print("\n  Photo Sync is running")
    print(f"  Saving to : {folder}")
    print(f"  On iPhone : open this link in Safari (same Wi-Fi):\n\n      {url}\n")
    print("  Then Share > Add to Home Screen.  Ctrl+C to stop.\n")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\n  Stopped.")


if __name__ == "__main__":
    main()
