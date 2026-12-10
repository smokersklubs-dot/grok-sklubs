#!/usr/bin/env python3
"""Restore a split FIN03 archive without altering its source parts."""
import argparse
import hashlib
import json
import os
import tempfile
from pathlib import Path


def restore(manifest_path, destination):
    manifest_path = manifest_path.resolve(strict=True)
    source = manifest_path.parent
    manifest = json.loads(manifest_path.read_text())
    name = manifest['original']
    if Path(name).name != name or not name.endswith('.zip'):
        raise ValueError('Unsafe archive name')
    destination = destination.resolve(strict=True)
    output = destination / name
    if output.exists() or output.is_symlink():
        raise FileExistsError(output)
    fd, temporary = tempfile.mkstemp(prefix='.restore-', dir=destination)
    tmp = Path(temporary)
    whole = hashlib.sha256()
    count = 0
    try:
        with os.fdopen(fd, 'wb') as out:
            for i, part in enumerate(manifest['parts'], 1):
                expected = f'{name}.part{i:03d}'
                if part['name'] != expected:
                    raise ValueError('Incorrect part order or name')
                p = source / expected
                if p.is_symlink() or not p.is_file():
                    raise ValueError(f'Invalid part: {expected}')
                digest = hashlib.sha256()
                size = 0
                with p.open('rb') as f:
                    while block := f.read(1024 * 1024):
                        digest.update(block)
                        whole.update(block)
                        out.write(block)
                        size += len(block)
                if size != part['bytes'] or digest.hexdigest() != part['sha256']:
                    raise ValueError(f'Part integrity failure: {expected}')
                count += size
            if count != manifest['bytes'] or whole.hexdigest() != manifest['sha256']:
                raise ValueError('Original archive integrity failure')
            out.flush()
            os.fsync(out.fileno())
        os.link(tmp, output)
        print(f'VERIFIED {output.name} {count} {whole.hexdigest()}')
    finally:
        tmp.unlink(missing_ok=True)
    return output


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('manifest', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    restore(args.manifest, args.destination)
