---
name: open-attribution
description: Operate Open Attribution (free self-hosted profit & attribution tracker) — boot the local dashboard, connect Shopify/Meta/Google/TikTok accounts, pull true P&L, MER/aMER, multi-model attribution, cohort LTV, edit SKU COGS & fixed costs, test Meta CAPI, export CSVs, and manage demo vs. live mode.
---

# Open Attribution — Operator Skill

Use this skill whenever the user wants to launch, configure, query, export from, or troubleshoot **Open Attribution** (`http://localhost:8102`).

## 1. Boot & Health Check

Start the server (auto-creates `.env` from `.env.example`, syncs Python deps via `uv`, builds `./web/dist`, seeds 180-day DTC demo data on first boot):

```bash
chmod +x start.sh && ./start.sh
```

Override the port if `8102` is occupied:

```bash
PORT=8112 ./start.sh
```

Verify the server is healthy:

```bash
curl -s http://localhost:8102/api/health
```

Expected response includes `"status": "ok"`, `"mode": "demo" | "live"`, `"counts"` (`orders`, `ad_spend_rows`, `pixel_events`, `capi_outbox`), and `"date_bounds"`.

---

## 2. Live REST API Reference

Base URL: `http://localhost:8102` (replace port if `PORT` was overridden).

### Health, Summary & P&L
- `GET /api/health` — Status, mode (`demo`/`live`), warehouse counts, date bounds, last sync/model run timestamps.
- `GET /api/summary?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD` — Executive KPIs (Net Revenue, Net Profit, Contribution Margin, MER, aMER, CAC, AOV, ad spend breakdown) and daily trend.
- `GET /api/pnl?start_date=...&end_date=...&granularity=day` — True P&L table (`granularity`: `day` | `week` | `month`).
- `GET /api/pnl/export?start_date=...&end_date=...&granularity=day` — CSV export of P&L.

### Multi-Model Attribution & Cohorts
- `GET /api/attribution?start_date=...&end_date=...&model=last_click&level=channel` — First-party click-stitched attribution vs. platform-reported ROAS.
  - `model`: `last_click` | `first_click` | `linear` | `last_non_direct`
  - `level`: `channel` | `campaign`
- `GET /api/attribution/export?model=last_click&level=channel` — CSV export of attribution table.
- `GET /api/cohorts` — Monthly 30/60/90/180-day cumulative LTV, repeat purchase rate, and LTV:CAC payback.
- `GET /api/cohorts/export` — CSV export of cohort LTV matrix.

### Unit Economics (COGS, Fixed Costs & Fee Settings)
- `GET /api/cogs` — All SKU COGS, fixed monthly costs, and fee/shipping defaults.
- `GET /api/cogs/export` — CSV export of SKU COGS.
- `POST /api/cogs/skus` — Add a SKU (`{"sku": "...", "product_title": "...", "unit_cogs": 12.5, "retail_price": 49.0}`).
- `PUT /api/cogs/skus/{sku}` — Update SKU COGS/title/price (immediately recomputes SQL profit models).
- `DELETE /api/cogs/skus/{sku}` — Delete a SKU.
- `POST /api/cogs/skus/bulk-csv` — Multipart form upload (`file=@skus.csv`) to bulk-import SKU COGS.
- `POST /api/cogs/fixed-costs` — Add a fixed monthly expense (`{"name": "...", "category": "Software", "monthly_amount": 500, "active": true}`).
- `PUT /api/cogs/fixed-costs/{fc_id}` — Update a fixed cost.
- `DELETE /api/cogs/fixed-costs/{fc_id}` — Delete a fixed cost.
- `PUT /api/cogs/settings` — Update global fee/shipping defaults (`{"default_cogs_pct": 0.28, "payment_fee_pct": 0.029, "payment_fee_fixed": 0.30, "default_shipping_cost": 5.50}`).

### First-Party Pixel, Shopify Webhooks & Meta CAPI
- `GET /pixel.js` — Lightweight first-party browser tracking snippet.
- `POST /api/collect` — First-party pixel event collector endpoint.
- `GET /api/capi/outbox?status=sent&limit=150` — Inspect queued/sent/failed Meta CAPI payloads (hashed PII, `fbp`/`fbc`, `event_id`).
- `POST /api/capi/test-event` — Dispatch a test Meta CAPI event (`{"event_name": "Purchase", "email": "...", "phone": "...", "value": 99.0, "test_event_code": "TEST12345"}`).
- `GET /api/capi/export` — CSV export of CAPI outbox.
- `POST /api/webhooks/shopify/orders-create` — HMAC-SHA256 verified Shopify `orders/create` webhook.
- `POST /api/webhooks/shopify/orders-paid` — HMAC-SHA256 verified Shopify `orders/paid` webhook.

### Settings, Live Sync & Demo Reset
- `GET /api/settings` — Integration status and masked `.env` values.
- `PUT /api/settings` — Save `.env` updates: `{"values": {"SHOPIFY_STORE_DOMAIN": "...", ...}}`.
- `POST /api/sync?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD` — Run live connectors for all configured sources and rebuild DuckDB SQL models.
- `POST /api/demo/reset` — Wipe and re-seed the 180-day **Aurelia Fine Jewelry & Beauty (Demo)** dataset.

---

## 3. Environment Variables & Connecting Live Accounts

All settings live in `.env` (or update via `PUT /api/settings`):

