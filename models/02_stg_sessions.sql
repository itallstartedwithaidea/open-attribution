-- 02_stg_sessions.sql
-- Collapses raw first-party pixel_events into attributed marketing sessions
-- normalized by channel (meta, google, tiktok, email, organic, referral, direct).

CREATE OR REPLACE TABLE stg_sessions AS
WITH event_classified AS (
    SELECT
        e.session_id,
        e.anonymous_id,
        e.customer_id,
        e.order_id,
        e.event_time,
        e.event_name,
        LOWER(COALESCE(e.utm_source, '')) AS utm_source,
        LOWER(COALESCE(e.utm_medium, '')) AS utm_medium,
        COALESCE(NULLIF(e.utm_campaign, ''), '(unassigned)') AS utm_campaign,
        e.fbclid,
        e.ttclid,
        e.gclid,
        e.fbp,
        e.fbc,
        CASE
            WHEN LOWER(COALESCE(e.utm_medium, '')) IN ('organic', 'seo', 'organic_social')
                 AND COALESCE(e.gclid, '') = ''
                 AND COALESCE(e.fbclid, '') = ''
                 AND COALESCE(e.ttclid, '') = '' THEN 'organic'
            WHEN LOWER(COALESCE(e.utm_source, '')) IN ('meta', 'facebook', 'fb', 'ig', 'instagram')
                 OR COALESCE(e.fbclid, '') <> ''
                 OR COALESCE(e.fbc, '') <> '' THEN 'meta'
            WHEN LOWER(COALESCE(e.utm_source, '')) IN ('google', 'gads', 'adwords', 'youtube')
                 OR COALESCE(e.gclid, '') <> '' THEN 'google'
            WHEN LOWER(COALESCE(e.utm_source, '')) IN ('tiktok', 'tt')
                 OR COALESCE(e.ttclid, '') <> '' THEN 'tiktok'
            WHEN LOWER(COALESCE(e.utm_medium, '')) IN ('email', 'sms', 'klaviyo')
                 OR LOWER(COALESCE(e.utm_source, '')) IN ('klaviyo', 'email', 'sms', 'attentive') THEN 'email'
            WHEN LOWER(COALESCE(e.referrer, '')) LIKE '%google.%'
                 OR LOWER(COALESCE(e.referrer, '')) LIKE '%bing.%' THEN 'organic'
            WHEN COALESCE(e.referrer, '') <> ''
                 AND LOWER(COALESCE(e.referrer, '')) NOT LIKE '%aurelia%' THEN 'referral'
            ELSE 'direct'
        END AS channel
    FROM pixel_events e
    WHERE COALESCE(e.consent_granted, TRUE) = TRUE
),
session_agg AS (
    SELECT
        session_id,
        ANY_VALUE(anonymous_id) AS anonymous_id,
        MAX(customer_id) AS customer_id,
        MAX(order_id) AS direct_order_id,
        MIN(event_time) AS session_start,
        MAX(event_time) AS session_end,
        COUNT(*) AS event_count,
        -- Prefer non-direct channel if any event in the session carried UTMs/click IDs
        COALESCE(
            MAX(CASE WHEN channel <> 'direct' THEN channel END),
            'direct'
        ) AS channel,
        COALESCE(
            MAX(CASE WHEN utm_campaign <> '(unassigned)' THEN utm_campaign END),
            '(unassigned)'
        ) AS campaign_name,
        MAX(NULLIF(utm_source, '')) AS utm_source,
        MAX(NULLIF(utm_medium, '')) AS utm_medium,
        MAX(NULLIF(fbclid, '')) AS fbclid,
        MAX(NULLIF(ttclid, '')) AS ttclid,
        MAX(NULLIF(gclid, '')) AS gclid
    FROM event_classified
    GROUP BY session_id
)
SELECT
    session_id,
    anonymous_id,
    customer_id,
    direct_order_id,
    session_start,
    session_end,
    CAST(session_start AS DATE) AS session_date,
    event_count,
    channel,
    CASE
        WHEN campaign_name = '(unassigned)' THEN
            CASE channel
                WHEN 'direct' THEN 'Direct / Type-in'
                WHEN 'organic' THEN 'Organic Search'
                WHEN 'email' THEN 'Email & SMS Flows'
                WHEN 'referral' THEN 'Referral & Press'
                ELSE '(unassigned)'
            END
        ELSE campaign_name
    END AS campaign_name,
    utm_source,
    utm_medium,
    fbclid,
    ttclid,
    gclid
FROM session_agg;
