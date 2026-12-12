## Open Triple Whale — Profit + Server-Side CAPI + Attribution Stack Architecture Blueprint

**Replaces:** Triple Whale, Northbeam (light), Lifetimely, Elevar · **Savings:** $300–$3,000+/mo · **Difficulty:** 2+ Weeks · **Hosting:** $20–60/mo

### What it replaces & why it's worth building
The expensive part of Triple Whale is (a) first-party pixel + server-side events to Meta, (b) a daily profit/MER view joining Shopify orders with ad spend and costs, and (c) cohort/LTV. All of it is buildable read-only — it reads Shopify data and sends events to ad platforms, and never edits the store.

### Verified repos to wire together
| Repo | Stars | Last push | License | Role in this tool |
|---|---|---|---|---|
| [jitsucom/jitsu](https://github.com/jitsucom/jitsu) | ★5,157 | 2026-12-11 | Free for business (`MIT`) | Self-hosted event collector (Segment alternative): receives first-party pixel + Shopify webhook events and routes them. |
| [stape-io/facebook-tag](https://github.com/stape-io/facebook-tag) | ★53 | 2026-11-30 | Free for business (`Apache-2.0`) | Server-side GTM tag that sends events to Meta Conversions API. |
| [facebookincubator/ConversionsAPI-Tag-for-GoogleTagManager](https://github.com/facebookincubator/ConversionsAPI-Tag-for-GoogleTagManager) | ★81 | 2026-06-03 | Free for business (`Apache-2.0`) | Meta's own server GTM CAPI tag (alternative to Stape's). |
| [dlt-hub/dlt](https://github.com/dlt-hub/dlt) | ★6,203 | 2026-12-11 | Free for business (`Apache-2.0`) | Loads Shopify orders + Meta/TikTok/Google spend into the warehouse. |
| [fivetran/dbt_shopify](https://github.com/fivetran/dbt_shopify) | ★85 | 2026-12-09 | Free for business (`Apache-2.0`) | Prebuilt dbt models for Shopify orders, customers, cohorts, refunds. |
| [evidence-dev/evidence](https://github.com/evidence-dev/evidence) | ★7,187 | 2026-12-12 | Free for business (`MIT`) | Profit/MER/cohort dashboards. |

### Architecture & data flow
1. Browser: Shopify Customer Events (web pixel, set up in Shopify admin → Customer events) sends `page_viewed`, `product_viewed`, `checkout_completed` with a first-party `event_id` + click IDs (fbclid, ttclid, gclid, UTMs) to Jitsu.
2. Server: Shopify `orders/paid` webhook → Jitsu (or a small endpoint) → server GTM container with the Meta CAPI tag → Meta, using the same `event_id` for deduplication with the browser pixel, plus hashed email/phone.
3. Warehouse: daily dlt loads → `shopify_orders`, `ad_spend_daily` (Meta, TikTok, Google).
4. dbt: dbt_shopify models + custom `daily_pnl` = revenue − refunds − COGS (from a `cogs` table or Shopify unit cost) − shipping − fees − ad spend; `mer` = revenue / total spend; `ncac` = new-customer spend / new customers; cohorts by first-order month.
5. Attribution table: last-click from stored click IDs/UTMs + platform-reported conversions side by side (no black-box model).
6. Evidence dashboard: Today / MTD P&L, MER, nCAC, cohort LTV curves, channel table.

### Glue code the build agent needs to write
- Shopify custom pixel code (Customer events) posting to Jitsu with `event_id` = Shopify event ID.
- `POST /webhooks/shopify/orders-paid` — verify HMAC, map order → CAPI Purchase payload (value, currency, content_ids, hashed em/ph, fbp/fbc from note attributes), forward to server GTM.
- Cart attribute snippet saving `_fbc`, `_fbp`, `ttclid`, UTMs onto the order so the server event can carry them.
- dlt pipelines `shopify_orders.py` (Admin GraphQL bulk export), `meta_spend.py`, `tiktok_spend.py`.
- dbt models `daily_pnl`, `mer_daily`, `ncac_daily`, `cohort_ltv`, `utm_last_click`.
- `cogs` CSV upload page or Google Sheet sync; Evidence pages `/pnl`, `/cohorts`, `/channels`.

### Hosting & ongoing cost
- Jitsu + server GTM container on Railway/Cloud Run: ≈ $15–40/mo at DTC volume.
- Postgres/DuckDB warehouse + dbt in a cron: ≈ $5–15/mo.
- Evidence on Cloudflare Pages: $0.

### Honest gotchas & hard limits
- Reading customer emails/phones from Shopify needs protected customer data access for the app; a custom app on your own store is the simplest path.
- Get deduplication right (same `event_name` + `event_id` from browser and server) or Meta double-counts purchases.
- Respect consent: the Shopify Customer Privacy API must gate tracking for EU/UK visitors.
- No open-source stack gives you Northbeam-style modeled multi-touch attribution out of the box — pair deterministic click attribution with MER/aMER trends and Marketing Mix Modeling (MMM) for top-down budget questions.
- Triple Whale still wins on mobile app, instant setup and benchmark data across brands.

---

