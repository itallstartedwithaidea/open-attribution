"""Thin data-access layer wrapping DuckDB (designed for easy Postgres swap via DATABASE_URL)."""

from __future__ import annotations

import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

import duckdb

from app.config import settings

RAW_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS app_meta (
    key VARCHAR PRIMARY KEY,
    value VARCHAR
);

CREATE TABLE IF NOT EXISTS cost_settings (
    key VARCHAR PRIMARY KEY,
    value DOUBLE NOT NULL,
    description VARCHAR
);

CREATE TABLE IF NOT EXISTS sku_cogs (
    sku VARCHAR PRIMARY KEY,
    product_title VARCHAR NOT NULL,
    unit_cogs DOUBLE NOT NULL,
    retail_price DOUBLE NOT NULL DEFAULT 0.0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fixed_costs (
    id VARCHAR PRIMARY KEY,
    name VARCHAR NOT NULL,
    category VARCHAR NOT NULL,
    monthly_amount DOUBLE NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE,
    active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS raw_orders (
    order_id VARCHAR PRIMARY KEY,
    order_number VARCHAR,
    created_at TIMESTAMP NOT NULL,
    order_date DATE NOT NULL,
    customer_id VARCHAR NOT NULL,
    customer_email_hash VARCHAR,
    is_new_customer BOOLEAN NOT NULL DEFAULT TRUE,
    currency VARCHAR NOT NULL DEFAULT 'USD',
    gross_revenue DOUBLE NOT NULL DEFAULT 0.0,
    discounts DOUBLE NOT NULL DEFAULT 0.0,
    refunds DOUBLE NOT NULL DEFAULT 0.0,
    shipping_collected DOUBLE NOT NULL DEFAULT 0.0,
    shipping_cost DOUBLE NOT NULL DEFAULT 0.0,
    tax DOUBLE NOT NULL DEFAULT 0.0,
    net_revenue DOUBLE NOT NULL DEFAULT 0.0,
    total_price DOUBLE NOT NULL DEFAULT 0.0,
    item_count INTEGER NOT NULL DEFAULT 1,
    payment_gateway VARCHAR DEFAULT 'shopify_payments',
    landing_site VARCHAR,
    utm_source VARCHAR,
    utm_medium VARCHAR,
    utm_campaign VARCHAR,
    utm_content VARCHAR,
    fbclid VARCHAR,
    ttclid VARCHAR,
    gclid VARCHAR,
    fbp VARCHAR,
    fbc VARCHAR,
    anonymous_id VARCHAR,
    event_id VARCHAR
);

CREATE TABLE IF NOT EXISTS raw_order_items (
    id VARCHAR PRIMARY KEY,
    order_id VARCHAR NOT NULL,
    order_date DATE NOT NULL,
    sku VARCHAR NOT NULL,
    product_title VARCHAR,
    variant_title VARCHAR,
    quantity INTEGER NOT NULL DEFAULT 1,
    unit_price DOUBLE NOT NULL DEFAULT 0.0,
    line_discount DOUBLE NOT NULL DEFAULT 0.0,
    line_revenue DOUBLE NOT NULL DEFAULT 0.0
);

CREATE TABLE IF NOT EXISTS raw_ad_spend_daily (
    spend_date DATE NOT NULL,
    channel VARCHAR NOT NULL,
    campaign_id VARCHAR NOT NULL,
    campaign_name VARCHAR NOT NULL,
    spend DOUBLE NOT NULL DEFAULT 0.0,
    impressions BIGINT NOT NULL DEFAULT 0,
    clicks BIGINT NOT NULL DEFAULT 0,
    platform_conversions DOUBLE NOT NULL DEFAULT 0.0,
    platform_revenue DOUBLE NOT NULL DEFAULT 0.0,
    PRIMARY KEY (spend_date, channel, campaign_id)
);

CREATE TABLE IF NOT EXISTS raw_creative_daily (
    spend_date DATE NOT NULL,
    creative_id VARCHAR NOT NULL,
    channel VARCHAR NOT NULL,
    spend DOUBLE NOT NULL DEFAULT 0.0,
    impressions BIGINT NOT NULL DEFAULT 0,
    clicks BIGINT NOT NULL DEFAULT 0,
    purchases DOUBLE NOT NULL DEFAULT 0.0,
    revenue DOUBLE NOT NULL DEFAULT 0.0,
    PRIMARY KEY (spend_date, creative_id, channel)
);

CREATE TABLE IF NOT EXISTS pixel_events (
    event_id VARCHAR PRIMARY KEY,
    event_name VARCHAR NOT NULL,
    event_time TIMESTAMP NOT NULL,
    anonymous_id VARCHAR NOT NULL,
    session_id VARCHAR NOT NULL,
    customer_id VARCHAR,
    order_id VARCHAR,
    page_url VARCHAR,
    referrer VARCHAR,
    utm_source VARCHAR,
    utm_medium VARCHAR,
    utm_campaign VARCHAR,
    utm_content VARCHAR,
    fbclid VARCHAR,
    ttclid VARCHAR,
    gclid VARCHAR,
    fbp VARCHAR,
    fbc VARCHAR,
    revenue DOUBLE DEFAULT 0.0,
    currency VARCHAR DEFAULT 'USD',
    content_ids VARCHAR,
    user_agent VARCHAR,
    ip_hash VARCHAR,
    consent_granted BOOLEAN DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS capi_outbox (
    id VARCHAR PRIMARY KEY,
    event_id VARCHAR NOT NULL,
    event_name VARCHAR NOT NULL,
    order_id VARCHAR,
    pixel_id VARCHAR,
    test_event_code VARCHAR,
    status VARCHAR NOT NULL,
    http_status INTEGER,
    payload_json VARCHAR NOT NULL,
    response_json VARCHAR,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
"""


class Database:
    """Thread-safe DuckDB wrapper with simple dict-returning query helpers.

    To swap to PostgreSQL later, replace the connection factory in this class
    with psycopg/SQLAlchemy using settings.database_url while keeping the same
    query_all/query_one/execute interface and standard SQL in ./models/*.sql.
    """

    def __init__(self, db_path: Path | str | None = None) -> None:
        self._db_path = Path(db_path) if db_path is not None else settings.duckdb_path
        self._lock = threading.RLock()
        self._conn: duckdb.DuckDBPyConnection | None = None

    @property
    def db_path(self) -> Path:
        return self._db_path

    def configure_path(self, db_path: Path | str) -> None:
        with self._lock:
            self.close()
            self._db_path = Path(db_path)

    def _ensure_conn(self) -> duckdb.DuckDBPyConnection:
        if self._conn is None:
            if str(self._db_path) != ":memory:":
                self._db_path.parent.mkdir(parents=True, exist_ok=True)
            self._conn = duckdb.connect(str(self._db_path))
        return self._conn

    @contextmanager
    def connection(self) -> Iterator[duckdb.DuckDBPyConnection]:
        with self._lock:
            yield self._ensure_conn()

    def init_schema(self) -> None:
        with self.connection() as conn:
            conn.execute(RAW_SCHEMA_SQL)
            # Ensure default cost settings exist
            defaults = [
                ("default_cogs_pct", settings.default_cogs_pct, "Default COGS % of retail price when SKU cost is unset"),
                ("payment_fee_pct", settings.payment_fee_pct, "Payment gateway percentage fee (e.g., 2.9% Shopify Payments)"),
                ("payment_fee_fixed", settings.payment_fee_fixed, "Fixed per-order payment gateway fee ($)"),
                ("default_shipping_cost", settings.default_shipping_cost, "Fallback fulfillment + postage cost per order ($)"),
            ]
            for key, val, desc in defaults:
                conn.execute(
                    """
                    INSERT INTO cost_settings (key, value, description)
                    VALUES (?, ?, ?)
                    ON CONFLICT (key) DO NOTHING
                    """,
                    [key, val, desc],
                )

    def execute(self, sql: str, params: list[Any] | tuple[Any, ...] | None = None) -> None:
        with self.connection() as conn:
            if params is not None:
                conn.execute(sql, params)
            else:
                conn.execute(sql)

    def executemany(self, sql: str, rows: list[tuple[Any, ...]]) -> None:
        if not rows:
            return
        with self.connection() as conn:
            conn.executemany(sql, rows)

    def query_all(self, sql: str, params: list[Any] | tuple[Any, ...] | None = None) -> list[dict[str, Any]]:
        with self.connection() as conn:
            cursor = conn.execute(sql, params) if params is not None else conn.execute(sql)
            cols = [d[0] for d in cursor.description] if cursor.description else []
            return [dict(zip(cols, row)) for row in cursor.fetchall()]

    def query_one(self, sql: str, params: list[Any] | tuple[Any, ...] | None = None) -> dict[str, Any] | None:
        rows = self.query_all(sql, params)
        return rows[0] if rows else None

    def get_meta(self, key: str, default: str = "") -> str:
        row = self.query_one("SELECT value FROM app_meta WHERE key = ?", [key])
        return str(row["value"]) if row and row["value"] is not None else default

    def set_meta(self, key: str, value: str) -> None:
        self.execute(
            """
            INSERT INTO app_meta (key, value) VALUES (?, ?)
            ON CONFLICT (key) DO UPDATE SET value = excluded.value
            """,
            [key, value],
        )

    def close(self) -> None:
        with self._lock:
            if self._conn is not None:
                self._conn.close()
                self._conn = None


db = Database()
