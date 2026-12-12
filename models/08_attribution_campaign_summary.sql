-- 08_attribution_campaign_summary.sql
-- Daily campaign-level attributed orders & revenue across all 4 attribution models,
-- joinable with raw_ad_spend_daily by (date, channel, campaign_name).

CREATE OR REPLACE TABLE attribution_campaign_daily AS
WITH unpivoted AS (
    SELECT
        order_date AS date,
        channel,
        campaign_name,
        'last_click' AS model,
        SUM(w_last_click) AS attributed_orders,
        SUM(net_revenue * w_last_click) AS attributed_revenue,
        SUM(CASE WHEN is_new_customer THEN w_last_click ELSE 0.0 END) AS attributed_new_orders,
        SUM(CASE WHEN is_new_customer THEN net_revenue * w_last_click ELSE 0.0 END) AS attributed_new_revenue
    FROM attribution_touches
    WHERE w_last_click > 0
    GROUP BY order_date, channel, campaign_name

    UNION ALL

    SELECT
        order_date AS date,
        channel,
        campaign_name,
        'first_click' AS model,
        SUM(w_first_click) AS attributed_orders,
        SUM(net_revenue * w_first_click) AS attributed_revenue,
        SUM(CASE WHEN is_new_customer THEN w_first_click ELSE 0.0 END) AS attributed_new_orders,
        SUM(CASE WHEN is_new_customer THEN net_revenue * w_first_click ELSE 0.0 END) AS attributed_new_revenue
    FROM attribution_touches
    WHERE w_first_click > 0
    GROUP BY order_date, channel, campaign_name

    UNION ALL

    SELECT
        order_date AS date,
        channel,
        campaign_name,
        'linear' AS model,
        SUM(w_linear) AS attributed_orders,
        SUM(net_revenue * w_linear) AS attributed_revenue,
        SUM(CASE WHEN is_new_customer THEN w_linear ELSE 0.0 END) AS attributed_new_orders,
        SUM(CASE WHEN is_new_customer THEN net_revenue * w_linear ELSE 0.0 END) AS attributed_new_revenue
    FROM attribution_touches
    WHERE w_linear > 0
    GROUP BY order_date, channel, campaign_name

    UNION ALL

    SELECT
        order_date AS date,
        channel,
        campaign_name,
        'last_non_direct' AS model,
        SUM(w_last_non_direct) AS attributed_orders,
        SUM(net_revenue * w_last_non_direct) AS attributed_revenue,
        SUM(CASE WHEN is_new_customer THEN w_last_non_direct ELSE 0.0 END) AS attributed_new_orders,
        SUM(CASE WHEN is_new_customer THEN net_revenue * w_last_non_direct ELSE 0.0 END) AS attributed_new_revenue
    FROM attribution_touches
    WHERE w_last_non_direct > 0
    GROUP BY order_date, channel, campaign_name
)
SELECT
    date,
    channel,
    campaign_name,
    model,
    ROUND(attributed_orders, 2) AS attributed_orders,
    ROUND(attributed_revenue, 2) AS attributed_revenue,
    ROUND(attributed_new_orders, 2) AS attributed_new_orders,
    ROUND(attributed_new_revenue, 2) AS attributed_new_revenue
FROM unpivoted;
