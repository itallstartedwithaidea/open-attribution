"""Read-only Shopify Admin GraphQL orders connector (dlt-compatible).

Queries Shopify Admin GraphQL API for orders, line items, discounts, refunds,
customer order history, and attribution note attributes (_fbc, _fbp, ttclid, event_id).
Never writes to or modifies the store. Only executes when SHOPIFY_STORE_DOMAIN
and SHOPIFY_ADMIN_TOKEN are configured.
"""

from __future__ import annotations

import hashlib
from datetime import date, datetime, timedelta, timezone
from typing import Any, Iterator
from urllib.parse import parse_qs, urlparse

import dlt
import httpx

from app.config import settings

ORDERS_GRAPHQL_QUERY = """
query FetchOrders($cursor: String, $query: String!) {
  orders(first: 100, after: $cursor, query: $query, sortKey: CREATED_AT) {
    pageInfo {
      hasNextPage
      endCursor
    }
    edges {
      node {
        id
        name
        createdAt
        currencyCode
        totalPriceSet { shopMoney { amount } }
        subtotalPriceSet { shopMoney { amount } }
        totalDiscountsSet { shopMoney { amount } }
        totalRefundedSet { shopMoney { amount } }
        totalShippingPriceSet { shopMoney { amount } }
        totalTaxSet { shopMoney { amount } }
        paymentGatewayNames
        landingPageUrl
        customer {
          id
          email
          numberOfOrders
        }
        customAttributes {
          key
          value
        }
        lineItems(first: 50) {
          edges {
            node {
              id
              sku
              title
              variantTitle
              quantity
              originalUnitPriceSet { shopMoney { amount } }
              totalDiscountSet { shopMoney { amount } }
              discountedTotalSet { shopMoney { amount } }
            }
          }
        }
      }
    }
  }
}
"""


def _money(node: dict[str, Any] | None) -> float:
    try:
        return float((node or {}).get("shopMoney", {}).get("amount", 0.0))
    except (TypeError, ValueError):
        return 0.0


def _parse_landing_params(url: str | None) -> dict[str, str]:
    if not url:
        return {}
    parsed = urlparse(url)
    qs = parse_qs(parsed.query)
    return {k.lower(): v[0] for k, v in qs.items() if v}


@dlt.resource(name="shopify_orders", write_disposition="merge", primary_key="order_id")
def shopify_orders_resource(
    start_date: date | None = None,
    end_date: date | None = None,
) -> Iterator[dict[str, Any]]:
    """Yield normalized Shopify order records (with embedded line_items) via Admin GraphQL."""
    if not settings.shopify_configured:
        raise RuntimeError(
            "Shopify connector requires SHOPIFY_STORE_DOMAIN and SHOPIFY_ADMIN_TOKEN in environment."
        )

    domain = settings.shopify_store_domain.replace("https://", "").replace("http://", "").strip("/")
    endpoint = f"https://{domain}/admin/api/{settings.shopify_api_version}/graphql.json"
    headers = {
        "X-Shopify-Access-Token": settings.shopify_admin_token,
        "Content-Type": "application/json",
    }

    since = start_date or (datetime.now(timezone.utc).date() - timedelta(days=90))
    until = end_date or datetime.now(timezone.utc).date()
    query_filter = f"created_at:>={since.isoformat()} created_at:<={until.isoformat()}T23:59:59Z"

    cursor: str | None = None
    with httpx.Client(timeout=30.0) as client:
        while True:
            resp = client.post(
                endpoint,
                headers=headers,
                json={"query": ORDERS_GRAPHQL_QUERY, "variables": {"cursor": cursor, "query": query_filter}},
            )
            resp.raise_for_status()
            payload = resp.json()
            if payload.get("errors"):
                raise RuntimeError(f"Shopify GraphQL error: {payload['errors']}")

            orders_conn = payload["data"]["orders"]
            for edge in orders_conn.get("edges", []):
                node = edge["node"]
                created_dt = datetime.fromisoformat(node["createdAt"].replace("Z", "+00:00")).replace(tzinfo=None)
                customer = node.get("customer") or {}
                email = (customer.get("email") or "").strip().lower()
                email_hash = hashlib.sha256(email.encode("utf-8")).hexdigest() if email else None
                attrs = {a["key"]: a["value"] for a in (node.get("customAttributes") or []) if a.get("key")}
                params = _parse_landing_params(node.get("landingPageUrl"))

                subtotal = _money(node.get("subtotalPriceSet"))
                discounts = _money(node.get("totalDiscountsSet"))
                refunds = _money(node.get("totalRefundedSet"))
                gross_rev = round(subtotal + discounts, 2)
                net_rev = round(gross_rev - discounts - refunds, 2)
                shipping_collected = _money(node.get("totalShippingPriceSet"))
                tax = _money(node.get("totalTaxSet"))
                total_price = _money(node.get("totalPriceSet"))

                line_items = []
                total_qty = 0
                for idx, li_edge in enumerate(node.get("lineItems", {}).get("edges", [])):
                    li = li_edge["node"]
                    qty = int(li.get("quantity") or 1)
                    total_qty += qty
                    line_items.append(
                        {
                            "id": li.get("id") or f"{node['id']}_li_{idx}",
                            "order_id": node["id"],
                            "order_date": created_dt.date(),
                            "sku": li.get("sku") or f"UNMAPPED-{idx}",
                            "product_title": li.get("title") or "Untitled Product",
                            "variant_title": li.get("variantTitle") or "Default",
                            "quantity": qty,
                            "unit_price": _money(li.get("originalUnitPriceSet")),
                            "line_discount": _money(li.get("totalDiscountSet")),
                            "line_revenue": _money(li.get("discountedTotalSet")),
                        }
                    )

                yield {
                    "order_id": node["id"],
                    "order_number": node.get("name"),
                    "created_at": created_dt,
                    "order_date": created_dt.date(),
                    "customer_id": customer.get("id") or f"guest_{node['id']}",
                    "customer_email_hash": email_hash,
                    "is_new_customer": int(customer.get("numberOfOrders") or 1) <= 1,
                    "currency": node.get("currencyCode") or "USD",
                    "gross_revenue": gross_rev,
                    "discounts": discounts,
                    "refunds": refunds,
                    "shipping_collected": shipping_collected,
                    "shipping_cost": 0.0,
                    "tax": tax,
                    "net_revenue": net_rev,
                    "total_price": total_price,
                    "item_count": max(total_qty, 1),
                    "payment_gateway": (node.get("paymentGatewayNames") or ["shopify_payments"])[0],
                    "landing_site": node.get("landingPageUrl"),
                    "utm_source": params.get("utm_source") or attrs.get("utm_source", ""),
                    "utm_medium": params.get("utm_medium") or attrs.get("utm_medium", ""),
                    "utm_campaign": params.get("utm_campaign") or attrs.get("utm_campaign", ""),
                    "utm_content": params.get("utm_content") or attrs.get("utm_content", ""),
                    "fbclid": params.get("fbclid") or attrs.get("fbclid"),
                    "ttclid": params.get("ttclid") or attrs.get("ttclid"),
                    "gclid": params.get("gclid") or attrs.get("gclid"),
                    "fbp": attrs.get("_fbp") or attrs.get("fbp"),
                    "fbc": attrs.get("_fbc") or attrs.get("fbc"),
                    "anonymous_id": attrs.get("_ftw_aid") or attrs.get("anonymous_id"),
                    "event_id": attrs.get("event_id"),
                    "line_items": line_items,
                }

            page_info = orders_conn.get("pageInfo") or {}
            if not page_info.get("hasNextPage"):
                break
            cursor = page_info.get("endCursor")
