FROM node:22.19.0-bookworm-slim
RUN apt-get -o Acquire::Retries=3 update && apt-get -o Acquire::Retries=3 install -y --no-install-recommends ca-certificates
RUN sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources && apt-get -o Acquire::Retries=3 update && apt-get -o Acquire::Retries=3 install -y --no-install-recommends python3 python3-numpy python3-pil python3-scipy python3-opencv ffmpeg chromium blender fonts-noto-cjk fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
ENV OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=2 MKL_NUM_THREADS=2 PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HOME=/workspace TMPDIR=/workspace/tmp
COPY libraries/package.json libraries/package-lock.json /opt/skill-libs/
RUN npm ci --omit=dev --ignore-scripts --prefix /opt/skill-libs
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv libsndfile1 libfontconfig1 && rm -rf /var/lib/apt/lists/*
COPY python/download-model.py /opt/opengencanvas/download-model.py
RUN python3 /opt/opengencanvas/download-model.py
RUN python3 -m venv --system-site-packages /opt/skill-python
COPY python/requirements.lock.txt /opt/opengencanvas/requirements.txt
RUN /opt/skill-python/bin/pip install --no-cache-dir -r /opt/opengencanvas/requirements.txt

ENV PATH=/opt/skill-python/bin:$PATH HF_HUB_OFFLINE=1 WHISPER_MODEL_DIR=/opt/whisper-base MPLCONFIGDIR=/workspace/tmp/matplotlib NUMBA_CACHE_DIR=/workspace/tmp/numba IMAGEIO_FFMPEG_EXE=/usr/bin/ffmpeg
COPY runner.py /opt/opengencanvas/runner.py
USER 65534:65534
WORKDIR /workspace
ENTRYPOINT ["python3", "/opt/opengencanvas/runner.py"]
