"""Qualification-only handoff of existing checkpoints via a private staging directory.
Caller must hold exclusive ownership of all directories, confirm source stop, and
obtain the expected manifest digest and scope from a trusted control plane.
No network transport, authentication, scheduler or lease release is implemented.
"""
import json
import os
import re
import stat
from pathlib import Path
from frame_checkpoint import FrameCheckpoint, MAX_FRAME_BYTES, atomic_write, digest

MAX_TRANSFER_BYTES = 64_000_000


def private(root):
    root = Path(root)
    if root.is_symlink() or not root.is_dir() or root.stat().st_mode & 0o077:
        raise ValueError('PRIVATE_DIRECTORY_REQUIRED')
    return root


def scope(owner, mission):
    if any(not isinstance(v, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', v) for v in (owner, mission)):
        raise ValueError('TRANSFER_SCOPE')
    return {'owner': owner, 'mission': mission}


def read_bounded(path, limit):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as f:
        s = os.fstat(f.fileno())
        if not stat.S_ISREG(s.st_mode) or not 0 < s.st_size <= limit:
            raise ValueError('TRANSFER_FILE_LIMIT')
        data = f.read(limit + 1)
        if len(data) != s.st_size or len(data) > limit:
            raise ValueError('TRANSFER_FILE_CHANGED')
        return data


def export_checkpoint(cache, staging, owner, mission):
    private(cache.root)
    staging = private(staging)
    if any(staging.iterdir()):
        raise ValueError('TRANSFER_STAGING_NOT_EMPTY')
    manifest = {'schema': 1, **scope(owner, mission), 'identity': cache.state['identity'], 'count': cache.count, 'frames': []}
    total = 0
    for i in range(cache.count):
        data = cache.read(i)
        if data is None:
            continue
        total += len(data)
        if total > MAX_TRANSFER_BYTES:
            raise ValueError('TRANSFER_TOTAL_LIMIT')
        atomic_write(staging / f'frame-{i:06d}.png', data)
        manifest['frames'].append({'index': i, 'bytes': len(data), 'sha256': digest(data)})
    raw = json.dumps(manifest, sort_keys=True, separators=(',', ':')).encode()
    atomic_write(staging / 'transfer.json', raw)
    return digest(raw)


def import_checkpoint(cache, staging, owner, mission, expected_digest):
    private(cache.root)
    staging = private(staging)
    raw = read_bounded(staging / 'transfer.json', 65536)
    if not isinstance(expected_digest, str) or not re.fullmatch(r'[a-f0-9]{64}', expected_digest) or digest(raw) != expected_digest:
        raise ValueError('TRANSFER_MANIFEST_DIGEST')
    manifest = json.loads(raw)
    header = {'schema': 1, **scope(owner, mission), 'identity': cache.state['identity'], 'count': cache.count}
    if not isinstance(manifest, dict) or set(manifest) != set(header) | {'frames'} or any(manifest[k] != v for k, v in header.items()):
        raise ValueError('TRANSFER_SCOPE_OR_IDENTITY')
    frames = manifest['frames']
    if not isinstance(frames, list) or len(frames) > cache.count:
        raise ValueError('TRANSFER_FRAME_LIST')
    pending, seen, total, reused = [], set(), 0, 0
    # Validate the entire bounded batch before modifying the destination.
    for entry in frames:
        if not isinstance(entry, dict) or set(entry) != {'index', 'bytes', 'sha256'}:
            raise ValueError('TRANSFER_FRAME_SCHEMA')
        i, size, sha = entry['index'], entry['bytes'], entry['sha256']
        if type(i) is not int or not 0 <= i < cache.count or i in seen or type(size) is not int or not 0 < size <= MAX_FRAME_BYTES or not isinstance(sha, str) or not re.fullmatch(r'[a-f0-9]{64}', sha):
            raise ValueError('TRANSFER_FRAME_SCHEMA')
        seen.add(i)
        total += size
        if total > MAX_TRANSFER_BYTES:
            raise ValueError('TRANSFER_TOTAL_LIMIT')
        data = read_bounded(staging / f'frame-{i:06d}.png', size)
        if len(data) != size or digest(data) != sha:
            raise ValueError('TRANSFER_FRAME_DIGEST')
        old = cache.read(i)
        if old is not None:
            if digest(old) != sha:
                raise ValueError('TRANSFER_CONFLICT')
            reused += 1
        else:
            pending.append((i, data))
    # Each save is durable, not a transaction across the entire batch. Retry is idempotent.
    for i, data in pending:
        cache.save(i, data)
    return {'imported': len(pending), 'reused': reused, 'remaining': sum(cache.read(i) is None for i in range(cache.count))}
