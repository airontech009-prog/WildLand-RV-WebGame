#!/usr/bin/env python3
"""Serve Wildland and refresh the flat list of optional game assets."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import os
import errno

ROOT = Path(__file__).resolve().parent
UI_IMAGES = {"cinematic.jpeg", "loading.jpeg", "studio-logo.png", "title-logo.png"}
KINDS = {".glb": "models", ".jpg": "textures", ".jpeg": "textures",
         ".png": "textures", ".hdr": "hdri"}


def refresh_asset_index():
    entries = []
    for file in sorted(ROOT.iterdir()):
        kind = KINDS.get(file.suffix.lower())
        if file.is_file() and kind and file.name not in UI_IMAGES:
            entries.append({"kind": kind, "name": file.name, "url": file.name})
    target = ROOT / "asset-index.js"
    target.write_text("window.__WILDLAND_ASSETS__=" + json.dumps(entries, separators=(",", ":")) + ";\n", encoding="utf-8")


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)


if __name__ == "__main__":
    refresh_asset_index()
    first_port = int(os.environ.get("PORT", "8000"))
    for port in range(first_port, min(first_port + 20, 65536)):
        try:
            server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
            break
        except OSError as error:
            if error.errno != errno.EADDRINUSE:
                raise
    else:
        raise SystemExit("No available preview port found. Set PORT to another value.")
    print(f"Open http://127.0.0.1:{port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
