# QA Notes — Open Triple Whale

## Summary of Bugs / Holes Found & Fixed

1. **500 Internal Server Error on `POST /api/cogs/skus` and `POST /api/cogs/skus/bulk-csv` (DuckDB 2.0 BinderException)**
   - **Finding:** Creating/upserting a SKU or uploading a SKU CSV crashed with `_duckdb.BinderException: Table "sku_cogs" does not have a column named "CURRENT_TIMESTAMP"` inside `ON CONFLICT (sku) DO UPDATE SET ... updated_at = CURRENT_TIMESTAMP` (observed in both API probing and Playwright clicking "Add SKU").
   - **Fix:** Passed explicit UTC `datetime` parameter and used `updated_at = excluded.updated_at` in `INSERT ... ON CONFLICT` (and parameterized `updated_at = ?` in `PUT /api/cogs/skus/{sku}`). Also added `DELETE /api/cogs/skus/{sku}` (`app/main.py`, `web/src/api.ts`, `web/src/views/CogsView.tsx`).

2. **500 Internal Server Error & UTF-8 BOM data loss on `POST /api/cogs/skus/bulk-csv`**
   - **Finding:** Non-numeric CSV values triggered unhandled `ValueError` (500); negative values were accepted; empty CSVs returned `200 {"imported": 0}`; UTF-8 BOM headers (`\ufeffsku`) silently imported 0 rows.
   - **Fix:** Decoded with `utf-8-sig`, validated required `sku` header, validated finite non-negative numbers with row-level `400 Bad Request` JSON errors, and rejected empty/0-row uploads with `400` (`app/main.py`).

3. **500 Internal Server Error on malformed Shopify webhooks (`POST /api/webhooks/shopify/orders-create` & `orders-paid`)**
   - **Finding:** Sending a JSON array `[1,2,3]` caused `AttributeError` (500), and invalid numeric fields (e.g. `"subtotal_price": "not-a-float"`) caused `ValueError` (500).
   - **Fix:** Enforced JSON object check and added `_safe_float`/`_safe_int` helpers plus type guards for `customer`, `line_items`, `note_attributes`, `billing_address`, `payment_gateway_names`, and `client_details`, returning clean `400` JSON errors (`app/main.py`).

4. **Missing input validation & 404 checks on mutation/query endpoints**
   - **Finding:** Whitespace-only strings were accepted by `POST /api/cogs/skus`, `POST /api/cogs/fixed-costs`, and `POST /api/collect`; negative values were accepted by `POST /api/collect` (`revenue`) and `POST /api/capi/test-event` (`value`); `DELETE /api/cogs/fixed-costs/{fc_id}` returned `200` for non-existent IDs; inverted date ranges (`start_date > end_date`) were silently clamped instead of rejected.
   - **Fix:** Added Pydantic validators (`min_length=1`, stripped non-empty checks, `ge=0`, `allow_inf_nan=False`, fixed-cost `end_date >= start_date`), added existence check returning `404` on `DELETE /api/cogs/fixed-costs/{fc_id}`, and returned `400` when `start_date > end_date` (`app/main.py`).

5. **Organic Search sessions misclassified as Paid Google Ads in attribution SQL**
   - **Finding:** `models/02_stg_sessions.sql` and `models/06_attribution_touches.sql` checked `utm_source IN ('google', ...)` before `utm_medium IN ('organic', 'seo', ...)`, causing every organic Google session (`utm_source='google', utm_medium='organic'`) to be counted as paid `google` and omitting the `organic` channel completely.
   - **Fix:** Evaluated `utm_medium IN ('organic', 'seo', 'organic_social')` (when click IDs are empty) before paid `google` source matching (`models/02_stg_sessions.sql`, `models/06_attribution_touches.sql`). Verified `['meta', 'google', 'tiktok', 'email', 'direct', 'organic']` all appear in `/api/attribution`.

6. **Malformed empty CSV export (`no_data`)**
   - **Finding:** Exporting an empty date range (e.g. `GET /api/pnl/export?start_date=2030-01-01&end_date=2030-01-10`) returned `no_data\n` instead of a valid CSV header row.
   - **Fix:** Passed explicit `default_headers` into `_csv_response` for P&L, Attribution, Cohorts, COGS, and CAPI exports so empty exports still emit valid CSV headers (`app/main.py`).