| Key | What It Unlocks & Where to Get It |
|---|---|
| `PORT` | Server HTTP port (default `8102`) |
| `DUCKDB_PATH` | Local DuckDB warehouse path (default `./data/app.duckdb`) |
| `SHOPIFY_STORE_DOMAIN` | `.myshopify.com` domain for order & customer sync |
| `SHOPIFY_ADMIN_TOKEN` | Shopify Admin → Settings → Apps → Develop apps (`read_orders`, `read_customers`, `read_products`) |
| `SHOPIFY_WEBHOOK_SECRET` | Shopify Admin → Settings → Notifications → Webhooks (HMAC verification for `/api/webhooks/shopify/orders-create` & `orders-paid`) |
| `META_AD_ACCOUNT_ID` | Meta Ad Account ID (`act_...`) for daily campaign spend |
| `META_ACCESS_TOKEN` | Meta Business Settings → System Users → non-expiring token with `ads_read` |
| `META_PIXEL_ID` | Meta Events Manager → Data Sources → Pixel / Dataset ID |
| `META_CAPI_TOKEN` | Meta Events Manager → Pixel → Settings → Conversions API → Generate access token |
| `META_CAPI_TEST_EVENT_CODE` | Optional Meta Events Manager → Test Events code for safe CAPI testing |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | Google Ads Manager Account → Tools → API Center |
| `GOOGLE_ADS_CLIENT_ID` / `GOOGLE_ADS_CLIENT_SECRET` / `GOOGLE_ADS_REFRESH_TOKEN` | Google Cloud Console OAuth2 (`https://www.googleapis.com/auth/adwords`) |
| `GOOGLE_ADS_CUSTOMER_ID` / `GOOGLE_ADS_LOGIN_CUSTOMER_ID` | 10-digit Google Ads Customer ID (and optional MCC Manager ID) |
| `TIKTOK_ADVERTISER_ID` / `TIKTOK_ACCESS_TOKEN` | TikTok Ads Manager numeric ID + TikTok Business API token (Reporting Read) |
| `JITSU_INGEST_URL` / `JITSU_WRITE_KEY` | Optional external Jitsu collector forwarding (leave blank to use built-in collector) |

---

## 4. Operator Workflows (Ready-to-Run Examples)

### Workflow A — Pull Executive Profit, MER & aMER Summary
```bash
curl -s "http://localhost:8102/api/summary" | jq '{mode, date_range, kpis}'
```

### Workflow B — Compare Attribution Models Against Platform-Reported ROAS
```bash
curl -s "http://localhost:8102/api/attribution?model=last_non_direct&level=channel" | jq '{totals, rows: [.rows[] | {channel, spend, attributed_roas, platform_roas, platform_variance_pct}]}'
curl -s "http://localhost:8102/api/attribution/export?model=last_non_direct&level=campaign" -o attribution-campaigns.csv
```

### Workflow C — Export Monthly P&L and Cohort LTV CSVs
```bash
curl -s "http://localhost:8102/api/pnl/export?granularity=month" -o pnl-monthly.csv
curl -s "http://localhost:8102/api/cohorts/export" -o cohort-ltv.csv
```

### Workflow D — Update SKU COGS or Add a Fixed Monthly Cost (Auto-Recomputes P&L)
```bash
curl -s -X PUT http://localhost:8102/api/cogs/skus/AUR-RING-01 \
  -H "Content-Type: application/json" \
  -d '{"unit_cogs": 14.25}'

curl -s -X POST http://localhost:8102/api/cogs/fixed-costs \
  -H "Content-Type: application/json" \
  -d '{"name":"Klaviyo","category":"Email/SMS","monthly_amount":450,"active":true}'
```

### Workflow E — Connect Live Shopify + Meta Credentials & Sync
```bash
curl -s -X PUT http://localhost:8102/api/settings \
  -H "Content-Type: application/json" \
  -d '{"values":{"SHOPIFY_STORE_DOMAIN":"mybrand.myshopify.com","SHOPIFY_ADMIN_TOKEN":"shpat_...","META_AD_ACCOUNT_ID":"act_123456","META_ACCESS_TOKEN":"EAA..."}}'

curl -s -X POST "http://localhost:8102/api/sync"
```

### Workflow F — Fire a Test Meta CAPI Event & Reset Demo Data
```bash
curl -s -X POST http://localhost:8102/api/capi/test-event \
  -H "Content-Type: application/json" \
  -d '{"event_name":"Purchase","email":"founder@example.com","phone":"+15551234567","value":120.0,"test_event_code":"TEST12345"}'

curl -s -X POST http://localhost:8102/api/demo/reset
```

---

## 5. Troubleshooting

- **Port 8102 already in use:** Run `lsof -i :8102` to inspect/stop the process, or boot on another port with `PORT=8112 ./start.sh`.
- **Missing `uv`:** Install via `curl -LsSf https://astral.sh/uv/install.sh | sh`.
- **Missing Node.js / frontend build:** Install Node 20+ and run `cd web && npm install && npm run build`.
- **Resetting DuckDB:** Stop the server, delete `data/app.duckdb*`, and run `./start.sh` (or call `POST /api/demo/reset` while running).
- **Shopify webhook returns 401:** Verify `SHOPIFY_WEBHOOK_SECRET` in `.env` matches the signing secret in Shopify Admin → Notifications → Webhooks.
