"""Deterministic demo dataset generator for Open Attribution.

Generates 180 days of realistic DTC jewelry & clean beauty data ("Aurelle Jewelry"):
- 14 SKUs with realistic unit COGS and retail prices
- Multi-item Shopify orders with new & repeat customer cohort trajectories (30/60/90/180d LTV)
- Meta, Google Ads, and TikTok daily campaign spend & platform-reported conversions
- Multi-touch first-party pixel sessions stitched to orders (showing clear differences across
  Last Click, First Click, Linear, and Last Non-Direct attribution models)
- Fixed monthly operating costs
- Sample Meta CAPI outbox events (hashed PII, event_id dedup, test_event_code)

Run manually to reset demo data:
    python -m app.seed
"""

from __future__ import annotations

import csv
import hashlib
import json
import math
import random
import tempfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from app.db import Database, db as default_db
from app.sql_runner import run_sql_models

SKUS: list[tuple[str, str, float, float]] = [
    # (sku, product_title, unit_cogs, retail_price)
    ("AUR-NECK-01", "18k Vermeil Herringbone Chain", 38.50, 168.00),
    ("AUR-NECK-02", "Solitaire Pearl Pendant Necklace", 32.00, 148.00),
    ("AUR-RING-01", "Pave Dome Signet Ring", 29.00, 128.00),
    ("AUR-RING-02", "Twisted Eternity Band", 22.50, 98.00),
    ("AUR-EAR-01", "Sculpted Croissant Hoops", 19.50, 88.00),
    ("AUR-EAR-02", "Micro-Pave Huggie Set", 24.00, 112.00),
    ("AUR-BRAC-01", "Tennis Bracelet — Lab Cubic", 46.00, 210.00),
    ("AUR-BRAC-02", "Paperclip Link Bracelet", 26.00, 118.00),
    ("AUR-SET-01", "Signature Layering Trio Bundle", 74.00, 325.00),
    ("AUR-SKN-01", "Luminous Botanical Face Oil 30ml", 14.20, 74.00),
    ("AUR-SKN-02", "Peptide Barrier Repair Cream", 13.80, 68.00),
    ("AUR-SKN-03", "Rose Quartz Gua Sha + Serum Kit", 21.50, 108.00),
    ("AUR-SKN-04", "Velvet Lip Treatment Duo", 9.60, 44.00),
    ("AUR-GIFT-01", "Velvet Travel Jewelry Case", 12.00, 58.00),
]

CAMPAIGNS: list[dict[str, Any]] = [
    # Meta (highest prospecting volume + retargeting; platform over-reports ~1.30x)
    {"channel": "meta", "id": "meta_cmp_01", "name": "META | Prospecting — Broad UGC", "base_spend": 1420.0, "cpm": 18.5, "ctr": 0.0155, "overreport": 1.32},
    {"channel": "meta", "id": "meta_cmp_02", "name": "META | Advantage+ Shopping (ASC)", "base_spend": 1180.0, "cpm": 21.0, "ctr": 0.0180, "overreport": 1.38},
    {"channel": "meta", "id": "meta_cmp_03", "name": "META | Retargeting — DPA & Reviews", "base_spend": 460.0, "cpm": 24.0, "ctr": 0.0225, "overreport": 1.48},
    # Google (Brand captures last-click well; PMax drives mid-funnel)
    {"channel": "google", "id": "goog_cmp_01", "name": "GOOGLE | Brand Exact Search", "base_spend": 380.0, "cpm": 34.0, "ctr": 0.0850, "overreport": 1.12},
    {"channel": "google", "id": "goog_cmp_02", "name": "GOOGLE | PMax — Jewelry Bestsellers", "base_spend": 820.0, "cpm": 22.0, "ctr": 0.0210, "overreport": 1.22},
    {"channel": "google", "id": "goog_cmp_03", "name": "GOOGLE | Non-Brand Shopping", "base_spend": 410.0, "cpm": 19.5, "ctr": 0.0170, "overreport": 1.15},
    # TikTok (strong top-of-funnel first-click discovery; weaker last-click; high platform view-through claim)
    {"channel": "tiktok", "id": "tt_cmp_01", "name": "TIKTOK | Spark Ads — Creator Whitelist", "base_spend": 680.0, "cpm": 9.8, "ctr": 0.0135, "overreport": 1.42},
    {"channel": "tiktok", "id": "tt_cmp_02", "name": "TIKTOK | Smart Performance — Bundles", "base_spend": 410.0, "cpm": 11.2, "ctr": 0.0145, "overreport": 1.35},
]

