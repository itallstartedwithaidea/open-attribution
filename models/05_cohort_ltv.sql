-- 05_cohort_ltv.sql
-- Monthly first-order cohorts with 30/60/90/180-day cumulative LTV, cohort CAC,
-- LTV:CAC payback ratios, and repeat purchase rate.

CREATE OR REPLACE TABLE cohort_ltv AS
WITH max_dt AS (
    SELECT COALESCE(MAX(order_date), CURRENT_DATE) AS max_order_date FROM stg_orders
),
monthly_cac AS (
    SELECT
        STRFTIME(date, '%Y-%m') AS cohort_month,
        SUM(total_ad_spend) AS month_spend,
        SUM(new_orders) AS month_new_orders,
        CASE
            WHEN SUM(new_orders) > 0 THEN SUM(total_ad_spend) / SUM(new_orders)
            ELSE 0.0
        END AS cohort_cac
    FROM daily_pnl
    GROUP BY STRFTIME(date, '%Y-%m')
),
customer_cohort AS (
    SELECT
        cohort_month,
        customer_id,
        MIN(first_order_date) AS first_order_date,
        COUNT(*) AS total_orders,
        SUM(CASE WHEN days_since_first_order = 0 THEN net_revenue ELSE 0.0 END) AS rev_d0,
        SUM(CASE WHEN days_since_first_order <= 30 THEN net_revenue ELSE 0.0 END) AS rev_30d,
        SUM(CASE WHEN days_since_first_order <= 60 THEN net_revenue ELSE 0.0 END) AS rev_60d,
        SUM(CASE WHEN days_since_first_order <= 90 THEN net_revenue ELSE 0.0 END) AS rev_90d,
        SUM(CASE WHEN days_since_first_order <= 180 THEN net_revenue ELSE 0.0 END) AS rev_180d,
        SUM(net_revenue) AS rev_total,
        SUM(net_revenue - cogs - shipping_cost - payment_fees) AS gross_profit_total
    FROM stg_orders
    GROUP BY cohort_month, customer_id
),
cohort_agg AS (
    SELECT
        cc.cohort_month,
        MIN(cc.first_order_date) AS cohort_start_date,
        COUNT(DISTINCT cc.customer_id) AS cohort_size,
        SUM(CASE WHEN cc.total_orders > 1 THEN 1 ELSE 0 END) AS repeat_customers,
        SUM(cc.rev_d0) AS total_rev_d0,
        SUM(cc.rev_30d) AS total_rev_30d,
        SUM(cc.rev_60d) AS total_rev_60d,
        SUM(cc.rev_90d) AS total_rev_90d,
        SUM(cc.rev_180d) AS total_rev_180d,
        SUM(cc.rev_total) AS total_rev,
        SUM(cc.gross_profit_total) AS total_gross_profit
    FROM customer_cohort cc
    GROUP BY cc.cohort_month
)
SELECT
    ca.cohort_month,
    ca.cohort_size,
    DATEDIFF('day', ca.cohort_start_date, m.max_order_date) AS cohort_age_days,
    ROUND(COALESCE(mc.cohort_cac, 0.0), 2) AS cohort_cac,
    ROUND((ca.repeat_customers * 100.0) / NULLIF(ca.cohort_size, 0), 1) AS repeat_rate_pct,
    ROUND(ca.total_rev_d0 / NULLIF(ca.cohort_size, 0), 2) AS ltv_d0,
    ROUND(ca.total_rev_30d / NULLIF(ca.cohort_size, 0), 2) AS ltv_30d,
    CASE
        WHEN DATEDIFF('day', ca.cohort_start_date, m.max_order_date) >= 40
        THEN ROUND(ca.total_rev_60d / NULLIF(ca.cohort_size, 0), 2)
        ELSE NULL
    END AS ltv_60d,
    CASE
        WHEN DATEDIFF('day', ca.cohort_start_date, m.max_order_date) >= 70
        THEN ROUND(ca.total_rev_90d / NULLIF(ca.cohort_size, 0), 2)
        ELSE NULL
    END AS ltv_90d,
    CASE
        WHEN DATEDIFF('day', ca.cohort_start_date, m.max_order_date) >= 140
        THEN ROUND(ca.total_rev_180d / NULLIF(ca.cohort_size, 0), 2)
        ELSE NULL
    END AS ltv_180d,
    ROUND(ca.total_rev / NULLIF(ca.cohort_size, 0), 2) AS ltv_total,
    ROUND(ca.total_gross_profit / NULLIF(ca.cohort_size, 0), 2) AS gross_profit_ltv,
    ROUND(ca.total_rev, 2) AS cumulative_revenue,
    ROUND(
        CASE WHEN COALESCE(mc.cohort_cac, 0) > 0
             THEN (ca.total_rev_30d / NULLIF(ca.cohort_size, 0)) / mc.cohort_cac
             ELSE 0.0
        END,
        2
    ) AS ltv_cac_30d,
    ROUND(
        CASE WHEN COALESCE(mc.cohort_cac, 0) > 0
             THEN (ca.total_rev / NULLIF(ca.cohort_size, 0)) / mc.cohort_cac
             ELSE 0.0
        END,
        2
    ) AS ltv_cac_ratio
FROM cohort_agg ca
CROSS JOIN max_dt m
LEFT JOIN monthly_cac mc ON mc.cohort_month = ca.cohort_month
ORDER BY ca.cohort_month;
