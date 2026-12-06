"""Clean the voice of one library file with the encoder's own filters; write the cleaned sound (M4A) to stdout."""
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile

# Steady noise is learnt while it plays and removed (FFT denoiser, noise tracking on), and rumble under 80 Hz is cut.
# Measured on speech-like tones mixed with pink noise at about 12 dB: light +9 dB, medium +17 dB, strong +30 dB
# of signal-to-noise ratio. Strong runs the denoiser twice, which also softens the room's tail.
FILTERS = {
    "light": "highpass=f=80,afftdn=nr=12:nf=-30:tn=1",
    "medium": "highpass=f=80,afftdn=nr=30:nf=-25:tn=1",
    "strong": "highpass=f=80,afftdn=nr=40:nf=-20:tn=1,afftdn=nr=20:nf=-30:tn=1",
}


def open_asset(bot, name):
    if not re.fullmatch(r"[\w-]+", bot) or not (re.fullmatch(r"uploads/[^/\\]+", name) or
                                                 re.fullmatch(r"audio/[^/\\]+\.(?i:wav|mp3|m4a|aac|ogg|flac|opus)", name)):
        raise ValueError("invalid asset")
    shared = Path("/root/libraries") / bot
    root = shared if shared.is_dir() else Path("/root/files")
    if root.is_symlink() and root.resolve() != shared:
        raise ValueError("invalid library")
    folder, filename = name.split("/")
    root_fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        folder_fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=root_fd)
        try:
            fd = os.open(filename, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=folder_fd)
        finally:
            os.close(folder_fd)
    finally:
        os.close(root_fd)
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        raise ValueError("invalid asset")
    return fd


def main():
    job = json.load(sys.stdin)
    fd = open_asset(job["bot"], job["path"])
    with tempfile.TemporaryDirectory(prefix="sklubot-clean-") as directory:
        output = Path(directory) / "clean.m4a"
        # The layout (mono or stereo) and the length of the source are kept; only the first sound track is used.
        check = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-filter_threads", "1",
                                "-protocol_whitelist", "file,pipe", "-i", f"/proc/self/fd/{fd}", "-map", "0:a:0", "-vn",
                                "-af", FILTERS[job["level"]], "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
                                "-movflags", "+faststart", str(output)],
                               pass_fds=(fd,), stderr=subprocess.PIPE, text=True, timeout=900)
        if check.returncode:
            print("CLEAN_FAILED " + check.stderr[-400:], file=sys.stderr)
            sys.exit(1)
        with output.open("rb") as cleaned:
            sys.stdout.buffer.write(cleaned.read())


if __name__ == "__main__":
    main()
