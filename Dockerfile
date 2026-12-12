# Stage 1: Build the React + Vite frontend
FROM node:22-alpine AS web-builder
WORKDIR /web

COPY web/package.json web/package-lock.json* ./
RUN npm ci

COPY web/ ./
RUN npm run build

# Stage 2: Python 3.13 slim runtime with uv
FROM python:3.13-slim AS runtime
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8102 \
    DUCKDB_PATH=/app/data/app.duckdb

# Install uv from the official Astral image
COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

# Install Python dependencies
COPY pyproject.toml uv.lock* ./
COPY app/ ./app/
RUN uv sync --frozen --no-dev || uv sync --no-dev

# Copy SQL models, config template, and built frontend assets
COPY models/ ./models/
COPY .env.example ./.env.example
COPY --from=web-builder /web/dist ./web/dist

RUN mkdir -p /app/data

EXPOSE 8102

CMD ["sh", "-c", "exec .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8102}"]
