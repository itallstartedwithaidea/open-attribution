-- 04_mer_ncac_daily.sql
-- Computes daily efficiency & acquisition KPIs on top of daily_pnl:
-- MER, Blended ROAS, aMER / NC-ROAS, CAC / NCPA, AOV, margins, and new/returning split.

CREATE OR REPLACE TABLE mer_ncac_daily AS
SELECT
    p.*,
    ROUND(CASE WHEN p.total_ad_spend > 0 THEN p.net_revenue / p.total_ad_spend ELSE 0.0 END, 3) AS mer,
    ROUND(CASE WHEN p.total_ad_spend > 0 THEN p.net_revenue / p.total_ad_spend ELSE 0.0 END, 3) AS blended_roas,
    ROUND(CASE WHEN p.total_ad_spend > 0 THEN p.new_revenue / p.total_ad_spend ELSE 0.0 END, 3) AS amer,
    ROUND(CASE WHEN p.total_ad_spend > 0 THEN p.new_revenue / p.total_ad_spend ELSE 0.0 END, 3) AS nc_roas,
    ROUND(CASE WHEN p.new_orders > 0 THEN p.total_ad_spend / p.new_orders ELSE 0.0 END, 2) AS cac,
    ROUND(CASE WHEN p.new_orders > 0 THEN p.total_ad_spend / p.new_orders ELSE 0.0 END, 2) AS ncpa,
    ROUND(CASE WHEN p.orders > 0 THEN p.net_revenue / p.orders ELSE 0.0 END, 2) AS aov,
    ROUND(CASE WHEN p.orders > 0 THEN (p.new_orders * 100.0) / p.orders ELSE 0.0 END, 1) AS new_order_pct,
    ROUND(CASE WHEN p.net_revenue > 0 THEN (p.new_revenue * 100.0) / p.net_revenue ELSE 0.0 END, 1) AS new_revenue_pct,
    ROUND(CASE WHEN p.net_revenue > 0 THEN (p.contribution_margin * 100.0) / p.net_revenue ELSE 0.0 END, 1) AS cm_pct,
    ROUND(CASE WHEN p.net_revenue > 0 THEN (p.net_profit * 100.0) / p.net_revenue ELSE 0.0 END, 1) AS net_margin_pct
FROM daily_pnl p
ORDER BY p.date;
