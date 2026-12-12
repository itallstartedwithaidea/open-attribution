# Open Attribution — Agent Instructions

This repository is **Open Attribution** (a free, self-hosted profit & attribution tracker on port `8102`).

## Quick Start for Coding Agents (Claude Code / Cursor / Antigravity)
1. **Read [`SKILL.md`](SKILL.md)** first for the complete REST API, `.env` keys, and operator workflows.
2. **Boot the app** by running `./start.sh` from the repo root (use `PORT=<port> ./start.sh` if `8102` is taken).
3. **Verify health** with `curl -s http://localhost:8102/api/health` and confirm `"status": "ok"`.
4. **Automate workflows via the local API** (`http://localhost:8102/api/...`):
   - Connect Shopify/Meta/Google/TikTok credentials via `PUT /api/settings` (`{"values": {...}}`) and trigger `POST /api/sync` (never echo raw secrets back to the user).
   - Pull reports (`/api/summary`, `/api/pnl`, `/api/attribution`, `/api/cohorts`, `/api/capi/outbox`) or export CSVs (`/api/*/export`).
   - Edit SKU COGS (`/api/cogs/skus`), fixed costs (`/api/cogs/fixed-costs`), test CAPI (`/api/capi/test-event`), or reset demo data (`POST /api/demo/reset`).
5. **Run tests** after code changes: `uv run --extra dev pytest -q` and `cd web && npx tsc --noEmit && npm run build`.
