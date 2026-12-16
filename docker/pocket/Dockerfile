# Sklubot Pocket TTS sidecar (voice/pocket.ts is the only client).
# Engine: Kyutai's official standalone Rust binary (MIT code), pinned release with SHA256
# verification. Voice cloning additionally needs the gated weights: set HF_TOKEN (after
# accepting the terms at https://huggingface.co/kyutai/pocket-tts) — see server.py.
# Each built-in voice keeps its own licence (https://huggingface.co/kyutai/tts-voices).
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/opt/hf-cache \
    POCKET_BIN=/opt/pocket-tts/pocket-tts \
    POCKET_DATA=/data

ARG POCKET_VERSION=v4.0.1
ARG POCKET_TARBALL=pocket-tts-3.3.0-x86_64-unknown-linux-gnu.tar.gz
ARG POCKET_SHA256=9abff0aa138a804e44052952d8c3bdaae247fb267ca8f4b83fe178897d1a0559

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL "https://github.com/kyutai-labs/pocket-tts/releases/download/${POCKET_VERSION}/${POCKET_TARBALL}" -o /tmp/pocket.tar.gz \
 && echo "${POCKET_SHA256}  /tmp/pocket.tar.gz" | sha256sum -c - \
 && mkdir -p /opt/pocket-tts \
 && tar xzf /tmp/pocket.tar.gz -C /opt/pocket-tts --strip-components=1 \
 && chmod +x /opt/pocket-tts/pocket-tts \
 && rm /tmp/pocket.tar.gz

RUN pip install "fastapi" "uvicorn[standard]" "python-multipart"

WORKDIR /app
COPY server.py /app/server.py

RUN useradd --create-home --uid 10002 appuser \
 && mkdir -p /data /opt/hf-cache \
 && chown -R appuser:appuser /data /opt/hf-cache /app
USER appuser

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=10s --retries=5 \
  CMD python -c "import urllib.request,json,sys; d=json.load(urllib.request.urlopen('http://127.0.0.1:8000/', timeout=5)); sys.exit(0 if d.get('binary') else 1)"

CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8000"]