7. **Live sync destructively cleared demo tables before confirming connector success**
   - **Finding:** `run_live_sync` deleted all demo rows before attempting API calls; if connectors failed, the database was left empty in `live` mode.
   - **Fix:** Fetched connector data first and only cleared demo tables once at least one connector succeeded; surfaced `status: "error"` or `"partial"` cleanly (`app/connectors/sync_manager.py`, `web/src/views/SettingsView.tsx`).

8. **`uv sync` did not install `pytest` by default**
   - **Finding:** `pytest` was only listed under `[project.optional-dependencies]`, so `uv sync && uv run pytest -q` failed with `Failed to spawn: pytest`.
   - **Fix:** Added `[dependency-groups] dev` in `pyproject.toml` so `uv sync && uv run pytest -q` works out of the box (`pyproject.toml`).

9. **Frontend unhandled promise rejections, zero-value form bug, missing error/empty states & mobile polish**
   - **Finding:**
     - None of the 7 views caught API errors on initial fetch, and none of the 7 mutation handlers in `CogsView` had `try/catch` (causing uncaught page errors on 4xx/5xx).
     - `parseFloat(val) || fallback` in `CogsView` and `CapiView` made it impossible to save `0` (e.g., `$0` shipping or `0%` fee).
     - `CapiView` error toast rendered in emerald green, snippet tabs didn't wrap on 390px mobile, modal lacked Escape-key closing, and status filter pills weren't exposed.
     - `SummaryView` paid channels grid used `grid-cols-3` on mobile (squished at 390px) and had no empty-range notice.
     - Clearing a date input in `App.tsx` unmounted `PnlView`/`AttributionView`; mobile view hid the sidebar AI Commerce Community CTA completely.
   - **Fix:** Added structured error parsing (`web/src/api.ts`), error/loading/empty states across all views, `try/catch` + finite-number validation in `CogsView` and `CapiView`, Escape-key modal close and status filter pills in `CapiView`, responsive grids/forms (`grid-cols-1 sm:grid-cols-3`, `flex-wrap`), safe date range guards, and an AI Commerce Community CTA card in the sidebar plus compact mobile footer (`web/src/App.tsx`, `web/src/api.ts`, `web/src/views/*.tsx`).

10. **Branding, `./start.sh` port-busy guard, Docker Compose & Docs**
    - **Finding:** Old "Free Triple Whale" naming remained in UI, `<title>`, FastAPI title, `pyproject.toml`, `start.sh`, `docker-compose.yml`, `.env.example`, `README.md`, and `BLUEPRINT.md`; `start.sh` lacked a port-busy pre-check; `docker-compose.yml` required `.env` to exist before `docker compose up`.
    - **Fix:** Standardized product branding to **Open Triple Whale** across backend, frontend, configs, and docs; added port validation and port-in-use detection with clear error message to `start.sh`; updated `docker-compose.yml` (`open-triple-whale`, `env_file` with `required: false`, port `8102`), `.gitignore`, `README.md` (matching `open-ad-spy` structure), and `BLUEPRINT.md`.

---

## Automated Verification Results

### Pytest Suite
- Command: `uv sync && uv run pytest -q`
- Result: **15 passed**, 0 failed (1 third-party deprecation warning from Starlette/httpx) in 5.00s.
- Includes 4 new regression test suites in `tests/test_app.py` covering SKU create/upsert/delete, CSV BOM & invalid CSV validation, fixed-cost 404/422 & inverted date guards, empty CSV headers, malformed Shopify webhooks, and `organic` channel classification.

### Frontend Typecheck & Production Build
- Command: `cd web && npx tsc --noEmit && npm run build`
- Result: **Passed** with 0 TypeScript errors and clean Vite production bundle (`web/dist/index.html`, `dist/assets/index-*.css`, `dist/assets/index-*.js`).

### `./start.sh` Port Handling
- Started cleanly with `PORT=8102 ./start.sh` (auto-created `.env`, booted Uvicorn on port `8102`).
- Re-running `PORT=8102 ./start.sh` while busy exited non-zero with clear error: `Port 8102 is already in use. Stop the existing process on port 8102 or start on another port: PORT=8103 ./start.sh`.

---

## API Routes Exercised (Post-Fix, Zero 500s)

