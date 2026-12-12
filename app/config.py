"""Configuration and environment management for Open Triple Whale."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from dotenv import dotenv_values

BASE_DIR = Path(__file__).resolve().parent.parent
ENV_FILE = BASE_DIR / ".env"
DATA_DIR = BASE_DIR / "data"
MODELS_DIR = BASE_DIR / "models"
WEB_DIST_DIR = BASE_DIR / "web" / "dist"

# All configurable integration keys (documented in .env.example)
CONFIGURABLE_KEYS: list[str] = [
    "SHOPIFY_STORE_DOMAIN",
    "SHOPIFY_ADMIN_TOKEN",
    "SHOPIFY_API_VERSION",
    "SHOPIFY_WEBHOOK_SECRET",
    "META_ACCESS_TOKEN",
    "META_AD_ACCOUNT_ID",
    "META_API_VERSION",
    "META_PIXEL_ID",
    "META_CAPI_TOKEN",
    "META_CAPI_TEST_EVENT_CODE",
    "GOOGLE_ADS_DEVELOPER_TOKEN",
    "GOOGLE_ADS_CLIENT_ID",
    "GOOGLE_ADS_CLIENT_SECRET",
    "GOOGLE_ADS_REFRESH_TOKEN",
    "GOOGLE_ADS_CUSTOMER_ID",
    "GOOGLE_ADS_LOGIN_CUSTOMER_ID",
    "TIKTOK_ACCESS_TOKEN",
    "TIKTOK_ADVERTISER_ID",
    "JITSU_INGEST_URL",
    "JITSU_WRITE_KEY",
]

SECRET_KEYS: set[str] = {
    "SHOPIFY_ADMIN_TOKEN",
    "SHOPIFY_WEBHOOK_SECRET",
    "META_ACCESS_TOKEN",
    "META_CAPI_TOKEN",
    "GOOGLE_ADS_DEVELOPER_TOKEN",
    "GOOGLE_ADS_CLIENT_SECRET",
    "GOOGLE_ADS_REFRESH_TOKEN",
    "TIKTOK_ACCESS_TOKEN",
    "JITSU_WRITE_KEY",
}


class Settings:
    """Runtime settings loaded from environment variables and local .env file."""

    def __init__(self) -> None:
        self.reload()

    def reload(self) -> None:
        file_vals: dict[str, str | None] = {}
        if ENV_FILE.exists():
            file_vals = dotenv_values(ENV_FILE)

        def get(key: str, default: str = "") -> str:
            # Environment variables take precedence over .env unless updated via UI
            env_val = os.environ.get(key)
            if env_val is not None and env_val != "":
                return env_val
            f_val = file_vals.get(key)
            if f_val is not None and f_val != "":
                return f_val
            return default

        self.port = int(get("PORT", "8102"))
        self.app_env = get("APP_ENV", "development")
        self.duckdb_path = Path(get("DUCKDB_PATH", str(DATA_DIR / "app.duckdb")))
        if not self.duckdb_path.is_absolute():
            self.duckdb_path = (BASE_DIR / self.duckdb_path).resolve()
        self.database_url = get("DATABASE_URL", "")

        self.default_cogs_pct = float(get("DEFAULT_COGS_PCT", "26.0"))
        self.payment_fee_pct = float(get("PAYMENT_FEE_PCT", "2.9"))
        self.payment_fee_fixed = float(get("PAYMENT_FEE_FIXED", "0.30"))
        self.default_shipping_cost = float(get("DEFAULT_SHIPPING_COST", "7.50"))

        self.shopify_store_domain = get("SHOPIFY_STORE_DOMAIN")
        self.shopify_admin_token = get("SHOPIFY_ADMIN_TOKEN")
        self.shopify_api_version = get("SHOPIFY_API_VERSION", "2025-01")
        self.shopify_webhook_secret = get("SHOPIFY_WEBHOOK_SECRET")

        self.meta_access_token = get("META_ACCESS_TOKEN")
        self.meta_ad_account_id = get("META_AD_ACCOUNT_ID")
        self.meta_api_version = get("META_API_VERSION", "v21.0")

        self.meta_pixel_id = get("META_PIXEL_ID")
        self.meta_capi_token = get("META_CAPI_TOKEN")
        self.meta_capi_test_event_code = get("META_CAPI_TEST_EVENT_CODE")

        self.google_ads_developer_token = get("GOOGLE_ADS_DEVELOPER_TOKEN")
        self.google_ads_client_id = get("GOOGLE_ADS_CLIENT_ID")
        self.google_ads_client_secret = get("GOOGLE_ADS_CLIENT_SECRET")
        self.google_ads_refresh_token = get("GOOGLE_ADS_REFRESH_TOKEN")
        self.google_ads_customer_id = get("GOOGLE_ADS_CUSTOMER_ID")
        self.google_ads_login_customer_id = get("GOOGLE_ADS_LOGIN_CUSTOMER_ID")

        self.tiktok_access_token = get("TIKTOK_ACCESS_TOKEN")
        self.tiktok_advertiser_id = get("TIKTOK_ADVERTISER_ID")

        self.jitsu_ingest_url = get("JITSU_INGEST_URL")
        self.jitsu_write_key = get("JITSU_WRITE_KEY")

    def get_raw(self, key: str) -> str:
        return str(getattr(self, key.lower(), "") or "")

    @property
    def shopify_configured(self) -> bool:
        return bool(self.shopify_store_domain and self.shopify_admin_token)

    @property
    def meta_ads_configured(self) -> bool:
        return bool(self.meta_access_token and self.meta_ad_account_id)

    @property
    def meta_capi_configured(self) -> bool:
        return bool(self.meta_pixel_id and self.meta_capi_token)

    @property
    def google_ads_configured(self) -> bool:
        return bool(
            self.google_ads_developer_token
            and self.google_ads_client_id
            and self.google_ads_client_secret
            and self.google_ads_refresh_token
            and self.google_ads_customer_id
        )

    @property
    def tiktok_ads_configured(self) -> bool:
        return bool(self.tiktok_access_token and self.tiktok_advertiser_id)

    @property
    def jitsu_configured(self) -> bool:
        return bool(self.jitsu_ingest_url)

    @property
    def any_live_configured(self) -> bool:
        return (
            self.shopify_configured
            or self.meta_ads_configured
            or self.google_ads_configured
            or self.tiktok_ads_configured
        )

    def mask_value(self, key: str, value: str) -> str:
        if not value:
            return ""
        if key not in SECRET_KEYS:
            return value
        if len(value) <= 6:
            return "••••••"
        return f"{value[:3]}••••••{value[-4:]}"

    def integration_status(self) -> list[dict[str, Any]]:
        """Return structured integration cards with masked keys and setup docs."""
        return [
            {
                "id": "shopify",
                "name": "Shopify Admin (Read-Only)",
                "description": "Ingests orders, line items, discounts, refunds, customer history, and note attributes via Admin GraphQL API.",
                "configured": self.shopify_configured,
                "fields": [
                    {
                        "key": "SHOPIFY_STORE_DOMAIN",
                        "label": "Store Domain",
                        "placeholder": "your-brand.myshopify.com",
                        "is_secret": False,
                        "value": self.mask_value("SHOPIFY_STORE_DOMAIN", self.shopify_store_domain),
                        "has_value": bool(self.shopify_store_domain),
                    },
                    {
                        "key": "SHOPIFY_ADMIN_TOKEN",
                        "label": "Admin API Access Token",
                        "placeholder": "shpat_...",
                        "is_secret": True,
                        "value": self.mask_value("SHOPIFY_ADMIN_TOKEN", self.shopify_admin_token),
                        "has_value": bool(self.shopify_admin_token),
                    },
                    {
                        "key": "SHOPIFY_WEBHOOK_SECRET",
                        "label": "Webhook Signing Secret (HMAC)",
                        "placeholder": "whsec_...",
                        "is_secret": True,
                        "value": self.mask_value("SHOPIFY_WEBHOOK_SECRET", self.shopify_webhook_secret),
                        "has_value": bool(self.shopify_webhook_secret),
                    },
                ],
                "setup_steps": [
                    "In Shopify Admin go to Settings → Apps and sales channels → Develop apps → Create an app.",
                    "Configure Admin API scopes: read_orders, read_customers, read_products (read-only; never writes to store).",
                    "Install the app and copy the Admin API access token (shpat_...).",
                    "Under Settings → Notifications → Webhooks, add an Order creation / Order payment webhook pointing to /api/webhooks/shopify/orders-create and copy the signing secret.",
                ],
            },
            {
                "id": "meta_ads",
                "name": "Meta Marketing API (Ad Spend)",
                "description": "Pulls daily campaign-level spend, impressions, clicks, and platform-reported conversions & revenue.",
                "configured": self.meta_ads_configured,
                "fields": [
                    {
                        "key": "META_AD_ACCOUNT_ID",
                        "label": "Ad Account ID",
                        "placeholder": "act_1234567890",
                        "is_secret": False,
                        "value": self.mask_value("META_AD_ACCOUNT_ID", self.meta_ad_account_id),
                        "has_value": bool(self.meta_ad_account_id),
                    },
                    {
                        "key": "META_ACCESS_TOKEN",
                        "label": "System User Access Token",
                        "placeholder": "EAAB...",
                        "is_secret": True,
                        "value": self.mask_value("META_ACCESS_TOKEN", self.meta_access_token),
                        "has_value": bool(self.meta_access_token),
                    },
                ],
                "setup_steps": [
                    "Open Meta Business Settings → Users → System Users and create a System User.",
                    "Assign the Ad Account asset with View Performance permission.",
                    "Generate a long-lived token with the ads_read scope.",
                    "Copy your numeric Ad Account ID (with or without act_ prefix).",
                ],
            },
            {
                "id": "meta_capi",
                "name": "Meta Conversions API (Server-Side CAPI)",
                "description": "Forwards deduplicated Purchase & Checkout events with SHA-256 hashed PII and fbp/fbc directly to graph.facebook.com.",
                "configured": self.meta_capi_configured,
                "fields": [
                    {
                        "key": "META_PIXEL_ID",
                        "label": "Meta Pixel / Dataset ID",
                        "placeholder": "123456789012345",
                        "is_secret": False,
                        "value": self.mask_value("META_PIXEL_ID", self.meta_pixel_id),
                        "has_value": bool(self.meta_pixel_id),
                    },
                    {
                        "key": "META_CAPI_TOKEN",
                        "label": "Conversions API Access Token",
                        "placeholder": "EAAG...",
                        "is_secret": True,
                        "value": self.mask_value("META_CAPI_TOKEN", self.meta_capi_token),
                        "has_value": bool(self.meta_capi_token),
                    },
                    {
                        "key": "META_CAPI_TEST_EVENT_CODE",
                        "label": "Test Event Code (Optional)",
                        "placeholder": "TEST12345",
                        "is_secret": False,
                        "value": self.mask_value("META_CAPI_TEST_EVENT_CODE", self.meta_capi_test_event_code),
                        "has_value": bool(self.meta_capi_test_event_code),
                    },
                ],
                "setup_steps": [
                    "Open Meta Events Manager → Data Sources → select your Pixel / Dataset.",
                    "Go to Settings → Conversions API → Generate access token.",
                    "Optionally copy the Test Event Code from the Test Events tab to verify payloads without polluting live data.",
                ],
            },
            {
                "id": "google_ads",
                "name": "Google Ads API",
                "description": "Pulls daily campaign spend, clicks, impressions, and Google-reported conversion value via GAQL.",
                "configured": self.google_ads_configured,
                "fields": [
                    {
                        "key": "GOOGLE_ADS_CUSTOMER_ID",
                        "label": "Customer ID (10 digits)",
                        "placeholder": "123-456-7890",
                        "is_secret": False,
                        "value": self.mask_value("GOOGLE_ADS_CUSTOMER_ID", self.google_ads_customer_id),
                        "has_value": bool(self.google_ads_customer_id),
                    },
                    {
                        "key": "GOOGLE_ADS_DEVELOPER_TOKEN",
                        "label": "Developer Token",
                        "placeholder": "dev_token...",
                        "is_secret": True,
                        "value": self.mask_value("GOOGLE_ADS_DEVELOPER_TOKEN", self.google_ads_developer_token),
                        "has_value": bool(self.google_ads_developer_token),
                    },
                    {
                        "key": "GOOGLE_ADS_CLIENT_ID",
                        "label": "OAuth2 Client ID",
                        "placeholder": "xxxx.apps.googleusercontent.com",
                        "is_secret": False,
                        "value": self.mask_value("GOOGLE_ADS_CLIENT_ID", self.google_ads_client_id),
                        "has_value": bool(self.google_ads_client_id),
                    },
                    {
                        "key": "GOOGLE_ADS_CLIENT_SECRET",
                        "label": "OAuth2 Client Secret",
                        "placeholder": "GOCSPX-...",
                        "is_secret": True,
                        "value": self.mask_value("GOOGLE_ADS_CLIENT_SECRET", self.google_ads_client_secret),
                        "has_value": bool(self.google_ads_client_secret),
                    },
                    {
                        "key": "GOOGLE_ADS_REFRESH_TOKEN",
                        "label": "OAuth2 Refresh Token",
                        "placeholder": "1//0g...",
                        "is_secret": True,
                        "value": self.mask_value("GOOGLE_ADS_REFRESH_TOKEN", self.google_ads_refresh_token),
                        "has_value": bool(self.google_ads_refresh_token),
                    },
                ],
                "setup_steps": [
                    "Apply for a Developer Token in Google Ads Manager Account → Tools → API Center.",
                    "Create an OAuth2 Desktop/Web client in Google Cloud Console with the Google Ads API enabled.",
                    "Generate a refresh token for the https://www.googleapis.com/auth/adwords scope.",
                ],
            },
            {
                "id": "tiktok_ads",
                "name": "TikTok Marketing API",
                "description": "Pulls daily campaign spend, impressions, clicks, and TikTok-reported complete payment conversions.",
                "configured": self.tiktok_ads_configured,
                "fields": [
                    {
                        "key": "TIKTOK_ADVERTISER_ID",
                        "label": "Advertiser ID",
                        "placeholder": "7123456789012345678",
                        "is_secret": False,
                        "value": self.mask_value("TIKTOK_ADVERTISER_ID", self.tiktok_advertiser_id),
                        "has_value": bool(self.tiktok_advertiser_id),
                    },
                    {
                        "key": "TIKTOK_ACCESS_TOKEN",
                        "label": "Access Token",
                        "placeholder": "tt_token...",
                        "is_secret": True,
                        "value": self.mask_value("TIKTOK_ACCESS_TOKEN", self.tiktok_access_token),
                        "has_value": bool(self.tiktok_access_token),
                    },
                ],
                "setup_steps": [
                    "Create an app in TikTok for Business Developers with Reporting read access.",
                    "Authorize your Ad Account via OAuth to obtain a long-lived Access Token.",
                    "Copy the numeric Advertiser ID from TikTok Ads Manager URL.",
                ],
            },
            {
                "id": "jitsu",
                "name": "Jitsu Event Collector (Optional)",
                "description": "Optional external Jitsu instance. When blank, the built-in FastAPI collector at /api/collect stores events directly in DuckDB.",
                "configured": self.jitsu_configured,
                "fields": [
                    {
                        "key": "JITSU_INGEST_URL",
                        "label": "Jitsu Ingest URL",
                        "placeholder": "https://ingest.yourdomain.com/api/s/s2s/track",
                        "is_secret": False,
                        "value": self.mask_value("JITSU_INGEST_URL", self.jitsu_ingest_url),
                        "has_value": bool(self.jitsu_ingest_url),
                    },
                    {
                        "key": "JITSU_WRITE_KEY",
                        "label": "Jitsu Write Key",
                        "placeholder": "key:secret",
                        "is_secret": True,
                        "value": self.mask_value("JITSU_WRITE_KEY", self.jitsu_write_key),
                        "has_value": bool(self.jitsu_write_key),
                    },
                ],
                "setup_steps": [
                    "Deploy self-hosted jitsucom/jitsu (MIT) if you want multi-destination event routing.",
                    "Create an HTTP Stream source and paste the ingest URL and write key here.",
                    "Otherwise leave blank — built-in /pixel.js and /api/collect work out of the box.",
                ],
            },
        ]

    def save_env_updates(self, updates: dict[str, str]) -> list[str]:
        """Persist updated keys to the local .env file and update runtime env."""
        existing: dict[str, str] = {}
        if ENV_FILE.exists():
            raw = dotenv_values(ENV_FILE)
            for k, v in raw.items():
                if v is not None:
                    existing[k] = v

        saved_keys: list[str] = []
        for key, value in updates.items():
            if key not in CONFIGURABLE_KEYS:
                continue
            # Ignore masked placeholder values sent back untouched from UI
            if "••••••" in value:
                continue
            cleaned = value.strip()
            existing[key] = cleaned
            if cleaned:
                os.environ[key] = cleaned
            else:
                os.environ.pop(key, None)
            saved_keys.append(key)

        lines = [
            "# Local configuration for Open Triple Whale (auto-managed by Settings UI)",
        ]
        for k, v in sorted(existing.items()):
            safe_v = v.replace("\n", "").replace("\r", "")
            if " " in safe_v or "#" in safe_v:
                lines.append(f'{k}="{safe_v}"')
            else:
                lines.append(f"{k}={safe_v}")

        ENV_FILE.write_text("\n".join(lines) + "\n", encoding="utf-8")
        self.reload()
        return saved_keys


settings = Settings()
