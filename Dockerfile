FROM node:24-bookworm-slim AS frontend
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.js ./
COPY web/ ./web/
COPY public/ ./public/
RUN npm run build

FROM python:3.12-slim-trixie
ARG WITH_BLENDER=1
RUN case "$WITH_BLENDER" in \
        1) apt-get update && apt-get install -y --no-install-recommends blender && rm -rf /var/lib/apt/lists/* ;; \
        0) true ;; \
        *) echo 'WITH_BLENDER doit valoir 0 ou 1' >&2; exit 1 ;; \
    esac
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    LISIERE_DATA=/var/lib/lisiere
WORKDIR /app
COPY requirements.txt .
RUN python -m pip install --no-cache-dir -r requirements.txt \
    && groupadd --gid 10001 lisiere \
    && useradd --uid 10001 --gid lisiere --create-home lisiere \
    && install -d -o lisiere -g lisiere -m 0700 "$LISIERE_DATA"
COPY atelier/ ./atelier/
COPY --from=frontend /build/dist/ ./dist/
USER lisiere
EXPOSE 8765
CMD ["python", "-m", "uvicorn", "atelier.server:app", "--host", "0.0.0.0", "--port", "8765", "--no-access-log"]
