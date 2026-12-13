"""Pytest suite covering API endpoints, SQL models, metric formulas, CSV exports, CAPI & webhooks."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
from pathlib import Path

import pytest
from dlt.extract.exceptions import ResourceExtractionError
from fastapi.testclient import TestClient

from app.capi import build_capi_payload, hash_email, hash_phone, verify_shopify_hmac
from app.config import settings
from app.connectors.google_ads_spend import google_ads_spend_resource
from app.connectors.meta_spend import meta_spend_resource
from app.connectors.shopify_orders import shopify_orders_resource
from app.connectors.tiktok_spend import tiktok_spend_resource
from app.db import db
from app.main import app
from app.seed import seed_demo_data
from app.sql_runner import run_sql_models


@pytest.fixture(scope="module")
def client(tmp_path_factory: pytest.TempPathFactory):
    """Run all API & SQL tests against an isolated temporary DuckDB database seeded with demo data."""
    tmp_dir: Path = tmp_path_factory.mktemp("ftw_test_db")
    test_db_path = tmp_dir / "test_app.duckdb"
    orig_path = db.db_path
    db.configure_path(test_db_path)
    seed_demo_data(database=db, days=180, seed=42)

    with TestClient(app) as tc:
        yield tc

    db.configure_path(orig_path)


# ---------------------------------------------------------------------------
# 1. Health & Core Seeded Endpoints
# ---------------------------------------------------------------------------


def test_health_endpoint(client: TestClient) -> None:
    resp = client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["mode"] == "demo"
    assert body["counts"]["orders"] > 1000
    assert body["counts"]["pixel_events"] > 1000
    assert body["counts"]["capi_outbox"] > 0
    assert body["date_bounds"]["min_date"] is not None
    assert body["date_bounds"]["max_date"] is not None


def test_summary_and_metric_identities(client: TestClient) -> None:
    resp = client.get("/api/summary")
    assert resp.status_code == 200
    body = resp.json()
    k = body["kpis"]

    assert k["orders"] > 0
    assert k["net_revenue"] > 0
    assert k["total_ad_spend"] > 0
    assert len(body["daily_trend"]) == body["date_range"]["days"]

    # Verify exact P&L identities
    assert pytest.approx(k["gross_revenue"] - k["discounts"] - k["refunds"], abs=0.05) == k["net_revenue"]
    expected_cm = (
        k["net_revenue"] - k["cogs"] - k["shipping_cost"] - k["payment_fees"] - k["total_ad_spend"]
    )
    assert pytest.approx(expected_cm, abs=0.10) == k["contribution_margin"]
    assert pytest.approx(k["contribution_margin"] - k["fixed_costs"], abs=0.10) == k["net_profit"]

    # Verify efficiency ratios
    assert pytest.approx(k["net_revenue"] / k["total_ad_spend"], abs=0.02) == k["mer"]
    assert pytest.approx(k["mer"], abs=0.001) == k["blended_roas"]
    assert pytest.approx(k["new_revenue"] / k["total_ad_spend"], abs=0.02) == k["amer"]
    assert pytest.approx(k["amer"], abs=0.001) == k["nc_roas"]
    assert pytest.approx(k["total_ad_spend"] / k["new_orders"], abs=0.05) == k["cac"]
    assert pytest.approx(k["net_revenue"] / k["orders"], abs=0.05) == k["aov"]


def test_pnl_granularities_and_export(client: TestClient) -> None:
    for gran in ("day", "week", "month"):
        resp = client.get(f"/api/pnl?granularity={gran}")
        assert resp.status_code == 200
        body = resp.json()
        assert body["granularity"] == gran
        assert len(body["rows"]) >= 1
        row_sum = sum(r["net_revenue"] for r in body["rows"])
        assert pytest.approx(row_sum, abs=0.5) == body["totals"]["net_revenue"]

    exp = client.get("/api/pnl/export?granularity=day")
    assert exp.status_code == 200
    assert "text/csv" in exp.headers["content-type"]
    lines = exp.text.strip().splitlines()
    assert len(lines) > 5
    assert "net_revenue" in lines[0]
    assert "net_profit" in lines[0]


# ---------------------------------------------------------------------------
# 2. Attribution Models & SQL Stitching
# ---------------------------------------------------------------------------


def test_attribution_models_and_revenue_conservation(client: TestClient) -> None:
    summary = client.get("/api/summary").json()
    expected_net_rev = summary["kpis"]["net_revenue"]

    by_model: dict[str, dict[str, float]] = {}
    for model in ("last_click", "first_click", "linear", "last_non_direct"):
        resp = client.get(f"/api/attribution?model={model}&level=channel")
        assert resp.status_code == 200
        data = resp.json()
        assert data["model"] == model
        total_attr = sum(r["attributed_revenue"] for r in data["rows"])
        assert pytest.approx(total_attr, abs=5.0) == expected_net_rev
        by_model[model] = {r["channel"]: r["attributed_revenue"] for r in data["rows"]}

    # First-click should credit top-of-funnel TikTok significantly more than last-click
    assert by_model["first_click"]["tiktok"] > by_model["last_click"]["tiktok"]
    # Last non-direct should reduce Direct credit vs Last Click
    assert by_model["last_non_direct"]["direct"] < by_model["last_click"]["direct"]

    # Campaign level check + CSV export
    camp = client.get("/api/attribution?model=linear&level=campaign")
    assert camp.status_code == 200
    assert len(camp.json()["rows"]) >= 8

    exp = client.get("/api/attribution/export?model=last_click&level=channel")
    assert exp.status_code == 200
    assert "attributed_roas" in exp.text.splitlines()[0]


# ---------------------------------------------------------------------------
# 3. Cohort LTV SQL Model & Export
# ---------------------------------------------------------------------------


def test_cohorts_ltv_progression_and_export(client: TestClient) -> None:
    resp = client.get("/api/cohorts")
    assert resp.status_code == 200
    body = resp.json()
    rows = body["rows"]
    assert len(rows) >= 5

    # Oldest cohort should have full 30/60/90/180d monotonic LTV progression
    oldest = rows[0]
    assert oldest["cohort_size"] > 100
    assert oldest["cohort_cac"] > 0
    assert oldest["ltv_d0"] <= oldest["ltv_30d"] <= oldest["ltv_60d"] <= oldest["ltv_90d"] <= oldest["ltv_180d"]
    assert pytest.approx(oldest["ltv_total"] / oldest["cohort_cac"], abs=0.05) == oldest["ltv_cac_ratio"]

    exp = client.get("/api/cohorts/export")
    assert exp.status_code == 200
    assert "ltv_180d" in exp.text.splitlines()[0]


# ---------------------------------------------------------------------------
# 4. COGS & Fixed Costs Mutation Triggers SQL Recomputation
# ---------------------------------------------------------------------------


def test_cogs_and_fixed_costs_recompute_pnl(client: TestClient) -> None:
    before = client.get("/api/summary").json()["kpis"]
    cogs_before = client.get("/api/cogs").json()
    first_sku = cogs_before["skus"][0]

    # Increase unit COGS on top-selling SKU by $10 -> total COGS must increase and net_profit decrease
    upd = client.put(
        f"/api/cogs/skus/{first_sku['sku']}",
        json={"unit_cogs": first_sku["unit_cogs"] + 10.0},
    )
    assert upd.status_code == 200
    after_sku = client.get("/api/summary").json()["kpis"]
    assert after_sku["cogs"] > before["cogs"]
    assert after_sku["net_profit"] < before["net_profit"]

    # Add a fixed cost and delete it cleanly
    fc = client.post(
        "/api/cogs/fixed-costs",
        json={"name": "Test Agency Retainer", "category": "Operating", "monthly_amount": 10000.0},
    )
    assert fc.status_code == 200
    fc_id = fc.json()["id"]
    after_fc = client.get("/api/summary").json()["kpis"]
    assert after_fc["fixed_costs"] > after_sku["fixed_costs"]

    del_resp = client.delete(f"/api/cogs/fixed-costs/{fc_id}")
    assert del_resp.status_code == 200

    # Restore SKU unit COGS
    client.put(f"/api/cogs/skus/{first_sku['sku']}", json={"unit_cogs": first_sku["unit_cogs"]})

    # Export check
    exp = client.get("/api/cogs/export")
    assert exp.status_code == 200
    assert "unit_cogs" in exp.text.splitlines()[0]


# ---------------------------------------------------------------------------
# 5. First-Party Pixel, Meta CAPI Outbox & Shopify HMAC Webhook
# ---------------------------------------------------------------------------


def test_pixel_js_and_collect_endpoint(client: TestClient) -> None:
    js = client.get("/pixel.js")
    assert js.status_code == 200
    assert "javascript" in js.headers["content-type"]
    assert "/api/collect" in js.text

    ev = client.post(
        "/api/collect",
        json={
            "event_name": "purchase",
            "event_id": "evt_pytest_001",
            "anonymous_id": "ftw_pytest_anon",
            "session_id": "sess_pytest_001",
            "order_id": "gid://shopify/Order/999001",
            "utm_source": "facebook",
            "utm_medium": "paid_social",
            "utm_campaign": "META | Prospecting — Broad UGC",
            "fbclid": "IwAR_pytest_click",
            "fbp": "fb.1.1700000000.123456789",
            "fbc": "fb.1.1700000000.IwAR_pytest_click",
            "revenue": 245.0,
            "currency": "USD",
            "content_ids": ["AUR-NECK-01"],
            "email": "Buyer@Example.com",
            "phone": "+1 (415) 555-0144",
            "test_event_code": "TEST_PYTEST",
        },
    )
    assert ev.status_code == 200
    body = ev.json()
    assert body["event_id"] == "evt_pytest_001"
    assert body["capi"]["status"] == "queued_demo"

    outbox = client.get("/api/capi/outbox").json()
    matched = [r for r in outbox["rows"] if r["event_id"] == "evt_pytest_001"]
    assert len(matched) == 1
    ev_data = matched[0]["payload"]["data"][0]
    assert ev_data["user_data"]["em"] == [hash_email("buyer@example.com")]
    assert ev_data["user_data"]["ph"] == [hash_phone("14155550144")]
    assert ev_data["user_data"]["fbp"] == "fb.1.1700000000.123456789"
    assert matched[0]["payload"]["test_event_code"] == "TEST_PYTEST"

    exp = client.get("/api/capi/export")
    assert exp.status_code == 200
    assert "event_id" in exp.text.splitlines()[0]


def test_capi_payload_builder_and_hmac() -> None:
    payload = build_capi_payload(
        event_name="Purchase",
        event_id="dedup_123",
        email="  Alice@Brand.COM ",
        phone="+1-555-867-5309",
        fbp="fb.1.1.1",
        fbc="fb.1.1.click",
        value=149.99,
        order_id="#1001",
        content_ids=["SKU-1"],
        test_event_code="TEST99",
    )
    assert payload["test_event_code"] == "TEST99"
    ev = payload["data"][0]
    assert ev["event_id"] == "dedup_123"
    assert ev["user_data"]["em"][0] == hashlib.sha256(b"alice@brand.com").hexdigest()
    assert ev["user_data"]["ph"][0] == hashlib.sha256(b"15558675309").hexdigest()

    body = b'{"id": 123, "total_price": "99.00"}'
    secret = "test_wh_secret"
    sig = base64.b64encode(hmac.new(secret.encode(), body, hashlib.sha256).digest()).decode()
    assert verify_shopify_hmac(body, sig, secret) is True
    assert verify_shopify_hmac(body, "invalid_sig", secret) is False


def test_shopify_webhook_hmac_verification(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    secret = "whsec_pytest_secret_99"
    monkeypatch.setattr(settings, "shopify_webhook_secret", secret)

    order_payload = {
        "id": 888001,
        "name": "#AUR-888001",
        "created_at": "2026-12-11T15:30:00Z",
        "email": "webhook.buyer@example.com",
        "phone": "+14155559999",
        "subtotal_price": "168.00",
        "total_discounts": "10.00",
        "total_price": "180.00",
        "total_tax": "12.00",
        "currency": "USD",
        "customer": {"id": 777001, "orders_count": 1},
        "note_attributes": [
            {"name": "_fbp", "value": "fb.1.1700000.5555"},
            {"name": "_fbc", "value": "fb.1.1700000.IwAR_wh"},
            {"name": "event_id", "value": "evt_wh_888001"},
        ],
        "line_items": [{"id": 1, "sku": "AUR-NECK-01", "title": "Chain", "quantity": 1, "price": "168.00"}],
    }
    raw_bytes = json.dumps(order_payload).encode("utf-8")

    # 1. Bad HMAC must return 401
    bad_resp = client.post(
        "/api/webhooks/shopify/orders-create",
        content=raw_bytes,
        headers={"X-Shopify-Hmac-Sha256": "wrong_hmac", "Content-Type": "application/json"},
    )
    assert bad_resp.status_code == 401

    # 2. Valid HMAC succeeds and dispatches CAPI Purchase with matching dedup event_id
    valid_sig = base64.b64encode(hmac.new(secret.encode(), raw_bytes, hashlib.sha256).digest()).decode()
    ok_resp = client.post(
        "/api/webhooks/shopify/orders-create",
        content=raw_bytes,
        headers={"X-Shopify-Hmac-Sha256": valid_sig, "Content-Type": "application/json"},
    )
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert body["order_number"] == "#AUR-888001"
    assert body["capi_event_id"] == "evt_wh_888001"
    assert body["capi_status"] == "queued_demo"


# ---------------------------------------------------------------------------
# 6. Settings, SQL Runner & Live Connector Safety Guards
# ---------------------------------------------------------------------------


def test_settings_masking_and_connector_guards(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "shopify_admin_token", "shpat_super_secret_token_123456")
    resp = client.get("/api/settings")
    assert resp.status_code == 200
    body = resp.json()
    shopify = next(i for i in body["integrations"] if i["id"] == "shopify")
    token_field = next(f for f in shopify["fields"] if f["key"] == "SHOPIFY_ADMIN_TOKEN")
    assert "••••••" in token_field["value"]
    assert "super_secret" not in token_field["value"]

    # Connectors refuse to execute when keys are unset
    monkeypatch.setattr(settings, "shopify_store_domain", "")
    monkeypatch.setattr(settings, "shopify_admin_token", "")
    monkeypatch.setattr(settings, "meta_access_token", "")
    monkeypatch.setattr(settings, "google_ads_developer_token", "")
    monkeypatch.setattr(settings, "tiktok_access_token", "")

    with pytest.raises((RuntimeError, ResourceExtractionError)):
        list(shopify_orders_resource())
    with pytest.raises((RuntimeError, ResourceExtractionError)):
        list(meta_spend_resource())
    with pytest.raises((RuntimeError, ResourceExtractionError)):
        list(google_ads_spend_resource())
    with pytest.raises((RuntimeError, ResourceExtractionError)):
        list(tiktok_spend_resource())


def test_sql_models_runner_executes_all_models() -> None:
    results = run_sql_models(database=db)
    assert len(results) == 8
    assert all(r["status"] == "ok" for r in results)


# ---------------------------------------------------------------------------
# 7. Regression Tests for QA-Discovered Bugs & Adversarial Input Validation
# ---------------------------------------------------------------------------


def test_sku_create_delete_and_bulk_csv_validation(client: TestClient) -> None:
    # Creating a SKU must succeed (regression: DuckDB 2.0 CURRENT_TIMESTAMP in ON CONFLICT)
    created = client.post(
        "/api/cogs/skus",
        json={"sku": "QA-NEW-01", "product_title": "QA Gold Pendant", "unit_cogs": 18.5, "retail_price": 85.0},
    )
    assert created.status_code == 200
    assert created.json()["sku"] == "QA-NEW-01"

    # Upserting existing SKU must also succeed
    updated = client.post(
        "/api/cogs/skus",
        json={"sku": "QA-NEW-01", "product_title": "QA Gold Pendant v2", "unit_cogs": 19.0, "retail_price": 90.0},
    )
    assert updated.status_code == 200

    # Deleting existing SKU succeeds; deleting missing SKU returns 404
    deleted = client.delete("/api/cogs/skus/QA-NEW-01")
    assert deleted.status_code == 200
    missing_del = client.delete("/api/cogs/skus/QA-NEW-01")
    assert missing_del.status_code == 404

    # Whitespace-only SKU or negative values must return 422
    assert client.post(
        "/api/cogs/skus",
        json={"sku": "   ", "product_title": "Bad", "unit_cogs": 10.0, "retail_price": 20.0},
    ).status_code == 422
    assert client.post(
        "/api/cogs/skus",
        json={"sku": "QA-NEG", "product_title": "Neg", "unit_cogs": -1.0, "retail_price": 20.0},
    ).status_code == 422

    # Bulk CSV upload with UTF-8 BOM must import cleanly (regression: DuckDB 2.0 + BOM)
    bom_csv = "\ufeffsku,product_title,unit_cogs,retail_price\nQA-BOM-01,BOM Product,11.25,49.0\n".encode("utf-8")
    ok_csv = client.post("/api/cogs/skus/bulk-csv", files={"file": ("bom.csv", bom_csv, "text/csv")})
    assert ok_csv.status_code == 200
    assert ok_csv.json()["imported"] == 1
    client.delete("/api/cogs/skus/QA-BOM-01")

    # Malformed / empty / negative CSV must return 400 (never 500)
    bad_num_csv = b"sku,product_title,unit_cogs,retail_price\nQA-BAD,Bad,not_a_num,50.0\n"
    assert client.post("/api/cogs/skus/bulk-csv", files={"file": ("bad.csv", bad_num_csv, "text/csv")}).status_code == 400
    neg_csv = b"sku,product_title,unit_cogs,retail_price\nQA-NEG,Neg,-5.0,50.0\n"
    assert client.post("/api/cogs/skus/bulk-csv", files={"file": ("neg.csv", neg_csv, "text/csv")}).status_code == 400
    assert client.post("/api/cogs/skus/bulk-csv", files={"file": ("empty.csv", b"", "text/csv")}).status_code == 400


def test_fixed_cost_and_input_validation_guards(client: TestClient) -> None:
    # Whitespace name rejected with 422
    assert client.post(
        "/api/cogs/fixed-costs",
        json={"name": "   ", "category": "Operating", "monthly_amount": 500},
    ).status_code == 422
    # Deleting non-existent fixed cost returns 404
    assert client.delete("/api/cogs/fixed-costs/fc_does_not_exist").status_code == 404

    # Inverted date ranges return 400 across date-filtered routes
    assert client.get("/api/summary?start_date=2026-12-10&end_date=2026-12-01").status_code == 400
    assert client.get("/api/pnl?start_date=2026-12-10&end_date=2026-12-01").status_code == 400
    assert client.get("/api/attribution?start_date=2026-12-10&end_date=2026-12-01").status_code == 400
    assert client.post("/api/sync?start_date=2026-12-10&end_date=2026-12-01").status_code == 400

    # Empty CSV export still includes proper column headers (not "no_data")
    empty_exp = client.get("/api/pnl/export?start_date=2030-01-01&end_date=2030-01-10")
    assert empty_exp.status_code == 200
    first_line = empty_exp.text.strip().splitlines()[0]
    assert "period" in first_line and "net_revenue" in first_line and "no_data" not in first_line

    # Pixel collect & CAPI test-event reject invalid inputs with 422
    assert client.post("/api/collect", json={"event_name": "   "}).status_code == 422
    assert client.post("/api/collect", json={"event_name": "purchase", "revenue": -10}).status_code == 422
    assert client.post("/api/capi/test-event", json={"event_name": "Purchase", "value": -5}).status_code == 422


def test_shopify_webhook_malformed_payloads_return_400(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "shopify_webhook_secret", "")

    # JSON array instead of object must return 400 (never 500)
    r_arr = client.post(
        "/api/webhooks/shopify/orders-create",
        content=b"[1, 2, 3]",
        headers={"Content-Type": "application/json"},
    )
    assert r_arr.status_code == 400

    # Bad numeric field must return 400 (never 500)
    r_num = client.post(
        "/api/webhooks/shopify/orders-create",
        json={"id": 999123, "subtotal_price": "not-a-number"},
    )
    assert r_num.status_code == 400


def test_organic_channel_not_misclassified_as_google_paid(client: TestClient) -> None:
    resp = client.get("/api/attribution?model=last_click&level=channel")
    assert resp.status_code == 200
    channels = {r["channel"]: r["attributed_revenue"] for r in resp.json()["rows"]}
    assert "organic" in channels
    assert channels["organic"] > 0



def test_creative_profit_breakdown(client: TestClient) -> None:
    health = client.get("/api/health").json()
    end = health["date_bounds"]["max_date"]
    resp = client.get("/api/creatives", params={"start_date": end, "end_date": end})
    assert resp.status_code == 200
    one_day = resp.json()
    resp = client.get("/api/creatives")
    assert resp.status_code == 200
    body = resp.json()
    assert body["totals"]["creatives"] >= 10
    assert body["totals"]["spend"] > one_day["totals"]["spend"] > 0
    assert len(body["daily"]) >= 25
    first = body["items"][0]
    assert first["thumbnail"].startswith("/creatives/cr-")
    assert first["profit"] >= body["items"][-1]["profit"]
    assert {i["verdict"] for i in body["items"]} <= {"scale", "hold", "cut"}
    # Creative spend must reconcile below total channel spend (Meta + TikTok only)
    assert body["totals"]["spend"] <= client.get("/api/summary").json()["kpis"]["total_ad_spend"]
