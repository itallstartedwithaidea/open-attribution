-- 03_daily_pnl.sql
-- Joins daily Shopify order economics, channel ad spend, and prorated fixed costs
-- into the canonical DTC daily Profit & Loss table.

CREATE OR REPLACE TABLE daily_pnl AS
WITH date_spine AS (
    SELECT DISTINCT order_date AS dt FROM stg_orders
    UNION
    SELECT DISTINCT spend_date AS dt FROM raw_ad_spend_daily
),
daily_orders AS (
    SELECT
        order_date AS dt,
        COUNT(*) AS orders,
        SUM(CASE WHEN is_new_customer THEN 1 ELSE 0 END) AS new_orders,
        SUM(CASE WHEN NOT is_new_customer THEN 1 ELSE 0 END) AS returning_orders,
        SUM(gross_revenue) AS gross_revenue,
        SUM(discounts) AS discounts,
        SUM(refunds) AS refunds,
        SUM(net_revenue) AS net_revenue,
        SUM(CASE WHEN is_new_customer THEN net_revenue ELSE 0.0 END) AS new_revenue,
        SUM(CASE WHEN NOT is_new_customer THEN net_revenue ELSE 0.0 END) AS returning_revenue,
        SUM(cogs) AS cogs,
        SUM(shipping_cost) AS shipping_cost,
        SUM(shipping_collected) AS shipping_collected,
        SUM(payment_fees) AS payment_fees,
        SUM(item_count) AS units_sold
    FROM stg_orders
    GROUP BY order_date
),
daily_spend AS (
    SELECT
        spend_date AS dt,
        SUM(CASE WHEN channel = 'meta' THEN spend ELSE 0.0 END) AS ad_spend_meta,
        SUM(CASE WHEN channel = 'google' THEN spend ELSE 0.0 END) AS ad_spend_google,
        SUM(CASE WHEN channel = 'tiktok' THEN spend ELSE 0.0 END) AS ad_spend_tiktok,
        SUM(spend) AS total_ad_spend,
        SUM(impressions) AS total_impressions,
        SUM(clicks) AS total_clicks
    FROM raw_ad_spend_daily
    GROUP BY spend_date
),
daily_fixed AS (
    SELECT
        d.dt,
        COALESCE(SUM(fc.monthly_amount / 30.4375), 0.0) AS fixed_costs
    FROM date_spine d
    LEFT JOIN fixed_costs fc
        ON fc.active = TRUE
        AND d.dt >= fc.start_date
        AND (fc.end_date IS NULL OR d.dt <= fc.end_date)
    GROUP BY d.dt
)
SELECT
    d.dt AS date,
    COALESCE(o.orders, 0) AS orders,
    COALESCE(o.new_orders, 0) AS new_orders,
    COALESCE(o.returning_orders, 0) AS returning_orders,
    COALESCE(o.units_sold, 0) AS units_sold,
    ROUND(COALESCE(o.gross_revenue, 0.0), 2) AS gross_revenue,
    ROUND(COALESCE(o.discounts, 0.0), 2) AS discounts,
    ROUND(COALESCE(o.refunds, 0.0), 2) AS refunds,
    ROUND(COALESCE(o.net_revenue, 0.0), 2) AS net_revenue,
    ROUND(COALESCE(o.new_revenue, 0.0), 2) AS new_revenue,
    ROUND(COALESCE(o.returning_revenue, 0.0), 2) AS returning_revenue,
    ROUND(COALESCE(o.cogs, 0.0), 2) AS cogs,
    ROUND(COALESCE(o.shipping_cost, 0.0), 2) AS shipping_cost,
    ROUND(COALESCE(o.shipping_collected, 0.0), 2) AS shipping_collected,
    ROUND(COALESCE(o.payment_fees, 0.0), 2) AS payment_fees,
    ROUND(COALESCE(s.ad_spend_meta, 0.0), 2) AS ad_spend_meta,
    ROUND(COALESCE(s.ad_spend_google, 0.0), 2) AS ad_spend_google,
    ROUND(COALESCE(s.ad_spend_tiktok, 0.0), 2) AS ad_spend_tiktok,
    ROUND(COALESCE(s.total_ad_spend, 0.0), 2) AS total_ad_spend,
    ROUND(COALESCE(f.fixed_costs, 0.0), 2) AS fixed_costs,
    ROUND(
        COALESCE(o.net_revenue, 0.0)
        - COALESCE(o.cogs, 0.0)
        - COALESCE(o.shipping_cost, 0.0)
        - COALESCE(o.payment_fees, 0.0)
        - COALESCE(s.total_ad_spend, 0.0),
        2
    ) AS contribution_margin,
    ROUND(
        COALESCE(o.net_revenue, 0.0)
        - COALESCE(o.cogs, 0.0)
        - COALESCE(o.shipping_cost, 0.0)
        - COALESCE(o.payment_fees, 0.0)
        - COALESCE(s.total_ad_spend, 0.0)
        - COALESCE(f.fixed_costs, 0.0),
        2
    ) AS net_profit,
    COALESCE(s.total_impressions, 0) AS total_impressions,
    COALESCE(s.total_clicks, 0) AS total_clicks
FROM date_spine d
LEFT JOIN daily_orders o ON o.dt = d.dt
LEFT JOIN daily_spend s ON s.dt = d.dt
LEFT JOIN daily_fixed f ON f.dt = d.dt
ORDER BY d.dt;
