FROM python:3.12-slim-bookworm

# Dependencies only. Gated model weights, voice assets and account recordings
# are never downloaded by this image or included in an image layer.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libgomp1 \
    && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu 'torch==2.9.1+cpu'
RUN pip install --no-cache-dir 'pocket-tts==4.0.1' 'PyYAML==6.0.4' \
    && python -c "import torch; assert torch.__version__ == '2.9.1+cpu' and torch.version.cuda is None"

RUN groupadd --gid 10001 pocket && useradd --uid 10001 --gid 10001 --no-create-home pocket \
    && mkdir -p /app /data /models/pocket /presets && chown 10001:10001 /data
WORKDIR /app
COPY --chown=10001:10001 server.py NOTICE.md ./
USER 10001:10001

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    POCKET_ENABLED=0 POCKET_MODEL_CONFIG=/models/pocket/config.yaml \
    POCKET_MODELS_DIR=/models/pocket POCKET_DATA=/data POCKET_LANGUAGE=fr \
    POCKET_PRESETS_DIR=/presets POCKET_PRESETS_FILE="" \
    POCKET_THREADS=2 OMP_NUM_THREADS=2 MKL_NUM_THREADS=2 \
    HF_HOME=/tmp/huggingface HF_HUB_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 \
    TRANSFORMERS_OFFLINE=1 HF_DATASETS_OFFLINE=1 DO_NOT_TRACK=1

EXPOSE 8000
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--limit-concurrency", "12", "--timeout-keep-alive", "5", "--no-access-log"]