| Method | Route / Input | Status |
|---|---|---|
| `GET` | `/api/health` | `200` |
| `GET` | `/pixel.js` | `200` |
| `GET` | `/` (SPA root) | `200` |
| `GET` | `/api/nonexistent` | `404` |
| `GET` | `/api/summary` (default, date range, empty future range) | `200` |
| `GET` | `/api/summary?start_date=bad-date` | `422` |
| `GET` | `/api/summary?start_date=2026-12-01&end_date=2026-11-01` | `400` |
| `GET` | `/api/pnl?granularity=day\|week\|month` | `200` |
| `GET` | `/api/pnl?granularity=year` | `422` |
| `GET` | `/api/pnl/export` (valid & empty future range with headers) | `200` |
| `GET` | `/api/attribution?model=last_click\|first_click\|linear\|last_non_direct&level=channel\|campaign` | `200` |
| `GET` | `/api/attribution?model=invalid` / `level=adset` | `422` |
| `GET` | `/api/attribution/export` | `200` |
| `GET` | `/api/cohorts` & `/api/cohorts/export` | `200` |
| `GET` | `/api/cogs` & `/api/cogs/export` | `200` |
| `POST` | `/api/cogs/skus` (valid) / (empty sku, negative cogs) | `200` / `422` |
| `PUT` | `/api/cogs/skus/{sku}` (valid) / (missing SKU) | `200` / `404` |
| `DELETE` | `/api/cogs/skus/{sku}` (valid) / (missing SKU) | `200` / `404` |
| `POST` | `/api/cogs/skus/bulk-csv` (valid & UTF-8 BOM) / (bad number, negative, empty) | `200` / `400` |
| `POST` | `/api/cogs/fixed-costs` (valid) / (empty name, negative amount) | `200` / `422` |
| `PUT` | `/api/cogs/fixed-costs/{id}` (valid) / (missing ID) | `200` / `404` |
| `DELETE` | `/api/cogs/fixed-costs/{id}` (valid) / (missing ID) | `200` / `404` |
| `PUT` | `/api/cogs/settings` (valid) / (`default_cogs_pct > 100`) | `200` / `422` |
| `POST` | `/api/collect` (valid, consent=false) / (empty `event_name`, negative `revenue`) | `200` / `422` |
| `GET` | `/api/capi/outbox` (all, filtered) / (`limit=9999`) | `200` / `422` |
| `POST` | `/api/capi/test-event` (valid) / (negative `value`) | `200` / `422` |
| `GET` | `/api/capi/export` | `200` |
| `POST` | `/api/webhooks/shopify/orders-create` & `orders-paid` (valid) | `200` |
| `POST` | `/api/webhooks/shopify/orders-create` (invalid JSON, JSON array, bad numeric subtotal) | `400` |
| `GET` | `/api/settings` & `PUT /api/settings` | `200` |
| `POST` | `/api/sync` (unconfigured) / (inverted dates) | `200` / `400` |
| `POST` | `/api/demo/reset` | `200` |

---

## Playwright Browser QA (Headless Chrome)

Tested interactively across all 7 tabs, date presets, dark/light theme toggle + reload persistence, table search & sorting, attribution model/level toggles, CAPI status filters, snippet tabs, test event form, payload inspector modal (open + Escape close), COGS SKU add/delete, fixed cost add/delete, cost settings save, and Settings live sync/demo reset.

| Page / Tab | Desktop (1440×900) Console Errors | Mobile (390×844) Console Errors | Horizontal Overflow |
|---|---|---|---|
| Summary | 0 | 0 | None (1440px / 390px) |
| Profit & Loss | 0 | 0 | None (1440px / 390px) |
| Attribution | 0 | 0 | None (1440px / 390px) |
| Cohorts & LTV | 0 | 0 | None (1440px / 390px) |
| Pixel & CAPI | 0 | 0 | None (1440px / 390px) |
| COGS & Costs | 0 | 0 | None (1440px / 390px) |
| Settings | 0 | 0 | None (1440px / 390px) |

- **Total uncaught page errors:** 0 (desktop & mobile)
- **Total failed network requests (≥400):** 0 (desktop & mobile)
- **Server cleanup:** Stopped server daemon and verified port `8102` is free via `ss -ltn | grep 8102`.
