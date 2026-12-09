"""Read-only local vision preflight. No inference, downloads, installation or activation."""
import argparse
import hashlib
import importlib.metadata
import json
import os
import re
import stat
from pathlib import Path

MODELS = (
    ('u2netp.onnx', '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8', 4574861, 'sha256', True),
    ('squeezenet1.1-7.onnx', '1eeff551a67ae8d565ca33b572fc4b66e3ef357b0eb2863bb9ff47a918cc4088', 4956208, 'sha256', True),
    ('synset.txt', 'a9e8c7f50d144ef6034d5231709dd3545b10b69c', 100000, 'git-blob-sha1', False),
    ('depth-anything-v2-small.onnx', 'afb6a5c28f3b6bf1618c6e43f02073ef9dfdc70e937502d51603e57b0a1df10c', 101000000, 'sha256', False),
    ('owlvit-int8.onnx', 'da62dbb5589017825d5ccd1e369c90ac967430d7963a7f6001f1c374ab44e852', 160000000, 'sha256', False),
    ('realesr-general-x4v3.onnx', '1940a93ee08283a0a7286183186357b1688fe9fa8ede74604b424586aaddf112', 5000000, 'sha256', False),
)


def verify(root, name, expected, limit, algorithm='sha256', exact=False):
    length = 40 if algorithm == 'git-blob-sha1' else 64
    if not isinstance(expected, str) or not re.fullmatch('[a-f0-9]{%d}' % length, expected):
        return {'file': name, 'status': 'unreviewed-digest'}
    try:
        fd = os.open(root / name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, 'rb') as f:
            info = os.fstat(f.fileno())
            size = info.st_size
            if not stat.S_ISREG(info.st_mode) or size <= 0 or size > limit or (exact and size != limit):
                return {'file': name, 'status': 'invalid-size-or-type'}
            digest = hashlib.sha1() if algorithm == 'git-blob-sha1' else hashlib.sha256()
            if algorithm == 'git-blob-sha1':
                digest.update(b'blob ' + str(size).encode() + b'\0')
            total = 0
            while chunk := f.read(min(1024 * 1024, limit + 1 - total)):
                total += len(chunk)
                if total > limit:
                    return {'file': name, 'status': 'invalid-size-or-type'}
                digest.update(chunk)
            end = os.fstat(f.fileno())
            if total != size or end.st_size != size or end.st_mtime_ns != info.st_mtime_ns or end.st_ctime_ns != info.st_ctime_ns:
                return {'file': name, 'status': 'changed-during-read'}
        return {'file': name, 'status': 'verified' if digest.hexdigest() == expected else 'digest-mismatch', 'bytes': size}
    except FileNotFoundError:
        return {'file': name, 'status': 'missing'}
    except OSError:
        return {'file': name, 'status': 'unreadable-or-unsafe'}


def report(root, tokenizer_digest):
    files = [verify(root, *model) for model in MODELS]
    files.append(verify(root, 'owlvit-tokenizer.json', tokenizer_digest, 10000000))
    packages = {}
    for name in ('numpy', 'Pillow', 'onnxruntime', 'onnxruntime-gpu', 'tokenizers'):
        try:
            packages[name] = importlib.metadata.version(name)
        except importlib.metadata.PackageNotFoundError:
            packages[name] = None
    ready = all(x['status'] == 'verified' for x in files)
    # Package metadata is evidence only: import, provider, and graph tests are separate.
    return {'schema': 'sklubot-vision-preflight/1', 'artifacts_verified': ready, 'files': files, 'packages': packages,
            'inference_executed': False, 'production_ready': False}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--root', type=Path, default=Path('/opt/sklubot/vision-tools'))
    args = p.parse_args()
    result = report(args.root, os.environ.get('SKLUBOT_OWL_TOKENIZER_SHA256', ''))
    print(json.dumps(result, indent=2, allow_nan=False))
    return 0 if result['artifacts_verified'] else 2


if __name__ == '__main__':
    raise SystemExit(main())