FIXED_COSTS_SEED: list[tuple[str, str, str, float]] = [
    ("fc_payroll", "Core Team & Operations Payroll", "Payroll", 32000.0),
    ("fc_creative", "UGC & Paid Creative Production", "Creative", 9500.0),
    ("fc_shopify", "Shopify Plus & App Stack", "Software", 3400.0),
    ("fc_klaviyo", "Klaviyo Email + SMS Platform", "Software", 2850.0),
    ("fc_3pl", "3PL Warehouse Storage & Account Fee", "Fulfillment", 4200.0),
    ("fc_agency", "Fractional CFO & Bookkeeping", "G&A", 3500.0),
]


_ROAS_SPREAD = [1.05, 0.95, 0.85, 0.7, 0.55, 0.45, 0.9, 1.1, 0.62, 0.8, 0.5, 1.0, 0.74, 0.4, 0.92, 0.6, 0.84]
PACK_PATH = Path(__file__).resolve().parent / "data" / "demo_pack" / "creatives.json"


def _build_creative_rows(spend_rows: list[tuple[Any, ...]], first_day: date, last_day: date) -> list[tuple[Any, ...]]:
    """Split each day's Meta/TikTok campaign spend across the real demo creatives (deterministic)."""
    if not PACK_PATH.exists():
        return []
    pack = json.loads(PACK_PATH.read_text(encoding="utf-8"))
    crng = random.Random(20261212)
    total_days = (last_day - first_day).days + 1
    items = []
    for i, c in enumerate(pack):
        m = c["metrics"]
        age = min(total_days - 1, int(m["days_running"] * 1.6) + 25)
        items.append(
            {
                "id": c["id"],
                "channel": "tiktok" if i % 3 == 2 else "meta",
                "start": last_day - timedelta(days=age),
                "weight": float(m["spend_30d"]) ** 0.8,
                "roas": float(m["roas"]) * 0.82 * _ROAS_SPREAD[i % len(_ROAS_SPREAD)],
                "cpm": float(m["cpm"]),
                "ctr": float(m["ctr"]) / 100.0,
            }
        )
    pools: dict[tuple[date, str], float] = {}
    for r in spend_rows:
        if r[1] in ("meta", "tiktok"):
            pools[(r[0], r[1])] = pools.get((r[0], r[1]), 0.0) + float(r[4])
    rows: list[tuple[Any, ...]] = []
    for (day, channel), pool in sorted(pools.items()):
        active = [c for c in items if c["channel"] == channel and day >= c["start"]]
        if not active:
            continue
        share = 0.84 if channel == "meta" else 0.72
        weights = [c["weight"] * crng.uniform(0.7, 1.3) for c in active]
        tot = sum(weights)
        for c, w in zip(active, weights):
            spend = round(pool * share * w / tot, 2)
            if spend < 1:
                continue
            impressions = max(50, int(spend / c["cpm"] * 1000))
            clicks = max(1, int(impressions * c["ctr"] * crng.uniform(0.85, 1.15)))
            revenue = round(spend * c["roas"] * crng.uniform(0.72, 1.28), 2)
            rows.append((day, c["id"], channel, spend, impressions, clicks, round(revenue / 118.0, 2), revenue))
    return rows



