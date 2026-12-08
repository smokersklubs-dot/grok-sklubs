"""Reassemble the exact Boule .blend from its checked-in binary parts.

python3 tools/character-lab/blender/assemble_boule_master.py
"""
import hashlib
import json
import tempfile
from pathlib import Path


def sha256(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    asset_dir = Path(__file__).resolve().parents[1] / 'assets' / 'boule-master'
    manifest = json.loads((asset_dir / 'source-manifest.json').read_text())
    destination = asset_dir / 'boule-master.blend'
    if destination.exists():
        if sha256(destination) == manifest['sha256']:
            print(f'Already verified: {destination}')
            return
        raise SystemExit('A different .blend already exists. Move it before assembling the source.')
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=asset_dir, prefix='.boule-', delete=False) as output:
            temporary = Path(output.name)
            for entry in manifest['parts']:
                if Path(entry['filename']).name != entry['filename']:
                    raise ValueError('Part names must be local filenames')
                part = asset_dir / entry['filename']
                if part.stat().st_size != entry['bytes'] or sha256(part) != entry['sha256']:
                    raise ValueError(f'Part verification failed: {part.name}')
                with part.open('rb') as source:
                    while block := source.read(1024 * 1024):
                        output.write(block)
        if temporary.stat().st_size != manifest['bytes'] or sha256(temporary) != manifest['sha256']:
            raise ValueError('Assembled source verification failed')
        temporary.replace(destination)
        print(f'Assembled and verified: {destination}')
        print(f'SHA-256: {manifest["sha256"]}')
    finally:
        if temporary and temporary.exists():
            temporary.unlink()


if __name__ == '__main__':
    main()
