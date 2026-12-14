# SKLUBOT's optional NONCOMMERCIAL OmniVoice laboratory. See NOTICE.md.
# No model weights are fetched or redistributed by this image. Provision an
# independently reviewed local snapshot at /models/omnivoice (read-only).
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/tmp/hf-cache \
    HF_HUB_OFFLINE=1 \
    TRANSFORMERS_OFFLINE=1 \
    OMNIVOICE_MODEL_PATH=/models/omnivoice \
    OMNIVOICE_NONCOMMERCIAL_LAB=0 \
    OMNIVOICE_DATA=/data \
    OMNIVOICE_NUM_STEP=16 \
    OMNIVOICE_THREADS=2

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg libsndfile1 \
 && rm -rf /var/lib/apt/lists/*

# CPU only. Installing this image on a GPU host does not enable GPU inference.
# Direct HTTP dependencies are pinned; transitive dependency lock/image digest
# and a built-image security review remain a deployment qualification gate.
RUN pip install --index-url https://download.pytorch.org/whl/cpu "torch==2.8.0" "torchaudio==2.8.0" \
 && pip install "omnivoice==0.2.1" "numpy==2.3.5" "fastapi==0.141.1" "uvicorn==0.52.1" "python-multipart==0.0.32"

WORKDIR /app

COPY server.py NOTICE.md /app/

RUN useradd --create-home --uid 10001 appuser \
 && mkdir -p /data /models/omnivoice \
 && chown -R appuser:appuser /data /app
USER appuser

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=10s --retries=5 \
  CMD python -c "import os,urllib.request,json,sys; disabled=os.getenv('OMNIVOICE','0')=='0' or os.getenv('VOICE_LOCAL','1')=='0'; sys.exit(0) if disabled else None; d=json.load(urllib.request.urlopen('http://127.0.0.1:8000/', timeout=5)); sys.exit(0 if d.get('model_loaded') else 1)"

# Locks/registry are process-local: never use multiple workers/replicas per volume.
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--limit-concurrency", "16", "--timeout-keep-alive", "5"]
