# Candidate image: base tag and distro packages must be frozen by digest/SBOM before production.
FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive
RUN set -eu; ok=0; for attempt in 1 2 3; do \
      rm -rf /var/lib/apt/lists/*; \
      if apt-get -o Acquire::Retries=3 -o Acquire::http::No-Cache=true update -o APT::Update::Error-Mode=any \
        && apt-get -o Acquire::Retries=3 -o Acquire::http::No-Cache=true install -y --no-install-recommends python3 python3-numpy blender ffmpeg ca-certificates curl unzip; then ok=1; break; fi; \
      sleep 5; \
    done; test "$ok" = 1 \
    && python3 -c 'import numpy' \
 && curl --fail --location --retry 2 --max-time 120 'https://github.com/godotengine/godot-builds/releases/download/4.4.1-stable/Godot_v4.4.1-stable_linux.x86_64.zip' -o /tmp/godot.zip \
 && echo 'd6e382fb531019f85630c1f485a561a0d20c4a2344b6c3847735cfee7da812aa  /tmp/godot.zip' | sha256sum --check \
 && unzip -q /tmp/godot.zip -d /tmp/godot && install -m 0755 /tmp/godot/Godot_v4.4.1-stable_linux.x86_64 /usr/local/bin/godot \
 && rm -rf /tmp/godot* /var/lib/apt/lists/* \
 && useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin creative
WORKDIR /app
COPY worker.py blender_scene.py /app/
USER 10001:10001
ENTRYPOINT ["/usr/bin/python3","-I","-B","/app/worker.py"]
