# Open Attribution — Free Self-Hosted Profit & Attribution Tracking

Stop paying **$300+/mo** for profit-dashboard, LTV, and server-side CAPI SaaS tools just to see your true daily profit, MER, cohort LTV, and first-party attribution.

**Open Attribution** is a free, open-source, obsidian dark-mode DTC profit, attribution, and server-side Meta CAPI stack built by the **[AI Commerce Community](https://ai-commerce-community.up.railway.app)**. Run it locally on your own Mac/PC (or self-host via Docker) for **$0/mo** — powered by DuckDB, FastAPI, plain SQL models, and React, with a deterministic 180-day seeded demo dataset ready on first boot.

---

## What It Does

- **Executive Summary & True P&L:** Tracks Gross Revenue, Discounts, Refunds, Net Revenue, per-SKU landed COGS, shipping, payment fees, Meta/Google/TikTok ad spend, prorated fixed monthly costs, Contribution Margin, Net Profit, MER, aMER (NC-ROAS), CAC, and AOV by day, week, or month — with one-click CSV export.
- **Multi-Model First-Party Attribution:** Ships a lightweight first-party `/pixel.js` + `/api/collect` collector and transparent SQL click-stitching across 4 models (**Last Click**, **First Click**, **Linear**, **Last Non-Direct**) compared side-by-side against platform-reported ROAS to expose over-reporting.
- **Monthly Cohort LTV & Payback:** Computes 30 / 60 / 90 / 180-day cumulative LTV curves, repeat purchase rates, and cohort LTV:CAC payback ratios directly in DuckDB SQL.
- **Server-Side Meta CAPI + Deduplication:** Receives HMAC-SHA256 verified Shopify `orders/create` and `orders/paid` webhooks, normalizes and SHA-256 hashes customer PII (`em`/`ph`), attaches `fbp`/`fbc` + browser `event_id` deduplication, and dispatches to Meta Conversions API with a full JSON payload inspector and test event simulator.
- **Live Unit Economics Editor:** Edit per-SKU landed COGS inline, add/delete SKUs, bulk-import a SKU CSV, adjust payment/shipping fees, or toggle fixed monthly expenses — every change immediately recomputes all SQL profit models.
- **Read-Only Live Data Connectors:** Built-in `dlt`-compatible connectors for Shopify Admin GraphQL, Meta Marketing API, Google Ads GAQL, and TikTok Marketing API that remain strictly idle until you add your own API keys.
- **Obsidian Dark UI + Light Mode Toggle:** Defaults to obsidian dark mode with a persisted light-mode toggle and a clear `DEMO DATA` badge when running on seeded demo data.

---

## Option 1 · 1-Prompt Setup (Claude Code / Antigravity / Cursor) — Fastest

Paste this single sentence into **Claude Code**, **Antigravity**, or **Cursor**:

> *"Clone `https://github.com/utopis/open-attribution`, run `./start.sh`, wait until `http://localhost:8102/api/health` responds OK, and give me the local URL so I can open the dashboard."*

> **Built-in AI Agent Support:** This repo includes [`SKILL.md`](SKILL.md) and [`CLAUDE.md`](CLAUDE.md) at the root so Claude Code, Antigravity, and Cursor can automatically boot the app, connect Shopify/Meta/Google/TikTok keys, pull P&L/MER/cohort/attribution reports, update SKU COGS, test Meta CAPI, and export CSVs via the local API.

---

## Option 2 · 1-Command Terminal Setup (Mac / Linux)

Requires Python 3.13+, [`uv`](https://docs.astral.sh/uv/), and Node.js 20+ (only needed on first run to compile the React UI).

```bash
git clone https://github.com/utopis/open-attribution.git
cd open-attribution
./start.sh
```

Then open **`http://localhost:8102`** in your browser.

`start.sh` automatically copies `.env.example` to `.env` (if missing), syncs Python dependencies via `uv`, builds `web/dist` (if missing), seeds the 180-day demo dataset on first boot, and starts the server. Override the port anytime with `PORT=8103 ./start.sh`.

---

## Option 3 · Docker

```bash
git clone https://github.com/utopis/open-attribution.git
cd open-attribution
docker compose up -d --build
```

Then open **`http://localhost:8102`**. Your local DuckDB warehouse persists in `./data/app.duckdb`.

---

## Connecting Live Data

By default, Open Attribution starts in **Demo Mode** with a deterministic 180-day sample DTC dataset (`Aurelia Fine Jewelry & Beauty (Demo)`). To connect your real store and ad accounts, copy `.env.example` to `.env` and fill in your keys — or enter them directly on the **Settings** tab in the UI (secrets are saved locally to `.env` and masked on read) — then click **Run Live Sync**.

| `.env` Key | Required For | Where to Get It |
|---|---|---|
| `PORT` | Server port (default `8102`) | Optional local override |
| `DUCKDB_PATH` | Local warehouse file (default `./data/app.duckdb`) | Optional path override |
| `SHOPIFY_STORE_DOMAIN` | Shopify orders & customers | Your `.myshopify.com` domain (e.g. `brand.myshopify.com`) |
| `SHOPIFY_ADMIN_TOKEN` | Read-only Shopify GraphQL sync | Shopify Admin → Settings → Apps → Develop apps (`read_orders`, `read_customers`, `read_products`) |
| `SHOPIFY_WEBHOOK_SECRET` | Verifying `orders/create` & `orders/paid` webhooks | Shopify Admin → Settings → Notifications → Webhooks (point to `/api/webhooks/shopify/orders-create`) |
| `META_AD_ACCOUNT_ID` | Meta daily campaign spend | Meta Ads Manager URL or Business Settings (`act_...`) |
| `META_ACCESS_TOKEN` | Meta Marketing API reporting | Meta Business Settings → System Users → Token with `ads_read` |
| `META_PIXEL_ID` | Server-side Meta CAPI | Meta Events Manager → Data Sources → Pixel / Dataset ID |
| `META_CAPI_TOKEN` | Server-side Meta CAPI dispatch | Meta Events Manager → Pixel → Settings → Conversions API → Generate access token |
| `META_CAPI_TEST_EVENT_CODE` | Testing CAPI without polluting live data | Meta Events Manager → Test Events tab (optional) |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | Google Ads daily campaign spend | Google Ads Manager Account → Tools → API Center |
| `GOOGLE_ADS_CLIENT_ID` | Google Ads OAuth2 | Google Cloud Console → APIs & Services → Credentials |
| `GOOGLE_ADS_CLIENT_SECRET` | Google Ads OAuth2 | Google Cloud Console → APIs & Services → Credentials |
| `GOOGLE_ADS_REFRESH_TOKEN` | Google Ads OAuth2 (`adwords` scope) | OAuth2 consent flow for `https://www.googleapis.com/auth/adwords` |
| `GOOGLE_ADS_CUSTOMER_ID` | Google Ads account target | 10-digit Customer ID in Google Ads top bar |
| `GOOGLE_ADS_LOGIN_CUSTOMER_ID` | Google Ads MCC manager account (optional) | 10-digit Manager Account ID if querying under an MCC |
| `TIKTOK_ADVERTISER_ID` | TikTok daily campaign spend | TikTok Ads Manager URL (numeric Advertiser ID) |
| `TIKTOK_ACCESS_TOKEN` | TikTok Marketing API reporting | TikTok for Business Developers → App with Reporting read access |
| `JITSU_INGEST_URL` | Optional external Jitsu collector | Self-hosted Jitsu HTTP stream URL (leave blank to use built-in collector) |
| `JITSU_WRITE_KEY` | Optional external Jitsu auth | Jitsu HTTP stream write key |

After adding keys, copy the `/pixel.js`, **Shopify Customer Events**, and **Cart Attributes** snippets from the **Pixel & CAPI** tab onto your storefront so `_fbp`, `_fbc`, click IDs, and deduplication `event_id` attach cleanly to every order.

---

## Architecture & Honest Limits

- **Warehouse & SQL Models:** DuckDB (`./data/app.duckdb`) runs 8 plain SQL models in `./models/*.sql` (`stg_orders` → `stg_sessions` → `daily_pnl` → `mer_ncac_daily` → `cohort_ltv` → `attribution_touches` → channel & campaign summaries).
- **Shopify Protected Customer Data:** Reading customer emails/phones via API requires Protected Customer Data approval — creating a **Custom App** on your own store is the fastest path.
- **Meta CAPI Deduplication:** Browser Meta Pixel and server-side webhook must send the exact same `event_name` and `event_id` so Meta Events Manager deduplicates properly.
- **Consent Gating:** For EU/UK traffic, keep Shopify Customer Privacy API consent checks enabled before firing `/pixel.js` or CAPI events.
- **Click Attribution vs. Incrementality:** Provides transparent deterministic click-stitching models (Last Click, First Click, Linear, Last Non-Direct) alongside MER/aMER — not black-box modeled MTA or geo-lift holdouts.

---

## Want to Turn Clean Profit & Attribution Data Into Winning Ads?

Knowing your real profit, MER, and channel ROAS is step one — turning those insights into high-converting creatives, stronger offers, and scalable AI ad systems is what we build inside the **[AI Commerce Community](https://ai-commerce-community.up.railway.app)**:

- **Open-source e-commerce tools** replacing expensive monthly SaaS subscriptions
- **AI creative & agentic ad workflows** built for Claude Code, Antigravity, and Cursor
- **Operators and builders** sharing practical attribution, CRO, and paid acquisition playbooks

👉 **[Join the AI Commerce Community →](https://ai-commerce-community.up.railway.app)**

---

---

## Unlock All 13+ Free E-Commerce Repos & Private AI Agent Skills

This tool is just **1 of 13+ open-source e-commerce SaaS replacements** built by the **[AI Commerce Community](https://ai-commerce-community.up.railway.app)** — covering Creative Analytics, 1st-Party Attribution, Store & Meta Ad Spy, GEO/SEO AI Search, AI Ad Ripper, Creator CRM, Landing Page Builder, MMM Budget Planner, Server-Side Tracking, AI Helpdesk, LTV Cohorts, AI Shopping Agent, and SMS Commerce.

Inside the **[AI Commerce Community](https://ai-commerce-community.up.railway.app)** you get:
- **Every free & member-only e-commerce repo** in one place (with `SKILL.md` agent setups for Claude Code, Antigravity & Cursor)
- **Private agentic ad-creation, AI B-roll, and one-shot creative workflows**
- **50%+ off frontier AI models** and 40+ 8- and 9-figure operators sharing what is working right now

👉 **[Join the AI Commerce Community for all our other repos →](https://ai-commerce-community.up.railway.app)**


## License & Attribution

MIT License — see [LICENSE](LICENSE).

Built on top of and inspired by these open-source projects:

- **[dlt-hub/dlt](https://github.com/dlt-hub/dlt)** (`Apache-2.0`) — Python data ingestion framework.
- **[fivetran/dbt_shopify](https://github.com/fivetran/dbt_shopify)** (`Apache-2.0`) — SQL modeling patterns for Shopify orders, line items, and customer cohorts.
- **[jitsucom/jitsu](https://github.com/jitsucom/jitsu)** (`MIT`) — First-party event collector architecture and optional forwarding target.
- **[stape-io/facebook-tag](https://github.com/stape-io/facebook-tag)** (`Apache-2.0`) — Meta Conversions API payload structure, PII hashing, and `fbp`/`fbc` forwarding reference.
- **[facebookincubator/ConversionsAPI-Tag-for-GoogleTagManager](https://github.com/facebookincubator/ConversionsAPI-Tag-for-GoogleTagManager)** (`Apache-2.0`) — Official Meta Conversions API event specification and browser/server `event_id` deduplication reference.
- **[evidence-dev/evidence](https://github.com/evidence-dev/evidence)** (`MIT`) — SQL-first BI inspiration; DuckDB tables produced here can also be queried directly by Evidence.
- **[duckdb/duckdb](https://github.com/duckdb/duckdb)** (`MIT`) — In-process analytical database powering the local warehouse and SQL model runner.
