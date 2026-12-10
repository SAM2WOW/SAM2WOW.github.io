"""Run the local editor for People tags with: python _tag_editor/server.py"""

import argparse
import hashlib
import html
import json
import mimetypes
import os
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
import shutil
import tempfile
from threading import Lock
from urllib.parse import unquote, urlsplit
import webbrowser


EDITOR = Path(__file__).resolve().parent
SITE = EDITOR.parent
GALLERY = SITE / "photos.html"
MEDIA = SITE / "assets" / "photos"
CAPTION = re.compile(r'(<figcaption\b[^>]*\bid="([^"]+)"[^>]*>)(.*?)(</figcaption>)', re.DOTALL)
PEOPLE = re.compile(r'<span(?: data-people="[^"]*")?><b>People:</b> .*?</span>', re.DOTALL)
WRITE_LOCK = Lock()


def gallery_revision(source):
    return hashlib.sha256(source.encode("utf-8")).hexdigest()


def tag_details(tags):
    if not isinstance(tags, list):
        raise ValueError("Tags must be a list.")
    result = []
    for tag in tags:
        if isinstance(tag, str):
            tag = {"name": tag, "url": ""}
        if not isinstance(tag, dict) or not isinstance(tag.get("name"), str) or not tag["name"].strip():
            raise ValueError("Each tag needs a name.")
        url = tag.get("url", "")
        if not isinstance(url, str):
            raise ValueError("Use an HTTP or HTTPS website link.")
        if url:
            parsed = urlsplit(url)
            if (parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username is not None
                    or "\\" in url or any(char.isspace() or ord(char) < 32 for char in url)):
                raise ValueError("Use an HTTP or HTTPS website link without login details.")
        result.append({"name": tag["name"].strip(), "url": url})
    return result


def render_tag(tag):
    label = html.escape(tag["name"])
    if not tag["url"]:
        return label
    href = html.escape(tag["url"], quote=True)
    return f'<a href="{href}" target="_blank" rel="noopener noreferrer">{label}</a>'


def update_people(source, changes):
    pending = dict(changes)

    def replace_caption(match):
        opening, item_id, caption, closing = match.groups()
        if item_id not in pending:
            return match[0]
        tags = tag_details(pending.pop(item_id))
        if tags:
            data = html.escape(json.dumps(tags, ensure_ascii=False), quote=True)
            label = ", ".join(render_tag(tag) for tag in tags)
            span = f'<span data-people="{data}"><b>People:</b> {label}</span>'
        else:
            span = '<span><b>People:</b> Not tagged</span>'
        caption, count = PEOPLE.subn(lambda _: span, caption)
        if count != 1:
            raise ValueError(f"Could not find a single People field for {item_id}.")
        return opening + caption + closing

    revised = CAPTION.sub(replace_caption, source)
    if pending:
        raise ValueError("One or more gallery items could not be found.")
    return revised


class EditorHandler(BaseHTTPRequestHandler):
    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    @property
    def local_host(self):
        return f"127.0.0.1:{self.server.server_port}"

    def do_GET(self):
        if self.headers.get("Host") != self.local_host:
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        path = unquote(urlsplit(self.path).path)
        if path == "/gallery":
            source = GALLERY.read_bytes().decode("utf-8")
            self.send_json(HTTPStatus.OK, {"html": source, "revision": gallery_revision(source)})
            return
        if path in ("/", "/editor.css", "/editor.js"):
            file = EDITOR / ("index.html" if path == "/" else path[1:])
        elif path.startswith("/assets/photos/"):
            file = (SITE / path.lstrip("/")).resolve()
            if not file.is_relative_to(MEDIA.resolve()):
                self.send_error(HTTPStatus.NOT_FOUND)
                return
        else:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        if not file.is_file():
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        with file.open("rb") as stream:
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", mimetypes.guess_type(file.name)[0] or "application/octet-stream")
            self.send_header("Content-Length", str(file.stat().st_size))
            if file.parent == EDITOR:
                self.send_header("Cache-Control", "no-store")
            self.end_headers()
            try:
                shutil.copyfileobj(stream, self.wfile)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def do_POST(self):
        if self.path != "/tags":
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        if self.headers.get("Host") != self.local_host or self.headers.get("Origin") != f"http://{self.local_host}":
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 1048576 or self.headers.get_content_type() != "application/json":
                raise ValueError("Invalid tag update.")
            payload = json.loads(self.rfile.read(length))
            changes = payload.get("changes") if isinstance(payload, dict) else None
            if not isinstance(changes, dict) or not changes:
                raise ValueError("No tag changes were submitted.")

            with WRITE_LOCK:
                source = GALLERY.read_bytes().decode("utf-8")
                if payload.get("revision") != gallery_revision(source):
                    self.send_json(HTTPStatus.CONFLICT, {"error": "The gallery changed on disk. Reload the editor before saving."})
                    return
                revised = update_people(source, changes)
                with tempfile.NamedTemporaryFile(dir=GALLERY.parent, delete=False) as file:
                    temporary = Path(file.name)
                    file.write(revised.encode("utf-8"))
                try:
                    os.replace(temporary, GALLERY)
                finally:
                    temporary.unlink(missing_ok=True)
        except ValueError as error:
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": str(error)})
            return
        except OSError:
            self.send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": "Could not save photos.html."})
            return
        self.send_json(HTTPStatus.OK, {"revision": gallery_revision(revised)})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=0, help="Choose a specific port instead of using an available one.")
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), EditorHandler) as server:
        url = f"http://127.0.0.1:{server.server_port}"
        print(f"Arxu Photo Gallery Tag Editor is running at {url}", flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
