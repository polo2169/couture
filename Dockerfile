FROM node:24-bookworm-slim AS frontend
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.js ./
COPY atelier/fabric_zones.json atelier/cloth_profiles.json ./atelier/
COPY web/ ./web/
COPY public/ ./public/
COPY scripts/tailoring-draft.mjs ./scripts/
RUN npm run build && ./node_modules/.bin/esbuild scripts/tailoring-draft.mjs --bundle --platform=node --format=esm --target=node22 --outfile=/build/server/tailoring-draft.mjs

FROM python:3.12-slim-trixie
ARG WITH_BLENDER=1
RUN case "$WITH_BLENDER" in \
        1) apt-get update && apt-get install -y --no-install-recommends blender libatomic1 libstdc++6 && rm -rf /var/lib/apt/lists/* ;; \
        0) apt-get update && apt-get install -y --no-install-recommends libatomic1 libstdc++6 && rm -rf /var/lib/apt/lists/* ;; \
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
COPY --from=frontend /usr/local/bin/node /usr/local/bin/node
RUN node --version
COPY --from=frontend /build/server/tailoring-draft.mjs ./scripts/tailoring-draft.mjs
COPY --from=frontend /build/dist/ ./dist/
USER lisiere
EXPOSE 8765
CMD ["python", "-m", "uvicorn", "atelier.server:app", "--host", "0.0.0.0", "--port", "8765", "--no-access-log"]
