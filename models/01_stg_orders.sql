-- 01_stg_orders.sql
-- Enriches raw_orders with line-item COGS (SKU override or default COGS %),
-- payment processing fees, shipping cost fallback, and customer first-order metadata.

CREATE OR REPLACE TABLE stg_orders AS
WITH cfg AS (
    SELECT
        COALESCE(MAX(CASE WHEN key = 'default_cogs_pct' THEN value END), 26.0) AS default_cogs_pct,
        COALESCE(MAX(CASE WHEN key = 'payment_fee_pct' THEN value END), 2.9) AS payment_fee_pct,
        COALESCE(MAX(CASE WHEN key = 'payment_fee_fixed' THEN value END), 0.30) AS payment_fee_fixed,
        COALESCE(MAX(CASE WHEN key = 'default_shipping_cost' THEN value END), 7.50) AS default_shipping_cost
    FROM cost_settings
),
order_cogs AS (
    SELECT
        oi.order_id,
        SUM(
            oi.quantity * COALESCE(
                sc.unit_cogs,
                oi.unit_price * (cfg.default_cogs_pct / 100.0)
            )
        ) AS item_cogs,
        SUM(oi.quantity) AS total_units
    FROM raw_order_items oi
    CROSS JOIN cfg
    LEFT JOIN sku_cogs sc ON sc.sku = oi.sku
    GROUP BY oi.order_id
),
customer_first AS (
    SELECT
        customer_id,
        MIN(order_date) AS first_order_date,
        MIN(created_at) AS first_order_at
    FROM raw_orders
    GROUP BY customer_id
),
ranked_orders AS (
    SELECT
        o.*,
        cf.first_order_date,
        ROW_NUMBER() OVER (PARTITION BY o.customer_id ORDER BY o.created_at, o.order_id) AS customer_order_seq
    FROM raw_orders o
    LEFT JOIN customer_first cf ON cf.customer_id = o.customer_id
)
SELECT
    ro.order_id,
    ro.order_number,
    ro.created_at,
    ro.order_date,
    ro.customer_id,
    ro.customer_email_hash,
    ro.first_order_date,
    STRFTIME(ro.first_order_date, '%Y-%m') AS cohort_month,
    DATEDIFF('day', ro.first_order_date, ro.order_date) AS days_since_first_order,
    CASE WHEN ro.customer_order_seq = 1 THEN TRUE ELSE FALSE END AS is_new_customer,
    ro.currency,
    ro.gross_revenue,
    ro.discounts,
    ro.refunds,
    (ro.gross_revenue - ro.discounts - ro.refunds) AS net_revenue,
    ro.shipping_collected,
    CASE
        WHEN ro.shipping_cost > 0 THEN ro.shipping_cost
        ELSE cfg.default_shipping_cost
    END AS shipping_cost,
    ro.tax,
    ro.total_price,
    COALESCE(oc.total_units, ro.item_count, 1) AS item_count,
    ROUND(
        COALESCE(
            oc.item_cogs,
            GREATEST(0.0, ro.gross_revenue) * (cfg.default_cogs_pct / 100.0)
        ),
        2
    ) AS cogs,
    ROUND(
        CASE
            WHEN (ro.gross_revenue - ro.discounts) > 0 THEN
                ((ro.gross_revenue - ro.discounts + ro.shipping_collected + ro.tax) * (cfg.payment_fee_pct / 100.0))
                + cfg.payment_fee_fixed
            ELSE 0.0
        END,
        2
    ) AS payment_fees,
    ro.payment_gateway,
    ro.landing_site,
    LOWER(COALESCE(ro.utm_source, '')) AS utm_source,
    LOWER(COALESCE(ro.utm_medium, '')) AS utm_medium,
    COALESCE(NULLIF(ro.utm_campaign, ''), '(not set)') AS utm_campaign,
    ro.utm_content,
    ro.fbclid,
    ro.ttclid,
    ro.gclid,
    ro.fbp,
    ro.fbc,
    ro.anonymous_id,
    ro.event_id
FROM ranked_orders ro
CROSS JOIN cfg
LEFT JOIN order_cogs oc ON oc.order_id = ro.order_id;
