# Sklubot OmniVoice sidecar (voice/omnivoice.ts is the only client).
# Engine: k2-fsa/OmniVoice inference code (Apache-2.0, pip `omnivoice`), weights
# k2-fsa/OmniVoice baked into the image (the compose "voice" network has no Internet).
# See NOTICE.md for the full provenance (weights include a Boson Higgs Audio 2
# community-licensed tokenizer). The AGPL OmniVoice-Studio desktop app is NOT used.
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/opt/hf-cache \
    OMNIVOICE_MODEL_ID=k2-fsa/OmniVoice \
    OMNIVOICE_DATA=/data \
    OMNIVOICE_NUM_STEP=16

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg libsndfile1 \
 && rm -rf /var/lib/apt/lists/*

# CPU PyTorch (no CUDA on the server), then the engine + this sidecar's web layer.
RUN pip install --index-url https://download.pytorch.org/whl/cpu "torch==2.8.0" "torchaudio==2.8.0" \
 && pip install "omnivoice==0.2.1" "fastapi" "uvicorn[standard]" "python-multipart" "soundfile"

WORKDIR /app

# Bake the weights (~2.4 GB) so the container needs no Internet at runtime.
# (Before COPY server.py: code-only changes then reuse this layer.)
RUN python -c "from omnivoice import OmniVoice; OmniVoice.from_pretrained('k2-fsa/OmniVoice', device_map='cpu')"

COPY server.py /app/server.py

RUN useradd --create-home --uid 10001 appuser \
 && mkdir -p /data /opt/hf-cache \
 && chown -R appuser:appuser /data /opt/hf-cache /app
USER appuser

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=10s --retries=5 \
  CMD python -c "import urllib.request,json,sys; d=json.load(urllib.request.urlopen('http://127.0.0.1:8000/', timeout=5)); sys.exit(0 if d.get('model_loaded') else 1)"

CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8000"]