def _bulk_load(conn: Any, table: str, columns: list[str], rows: list[tuple[Any, ...]], tmpdir: Path) -> None:
    if not rows:
        return
    csv_path = tmpdir / f"{table}.csv"
    with csv_path.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.writer(fh)
        writer.writerow(columns)
        for row in rows:
            writer.writerow(
                [
                    "__NULL__"
                    if v is None
                    else (v.isoformat(sep=" ") if isinstance(v, datetime) else (v.isoformat() if isinstance(v, date) else v))
                    for v in row
                ]
            )
    col_list = ", ".join(columns)
    conn.execute(
        f"COPY {table} ({col_list}) FROM '{csv_path.as_posix()}' (FORMAT CSV, HEADER TRUE, NULL '__NULL__')"
    )


def _sha256(val: str) -> str:
    return hashlib.sha256(val.strip().lower().encode("utf-8")).hexdigest()


def seed_demo_data(
    database: Database | None = None,
    days: int = 180,
    seed: int = 42,
    end_date: date | None = None,
) -> dict[str, Any]:
    """Clear existing tables and populate deterministic DTC demo data."""
    target_db = database or default_db
    target_db.init_schema()
    rng = random.Random(seed)

    last_day = end_date or (datetime.now(timezone.utc).date() - timedelta(days=1))
    first_day = last_day - timedelta(days=days - 1)

    with target_db.connection() as conn:
        for tbl in (
            "raw_order_items",
            "raw_orders",
            "raw_ad_spend_daily",
            "raw_creative_daily",
            "pixel_events",
            "capi_outbox",
            "sku_cogs",
            "fixed_costs",
        ):
            conn.execute(f"DELETE FROM {tbl}")

        # 1. Cost settings
        conn.execute("UPDATE cost_settings SET value = 26.0 WHERE key = 'default_cogs_pct'")
        conn.execute("UPDATE cost_settings SET value = 2.9 WHERE key = 'payment_fee_pct'")
        conn.execute("UPDATE cost_settings SET value = 0.30 WHERE key = 'payment_fee_fixed'")
        conn.execute("UPDATE cost_settings SET value = 7.80 WHERE key = 'default_shipping_cost'")

        # 2. SKU COGS
        conn.executemany(
            "INSERT INTO sku_cogs (sku, product_title, unit_cogs, retail_price) VALUES (?, ?, ?, ?)",
            SKUS,
        )

        # 3. Fixed costs
        conn.executemany(
            """
            INSERT INTO fixed_costs (id, name, category, monthly_amount, start_date, end_date, active)
            VALUES (?, ?, ?, ?, ?, NULL, TRUE)
            """,
            [(fid, name, cat, amt, first_day - timedelta(days=30)) for fid, name, cat, amt in FIXED_COSTS_SEED],
        )

    # 4. Generate daily orders, line items, customer pool, pixel sessions, and ad spend
    order_rows: list[tuple[Any, ...]] = []
    item_rows: list[tuple[Any, ...]] = []
    spend_rows: list[tuple[Any, ...]] = []
    pixel_rows: list[tuple[Any, ...]] = []
    capi_rows: list[tuple[Any, ...]] = []

    # Track acquired customers so they realistically come back for repeat purchases
    # Each entry: (customer_id, email_hash, anonymous_id, first_order_date, repeat_propensity)
    customers: list[tuple[str, str, str, date, float]] = []
    # Map scheduled repeat dates -> list of customer indices
    scheduled_repeats: dict[date, list[int]] = {}

    order_seq = 10001
    customer_seq = 50001
    event_seq = 1

    # Helper to pick a realistic paid prospecting campaign
    prospecting_campaigns = [c for c in CAMPAIGNS if "Retargeting" not in c["name"] and "Brand Exact" not in c["name"]]
    prospecting_weights = [c["base_spend"] for c in prospecting_campaigns]

    closing_campaigns = [
        ("meta", "META | Retargeting — DPA & Reviews"),
        ("meta", "META | Advantage+ Shopping (ASC)"),
        ("google", "GOOGLE | Brand Exact Search"),
        ("google", "GOOGLE | PMax — Jewelry Bestsellers"),
        ("email", "Klaviyo Welcome & Abandonment Flows"),
        ("direct", "Direct / Type-in"),
        ("organic", "Organic Search"),
    ]
    closing_weights = [18, 16, 19, 11, 14, 15, 7]

    # Daily attribution tracking so platform-reported revenue correlates realistically with actual sales
    daily_campaign_actual_rev: dict[tuple[date, str], float] = {}
    daily_campaign_actual_orders: dict[tuple[date, str], int] = {}

    for day_idx in range(days):
        cur_date = first_day + timedelta(days=day_idx)
        dow = cur_date.weekday()  # 0=Mon .. 6=Sun

        # Gentle growth trend across the 180 days + weekend lift + occasional promo pulse
        growth_factor = 0.88 + 0.26 * (day_idx / max(days - 1, 1))
        dow_factor = [0.92, 0.95, 0.98, 1.02, 1.12, 1.16, 1.09][dow]
        promo_boost = 1.38 if (cur_date.day in (26, 27, 28) and cur_date.month % 2 == 1) else 1.0
        # Add realistic seasonal wave
        wave = 1.0 + 0.06 * math.sin(day_idx / 11.0)
        day_mult = growth_factor * dow_factor * promo_boost * wave

        # New customer orders today (~42-72/day)
        new_order_count = max(18, int(round(rng.gauss(46.0 * day_mult, 4.5))))
        # Scheduled returning customer orders today
        returning_cust_indices = scheduled_repeats.pop(cur_date, [])

        # Build today's order list: (is_new, existing_cust_idx | None)
        today_jobs: list[tuple[bool, int | None]] = [(True, None) for _ in range(new_order_count)]
        for c_idx in returning_cust_indices:
            today_jobs.append((False, c_idx))

        for is_new, existing_idx in today_jobs:
            order_id = f"gid://shopify/Order/{order_seq}"
            order_number = f"#AUR-{order_seq}"
            order_seq += 1

            # Random timestamp during the day (weighted toward daytime/evening)
            hour = int(rng.triangular(7, 23, 18))
            minute = rng.randint(0, 59)
            second = rng.randint(0, 59)
            created_at = datetime(cur_date.year, cur_date.month, cur_date.day, hour, minute, second)

            if is_new or existing_idx is None:
                cid = f"cust_{customer_seq}"
                email_hash = _sha256(f"customer{customer_seq}@example.com")
                anon_id = f"ftw_{customer_seq}_{rng.randint(1000, 9999)}"
                customer_seq += 1
                propensity = rng.random()
                c_idx = len(customers)
                customers.append((cid, email_hash, anon_id, cur_date, propensity))

                # Schedule realistic repeat purchases at ~22-175 days (around ~34% of customers repeat)
                if propensity < 0.36:
                    # First repeat
                    delta1 = int(rng.triangular(14, 95, 38))
                    d1 = cur_date + timedelta(days=delta1)
                    if d1 <= last_day:
                        scheduled_repeats.setdefault(d1, []).append(c_idx)
                    # Second repeat for VIPs
                    if propensity < 0.14:
                        delta2 = delta1 + int(rng.triangular(25, 85, 45))
                        d2 = cur_date + timedelta(days=delta2)
                        if d2 <= last_day:
                            scheduled_repeats.setdefault(d2, []).append(c_idx)
                        if propensity < 0.045:
                            delta3 = delta2 + int(rng.triangular(25, 65, 38))
                            d3 = cur_date + timedelta(days=delta3)
                            if d3 <= last_day:
                                scheduled_repeats.setdefault(d3, []).append(c_idx)
            else:
                cid, email_hash, anon_id, _, _ = customers[existing_idx]

            # Build 1-3 line items
            n_items = rng.choices([1, 2, 3], weights=[58, 32, 10], k=1)[0]
            chosen_skus = rng.sample(SKUS, k=n_items)
            gross_rev = 0.0
            total_discount = 0.0
            total_qty = 0
            order_sku_ids: list[str] = []

            has_promo = promo_boost > 1.0 or rng.random() < (0.28 if is_new else 0.34)
            disc_rate = rng.uniform(0.10, 0.18) if promo_boost > 1.0 else (rng.uniform(0.08, 0.15) if has_promo else 0.0)

            for item_i, (sku, title, _cogs, retail_price) in enumerate(chosen_skus):
                qty = 1 if rng.random() < 0.88 else 2
                line_gross = round(retail_price * qty, 2)
                line_disc = round(line_gross * disc_rate, 2)
                line_net = round(line_gross - line_disc, 2)
                gross_rev += line_gross
                total_discount += line_disc
                total_qty += qty
                order_sku_ids.append(sku)
                item_rows.append(
                    (
                        f"{order_id}_li_{item_i}",
                        order_id,
                        cur_date,
                        sku,
                        title,
                        "Default",
                        qty,
                        retail_price,
                        line_disc,
                        line_net,
                    )
                )

            gross_rev = round(gross_rev, 2)
            total_discount = round(total_discount, 2)
            # ~4.2% of orders have a full or partial refund
            if rng.random() < 0.042:
                refund_amt = round((gross_rev - total_discount) * rng.choice([0.5, 1.0]), 2)
            else:
                refund_amt = 0.0

            net_rev = round(gross_rev - total_discount - refund_amt, 2)
            shipping_collected = 0.0 if (gross_rev - total_discount) >= 125.0 else 8.95
            shipping_cost = round(rng.uniform(6.40, 9.60) + (total_qty - 1) * 0.75, 2)
            tax = round((gross_rev - total_discount) * 0.0725, 2)
            total_price = round((gross_rev - total_discount) + shipping_collected + tax, 2)

            # Multi-touch attribution journey generation:
            # New customers: usually discovered on Meta or TikTok or Google PMax (first touch),
            # then 55% have a 2nd or 3rd session (Brand Search, Retargeting, Email, Direct) before purchase!
            # Returning customers: mostly Email, Direct, Organic, or Retargeting.
            touches: list[tuple[datetime, str, str, str | None, str | None, str | None]] = []
            if is_new:
                first_cmp = rng.choices(prospecting_campaigns, weights=prospecting_weights, k=1)[0]
                ch1 = first_cmp["channel"]
                cmp1 = first_cmp["name"]
                n_touches = rng.choices([1, 2, 3], weights=[42, 40, 18], k=1)[0]
                if n_touches == 1:
                    t1 = created_at - timedelta(minutes=rng.randint(3, 25))
                    touches.append((t1, ch1, cmp1, "fb1" if ch1 == "meta" else None, "tt1" if ch1 == "tiktok" else None, "g1" if ch1 == "google" else None))
                else:
                    # First touch happened 1-14 days earlier (TikTok/Meta discovery!)
                    t1 = created_at - timedelta(days=rng.randint(1, 14), hours=rng.randint(1, 12))
                    touches.append((t1, ch1, cmp1, "fb1" if ch1 == "meta" else None, "tt1" if ch1 == "tiktok" else None, "g1" if ch1 == "google" else None))
                    if n_touches == 3:
                        mid_ch, mid_cmp = rng.choices(closing_campaigns, weights=closing_weights, k=1)[0]
                        t2 = created_at - timedelta(hours=rng.randint(4, 48))
                        if t2 <= t1:
                            t2 = t1 + timedelta(minutes=30)
                        touches.append((t2, mid_ch, mid_cmp, "fb2" if mid_ch == "meta" else None, None, "g2" if mid_ch == "google" else None))
                    last_ch, last_cmp = rng.choices(closing_campaigns, weights=closing_weights, k=1)[0]
                    t_last = created_at - timedelta(minutes=rng.randint(2, 22))
                    touches.append((t_last, last_ch, last_cmp, "fb3" if last_ch == "meta" else None, None, "g3" if last_ch == "google" else None))
            else:
                ret_choices = [
                    ("email", "Klaviyo Winback & VIP Drops"),
                    ("direct", "Direct / Type-in"),
                    ("google", "GOOGLE | Brand Exact Search"),
                    ("meta", "META | Retargeting — DPA & Reviews"),
                    ("organic", "Organic Search"),
                ]
                ret_ch, ret_cmp = rng.choices(ret_choices, weights=[36, 28, 16, 12, 8], k=1)[0]
                t_last = created_at - timedelta(minutes=rng.randint(2, 18))
                touches.append((t_last, ret_ch, ret_cmp, "fb_r" if ret_ch == "meta" else None, None, "g_r" if ret_ch == "google" else None))

            # Record touches into pixel_events (for all sessions; keep last 180d fast by logging 1-2 events per session)
            last_touch = touches[-1]
            order_event_id = f"evt_pur_{order_seq}"

            for t_idx, (t_time, t_ch, t_cmp, t_fb, t_tt, t_g) in enumerate(touches):
                sess_id = f"sess_{order_seq}_{t_idx}"
                is_final = t_idx == len(touches) - 1
                utm_src = {"meta": "facebook", "google": "google", "tiktok": "tiktok", "email": "klaviyo", "organic": "google", "direct": ""}.get(t_ch, "")
                utm_med = {"meta": "paid_social", "google": "cpc", "tiktok": "paid_social", "email": "email", "organic": "organic", "direct": ""}.get(t_ch, "")
                fbclid = f"IwAR{order_seq}{t_idx}" if t_fb else None
                ttclid = f"tt_{order_seq}{t_idx}" if t_tt else None
                gclid = f"CjwK{order_seq}{t_idx}" if t_g else None
                fbp = f"fb.1.{int(t_time.timestamp())}.{rng.randint(100000000, 999999999)}"
                fbc = f"fb.1.{int(t_time.timestamp())}.{fbclid}" if fbclid else None

                # Landing page view event
                pixel_rows.append(
                    (
                        f"evt_{event_seq}",
                        "page_view",
                        t_time,
                        anon_id,
                        sess_id,
                        cid if not is_new else None,
                        None,
                        f"https://aurellejewelry.example/products/{order_sku_ids[0].lower()}",
                        "https://www.instagram.com/" if t_ch == "meta" else ("https://www.google.com/" if t_ch in ("google", "organic") else ""),
                        utm_src,
                        utm_med,
                        t_cmp if t_ch != "direct" else "",
                        f"adset_{t_idx + 1}",
                        fbclid,
                        ttclid,
                        gclid,
                        fbp,
                        fbc,
                        0.0,
                        "USD",
                        json.dumps(order_sku_ids),
                        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)",
                        _sha256(f"192.0.2.{rng.randint(1, 254)}"),
                        True,
                    )
                )
                event_seq += 1

                if is_final:
                    pixel_rows.append(
                        (
                            order_event_id,
                            "purchase",
                            created_at,
                            anon_id,
                            sess_id,
                            cid,
                            order_id,
                            "https://aurellejewelry.example/checkout/thank_you",
                            "",
                            utm_src,
                            utm_med,
                            t_cmp if t_ch != "direct" else "",
                            f"adset_{t_idx + 1}",
                            fbclid,
                            ttclid,
                            gclid,
                            fbp,
                            fbc,
                            net_rev,
                            "USD",
                            json.dumps(order_sku_ids),
                            "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)",
                            _sha256(f"192.0.2.{rng.randint(1, 254)}"),
                            True,
                        )
                    )

                # Track actual attributed revenue for paid campaigns to inform platform-reported figures
                if t_ch in ("meta", "google", "tiktok"):
                    weight = 0.65 if is_final else 0.45
                    key = (cur_date, t_cmp)
                    daily_campaign_actual_rev[key] = daily_campaign_actual_rev.get(key, 0.0) + net_rev * weight
                    daily_campaign_actual_orders[key] = daily_campaign_actual_orders.get(key, 0) + (1 if is_final else 0)

            lt_time, lt_ch, lt_cmp, lt_fb, lt_tt, lt_g = last_touch
            lt_src = {"meta": "facebook", "google": "google", "tiktok": "tiktok", "email": "klaviyo", "organic": "google", "direct": ""}.get(lt_ch, "")
            lt_med = {"meta": "paid_social", "google": "cpc", "tiktok": "paid_social", "email": "email", "organic": "organic", "direct": ""}.get(lt_ch, "")
            o_fbclid = f"IwAR{order_seq}L" if lt_fb else None
            o_ttclid = f"tt_{order_seq}L" if lt_tt else None
            o_gclid = f"CjwK{order_seq}L" if lt_g else None
            o_fbp = f"fb.1.{int(lt_time.timestamp())}.{rng.randint(100000000, 999999999)}"
            o_fbc = f"fb.1.{int(lt_time.timestamp())}.{o_fbclid}" if o_fbclid else None

            order_rows.append(
                (
                    order_id,
                    order_number,
                    created_at,
                    cur_date,
                    cid,
                    email_hash,
                    is_new,
                    "USD",
                    gross_rev,
                    total_discount,
                    refund_amt,
                    shipping_collected,
                    shipping_cost,
                    tax,
                    net_rev,
                    total_price,
                    total_qty,
                    rng.choices(["shopify_payments", "shop_pay", "paypal"], weights=[64, 24, 12], k=1)[0],
                    f"/products/{order_sku_ids[0].lower()}",
                    lt_src,
                    lt_med,
                    lt_cmp if lt_ch != "direct" else "",
                    "v2_ugc",
                    o_fbclid,
                    o_ttclid,
                    o_gclid,
                    o_fbp,
                    o_fbc,
                    anon_id,
                    order_event_id,
                )
            )

            # Log recent orders (last 2 days, up to 35 events) into capi_outbox so UI shows rich realistic payloads
            if day_idx >= days - 2 and len(capi_rows) < 35:
                capi_payload = {
                    "data": [
                        {
                            "event_name": "Purchase",
                            "event_time": int(created_at.replace(tzinfo=timezone.utc).timestamp()),
                            "event_id": order_event_id,
                            "action_source": "website",
                            "event_source_url": "https://aurellejewelry.example/checkout/thank_you",
                            "user_data": {
                                "em": [email_hash],
                                "ph": [_sha256(f"+1415555{rng.randint(1000, 9999)}")],
                                "fbp": o_fbp,
                                **({"fbc": o_fbc} if o_fbc else {}),
                                "client_user_agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)",
                            },
                            "custom_data": {
                                "currency": "USD",
                                "value": net_rev,
                                "order_id": order_number,
                                "content_type": "product",
                                "content_ids": order_sku_ids,
                                "num_items": total_qty,
                            },
                        }
                    ],
                    "test_event_code": "TEST_DEMO_8102",
                }
                capi_rows.append(
                    (
                        f"capi_{order_seq}",
                        order_event_id,
                        "Purchase",
                        order_id,
                        "demo_pixel_984210394",
                        "TEST_DEMO_8102",
                        "queued_demo",
                        200,
                        json.dumps(capi_payload),
                        json.dumps({"demo": True, "events_received": 1, "dedup_event_id": order_event_id}),
                        created_at,
                    )
                )

        # 5. Generate daily campaign ad spend rows
        for cmp in CAMPAIGNS:
            # Spend scales with day_mult + slight noise
            spend_noise = rng.uniform(0.90, 1.11)
            spend = round(cmp["base_spend"] * day_mult * spend_noise * 0.72, 2)
            cpm = cmp["cpm"] * rng.uniform(0.88, 1.14)
            impressions = max(100, int(round((spend / cpm) * 1000)))
            clicks = max(5, int(round(impressions * cmp["ctr"] * rng.uniform(0.88, 1.12))))

            actual_rev = daily_campaign_actual_rev.get((cur_date, cmp["name"]), 0.0)
            actual_ord = daily_campaign_actual_orders.get((cur_date, cmp["name"]), 0)
            # Platform-reported revenue claims view-through + cross-device overlap
            platform_rev = round(max(spend * rng.uniform(1.8, 3.4), actual_rev * cmp["overreport"] * rng.uniform(0.92, 1.08)), 2)
            platform_conv = round(max(actual_ord * cmp["overreport"], platform_rev / 165.0), 1)

            spend_rows.append(
                (
                    cur_date,
                    cmp["channel"],
                    cmp["id"],
                    cmp["name"],
                    spend,
                    impressions,
                    clicks,
                    platform_conv,
                    platform_rev,
                )
            )

    creative_rows = _build_creative_rows(spend_rows, first_day, last_day)

    # Bulk insert into DuckDB via native CSV COPY (100x faster than Python executemany)
    with tempfile.TemporaryDirectory() as tmp:
        tmpdir = Path(tmp)
        with target_db.connection() as conn:
            _bulk_load(
                conn,
                "raw_creative_daily",
                ["spend_date", "creative_id", "channel", "spend", "impressions", "clicks", "purchases", "revenue"],
                creative_rows,
                tmpdir,
            )
            _bulk_load(
                conn,
                "raw_orders",
                [
                    "order_id", "order_number", "created_at", "order_date", "customer_id", "customer_email_hash",
                    "is_new_customer", "currency", "gross_revenue", "discounts", "refunds", "shipping_collected",
                    "shipping_cost", "tax", "net_revenue", "total_price", "item_count", "payment_gateway",
                    "landing_site", "utm_source", "utm_medium", "utm_campaign", "utm_content",
                    "fbclid", "ttclid", "gclid", "fbp", "fbc", "anonymous_id", "event_id",
                ],
                order_rows,
                tmpdir,
            )
            _bulk_load(
                conn,
                "raw_order_items",
                [
                    "id", "order_id", "order_date", "sku", "product_title", "variant_title",
                    "quantity", "unit_price", "line_discount", "line_revenue",
                ],
                item_rows,
                tmpdir,
            )
            _bulk_load(
                conn,
                "raw_ad_spend_daily",
                [
                    "spend_date", "channel", "campaign_id", "campaign_name",
                    "spend", "impressions", "clicks", "platform_conversions", "platform_revenue",
                ],
                spend_rows,
                tmpdir,
            )
            _bulk_load(
                conn,
                "pixel_events",
                [
                    "event_id", "event_name", "event_time", "anonymous_id", "session_id", "customer_id", "order_id",
                    "page_url", "referrer", "utm_source", "utm_medium", "utm_campaign", "utm_content",
                    "fbclid", "ttclid", "gclid", "fbp", "fbc", "revenue", "currency", "content_ids",
                    "user_agent", "ip_hash", "consent_granted",
                ],
                pixel_rows,
                tmpdir,
            )
            _bulk_load(
                conn,
                "capi_outbox",
                [
                    "id", "event_id", "event_name", "order_id", "pixel_id", "test_event_code",
                    "status", "http_status", "payload_json", "response_json", "created_at",
                ],
                capi_rows,
                tmpdir,
            )

    target_db.set_meta("data_mode", "demo")
    target_db.set_meta("brand_name", "Aurelle Jewelry (Demo)")
    target_db.set_meta("seeded_at", datetime.now(timezone.utc).isoformat())

    model_results = run_sql_models(database=target_db)

    return {
        "mode": "demo",
        "days": days,
        "date_range": [first_day.isoformat(), last_day.isoformat()],
        "orders": len(order_rows),
        "order_items": len(item_rows),
        "ad_spend_rows": len(spend_rows),
        "creative_rows": len(creative_rows),
        "pixel_events": len(pixel_rows),
        "capi_outbox": len(capi_rows),
        "models_run": len(model_results),
    }


if __name__ == "__main__":
    summary = seed_demo_data()
    print(json.dumps(summary, indent=2))
