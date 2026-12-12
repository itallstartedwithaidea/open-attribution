#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

# 1. Auto-create .env from .env.example if missing
if [ ! -f ".env" ] && [ -f ".env.example" ]; then
  echo "==> Creating .env from .env.example..."
  cp .env.example .env
fi

# 2. Resolve PORT: explicit PORT env var always wins over .env, else default 8102
if [ -z "${PORT:-}" ] && [ -f ".env" ]; then
  ENV_PORT="$(grep -E '^PORT=' .env | tail -n 1 | cut -d '=' -f2- | tr -d '"' | tr -d "'" | tr -d '[:space:]' || true)"
  if [ -n "${ENV_PORT}" ]; then
    PORT="${ENV_PORT}"
  fi
fi
PORT="${PORT:-8102}"

if ! [[ "${PORT}" =~ ^[0-9]+$ ]] || [ "${PORT}" -lt 1 ] || [ "${PORT}" -gt 65535 ]; then
  echo "❌ Invalid PORT='${PORT}'. Please specify a valid TCP port (1-65535)." >&2
  exit 1
fi

# 3. Fail fast with a clear message if the target port is already occupied
port_in_use=0
if command -v ss >/dev/null 2>&1; then
  if ss -ltnH "sport = :${PORT}" 2>/dev/null | grep -q .; then
    port_in_use=1
  fi
elif command -v lsof >/dev/null 2>&1; then
  if lsof -iTCP:"${PORT}" -sTCP:LISTEN -t >/dev/null 2>&1; then
    port_in_use=1
  fi
elif command -v python3 >/dev/null 2>&1; then
  if ! python3 -c "import socket, sys; s=socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(('0.0.0.0', int(sys.argv[1]))); s.close()" "${PORT}" 2>/dev/null; then
    port_in_use=1
  fi
fi

if [ "${port_in_use}" -eq 1 ]; then
  echo "❌ Port ${PORT} is already in use." >&2
  echo "   Stop the existing process on port ${PORT} or start on another port: PORT=8103 ./start.sh" >&2
  exit 1
fi

# 4. Ensure Python virtual environment & dependencies via uv
if [ ! -d ".venv" ] || ! .venv/bin/python -c "import fastapi, duckdb, dlt, uvicorn" >/dev/null 2>&1; then
  if ! command -v uv >/dev/null 2>&1; then
    echo "❌ 'uv' is required to install Python dependencies." >&2
    echo "   Install it via: curl -LsSf https://astral.sh/uv/install.sh | sh" >&2
    exit 1
  fi
  echo "==> Syncing Python virtual environment and dependencies with uv..."
  if [ -f "uv.lock" ]; then
    uv sync --frozen || uv sync
  else
    uv venv --python 3.13
    uv pip install -e ".[dev]"
  fi
fi

# 5. Build frontend if web/dist is missing
if [ ! -f "web/dist/index.html" ]; then
  echo "==> Building frontend (web/dist missing)..."
  (
    cd web
    if [ ! -d "node_modules" ]; then
      npm install
    fi
    npm run build
  )
fi

echo ""
echo "==> Starting Open Attribution (AI Commerce)..."
echo "==> Open http://localhost:${PORT}"
echo ""
exec .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port "${PORT}"
