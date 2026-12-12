-- 06_attribution_touches.sql
-- Stitches first-party pixel sessions to Shopify orders within a 30-day lookback
-- window (with order UTM/click-ID fallback) and computes credit weights for:
--   1. last_click
--   2. first_click
--   3. linear
--   4. last_non_direct

CREATE OR REPLACE TABLE attribution_touches AS
WITH stitched_by_order AS (
    SELECT
        o.order_id,
        o.order_date,
        o.created_at AS order_at,
        o.net_revenue,
        o.is_new_customer,
        s.session_id,
        s.session_start AS touch_time,
        s.channel,
        s.campaign_name
    FROM stg_orders o
    INNER JOIN stg_sessions s ON s.direct_order_id = o.order_id
),
stitched_by_anon AS (
    SELECT
        o.order_id,
        o.order_date,
        o.created_at AS order_at,
        o.net_revenue,
        o.is_new_customer,
        s.session_id,
        s.session_start AS touch_time,
        s.channel,
        s.campaign_name
    FROM stg_orders o
    INNER JOIN stg_sessions s ON s.anonymous_id = o.anonymous_id
    WHERE o.anonymous_id IS NOT NULL
      AND s.session_start <= o.created_at
      AND s.session_start >= o.created_at - INTERVAL 30 DAY
),
stitched_sessions AS (
    SELECT * FROM stitched_by_order
    UNION
    SELECT * FROM stitched_by_anon
),
orders_with_sessions AS (
    SELECT DISTINCT order_id FROM stitched_sessions
),
fallback_touches AS (
    SELECT
        o.order_id,
        o.order_date,
        o.created_at AS order_at,
        o.net_revenue,
        o.is_new_customer,
        'fallback_' || o.order_id AS session_id,
        o.created_at AS touch_time,
        CASE
            WHEN o.utm_medium IN ('organic', 'seo', 'organic_social')
                 AND COALESCE(o.gclid, '') = ''
                 AND COALESCE(o.fbclid, '') = ''
                 AND COALESCE(o.ttclid, '') = '' THEN 'organic'
            WHEN o.utm_source IN ('meta', 'facebook', 'fb', 'ig', 'instagram')
                 OR COALESCE(o.fbclid, '') <> '' OR COALESCE(o.fbc, '') <> '' THEN 'meta'
            WHEN o.utm_source IN ('google', 'gads', 'adwords', 'youtube')
                 OR COALESCE(o.gclid, '') <> '' THEN 'google'
            WHEN o.utm_source IN ('tiktok', 'tt')
                 OR COALESCE(o.ttclid, '') <> '' THEN 'tiktok'
            WHEN o.utm_medium IN ('email', 'sms', 'klaviyo')
                 OR o.utm_source IN ('klaviyo', 'email', 'sms') THEN 'email'
            ELSE 'direct'
        END AS channel,
        CASE
            WHEN o.utm_campaign <> '(not set)' THEN o.utm_campaign
            ELSE 'Direct / Unassigned'
        END AS campaign_name
    FROM stg_orders o
    LEFT JOIN orders_with_sessions ows ON ows.order_id = o.order_id
    WHERE ows.order_id IS NULL
),
all_touches AS (
    SELECT * FROM stitched_sessions
    UNION ALL
    SELECT * FROM fallback_touches
),
numbered AS (
    SELECT
        t.*,
        ROW_NUMBER() OVER (PARTITION BY t.order_id ORDER BY t.touch_time ASC, t.session_id ASC) AS rn_first,
        ROW_NUMBER() OVER (PARTITION BY t.order_id ORDER BY t.touch_time DESC, t.session_id DESC) AS rn_last,
        COUNT(*) OVER (PARTITION BY t.order_id) AS touch_count,
        CASE
            WHEN t.channel <> 'direct'
            THEN ROW_NUMBER() OVER (
                PARTITION BY t.order_id, CASE WHEN t.channel <> 'direct' THEN 1 ELSE 0 END
                ORDER BY t.touch_time DESC, t.session_id DESC
            )
            ELSE NULL
        END AS rn_last_non_direct,
        MAX(CASE WHEN t.channel <> 'direct' THEN 1 ELSE 0 END) OVER (PARTITION BY t.order_id) AS has_non_direct
    FROM all_touches t
)
SELECT
    order_id,
    order_date,
    net_revenue,
    is_new_customer,
    session_id,
    touch_time,
    channel,
    campaign_name,
    touch_count,
    CASE WHEN rn_last = 1 THEN 1.0 ELSE 0.0 END AS w_last_click,
    CASE WHEN rn_first = 1 THEN 1.0 ELSE 0.0 END AS w_first_click,
    1.0 / CAST(touch_count AS DOUBLE) AS w_linear,
    CASE
        WHEN has_non_direct = 1 AND rn_last_non_direct = 1 THEN 1.0
        WHEN has_non_direct = 0 AND rn_last = 1 THEN 1.0
        ELSE 0.0
    END AS w_last_non_direct
FROM numbered;
