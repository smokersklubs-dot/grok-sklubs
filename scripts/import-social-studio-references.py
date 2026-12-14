#!/usr/bin/env python3
"""Import the exact approved reference pack; never overwrite mismatched files."""
import hashlib
import json
import struct
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1] / "docs/product/social-studio-references"
manifest = json.loads((ROOT / "manifest.json").read_text())
assert len(manifest) == 18
assert {x["name"] for x in manifest} == {f"SS{i:02}.png" for i in range(1,19)}
verified = []
for item in manifest:
    path = ROOT / item["name"]
    url = urlparse(item["url"])
    assert url.scheme == "https" and url.hostname == "d8j0ntlcm91z4.cloudfront.net"
    if path.exists():
        data = path.read_bytes()
    else:
        with urllib.request.urlopen(item["url"], timeout=45) as response:
            data = response.read(item["bytes"] + 1)
    assert len(data) == item["bytes"], path
    assert hashlib.sha256(data).hexdigest() == item["sha256"], path
    assert hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest() == item["git_sha"], path
    assert data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR", path
    assert struct.unpack(">II", data[16:24]) == (item["width"], item["height"]), path
    verified.append((path, data))
for path, data in verified:
    if not path.exists():
        path.write_bytes(data)
print("18/18 exact original PNGs verified")
