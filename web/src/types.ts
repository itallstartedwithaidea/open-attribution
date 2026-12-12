export type AppMode = "demo" | "live";

export type AttributionModel = "last_click" | "first_click" | "linear" | "last_non_direct";
export type AttributionLevel = "channel" | "campaign";
export type PnlGranularity = "day" | "week" | "month";

export interface HealthResponse {
  status: string;
  mode: AppMode;
  brand_name: string;
  database: string;
  counts: {
    orders: number;
    ad_spend_rows: number;
    pixel_events: number;
    capi_outbox: number;
  };
  date_bounds: {
    min_date: string | null;
    max_date: string | null;
  };
  last_model_run: string;
  last_sync_at: string;
}

export interface KpiMetrics {
  orders: number;
  new_orders: number;
  returning_orders: number;
  units_sold: number;
  gross_revenue: number;
  discounts: number;
  refunds: number;
  net_revenue: number;
  new_revenue: number;
  returning_revenue: number;
  cogs: number;
  shipping_cost: number;
  payment_fees: number;
  ad_spend_meta: number;
  ad_spend_google: number;
  ad_spend_tiktok: number;
  total_ad_spend: number;
  fixed_costs: number;
  contribution_margin: number;
  net_profit: number;
  mer: number;
  blended_roas: number;
  amer: number;
  nc_roas: number;
  cac: number;
  ncpa: number;
  aov: number;
  cm_pct: number;
  net_margin_pct: number;
  new_revenue_pct: number;
  returning_revenue_pct: number;
  new_order_pct: number;
}

export interface DailyTrendPoint {
  date: string;
  net_revenue: number;
  new_revenue: number;
  returning_revenue: number;
  total_ad_spend: number;
  ad_spend_meta: number;
  ad_spend_google: number;
  ad_spend_tiktok: number;
  contribution_margin: number;
  net_profit: number;
  mer: number;
  amer: number;
  cac: number;
  aov: number;
  orders: number;
}

export interface AttributionRow {
  channel: string;
  name: string;
  spend: number;
  impressions: number;
  clicks: number;
  attributed_orders: number;
  attributed_revenue: number;
  attributed_new_orders: number;
  attributed_new_revenue: number;
  attributed_roas: number | null;
  attributed_nc_roas: number | null;
  attributed_cpa: number | null;
  attributed_ncpa: number | null;
  platform_conversions: number;
  platform_revenue: number;
  platform_roas: number | null;
  platform_variance_pct: number | null;
}

export interface SummaryResponse {
  mode: AppMode;
  date_range: { start_date: string; end_date: string; days: number };
  available_bounds: { min_date: string | null; max_date: string | null };
  kpis: KpiMetrics;
  previous_kpis: KpiMetrics;
  deltas: Record<string, number | null>;
  daily_trend: DailyTrendPoint[];
  channels: AttributionRow[];
}

export interface PnlRow {
  period: string;
  orders: number;
  new_orders: number;
  returning_orders: number;
  gross_revenue: number;
  discounts: number;
  refunds: number;
  net_revenue: number;
  new_revenue: number;
  returning_revenue: number;
  cogs: number;
  shipping_cost: number;
  payment_fees: number;
  ad_spend_meta: number;
  ad_spend_google: number;
  ad_spend_tiktok: number;
  total_ad_spend: number;
  fixed_costs: number;
  contribution_margin: number;
  net_profit: number;
  cm_pct: number;
  net_margin_pct: number;
  mer: number;
  blended_roas: number;
  amer: number;
  cac: number;
  aov: number;
}

export interface PnlResponse {
  mode: AppMode;
  date_range: { start_date: string; end_date: string };
  granularity: PnlGranularity;
  totals: KpiMetrics;
  rows: PnlRow[];
}

export interface AttributionResponse {
  mode: AppMode;
  date_range: { start_date: string; end_date: string };
  model: AttributionModel;
  level: AttributionLevel;
  totals: {
    spend: number;
    attributed_revenue: number;
    attributed_orders: number;
    platform_revenue: number;
    platform_conversions: number;
    blended_attributed_roas: number;
    blended_platform_roas: number;
  };
  rows: AttributionRow[];
  model_comparison: Record<
    AttributionModel,
    Array<{
      channel: string;
      attributed_revenue: number;
      attributed_roas: number | null;
      platform_roas: number | null;
    }>
  >;
}

export interface CohortRow {
  cohort_month: string;
  cohort_size: number;
  cohort_age_days: number;
  cohort_cac: number;
  repeat_rate_pct: number;
  ltv_d0: number;
  ltv_30d: number;
  ltv_60d: number | null;
  ltv_90d: number | null;
  ltv_180d: number | null;
  ltv_total: number;
  gross_profit_ltv: number;
  cumulative_revenue: number;
  ltv_cac_30d: number;
  ltv_cac_ratio: number;
}

export interface CohortsResponse {
  mode: AppMode;
  summary: {
    total_acquired_customers: number;
    weighted_cac: number;
    weighted_ltv_30d: number;
    weighted_ltv_90d: number | null;
    weighted_ltv_180d: number | null;
    weighted_ltv_total: number;
    ltv_cac_ratio: number;
  };
  rows: CohortRow[];
}

export interface SkuCogsRow {
  sku: string;
  product_title: string;
  unit_cogs: number;
  retail_price: number;
  gross_margin_pct: number;
  units_sold: number;
  total_revenue: number;
}

export interface FixedCostRow {
  id: string;
  name: string;
  category: string;
  monthly_amount: number;
  start_date: string;
  end_date: string | null;
  active: boolean;
}

export interface CogsResponse {
  mode: AppMode;
  skus: SkuCogsRow[];
  fixed_costs: FixedCostRow[];
  cost_settings: {
    default_cogs_pct: number;
    payment_fee_pct: number;
    payment_fee_fixed: number;
    default_shipping_cost: number;
  };
  cost_settings_meta: Array<{ key: string; value: number; description: string }>;
}

export interface CapiOutboxRow {
  id: string;
  event_id: string;
  event_name: string;
  order_id: string | null;
  pixel_id: string;
  test_event_code: string | null;
  status: string;
  http_status: number | null;
  value: number | null;
  currency: string;
  has_email_hash: boolean;
  has_fbp: boolean;
  has_fbc: boolean;
  payload: Record<string, unknown>;
  response: Record<string, unknown>;
  created_at: string;
}

export interface CapiOutboxResponse {
  mode: AppMode;
  capi_live_configured: boolean;
  pixel_id: string;
  test_event_code: string;
  status_counts: Record<string, number>;
  pixel_event_counts: Record<string, number>;
  rows: CapiOutboxRow[];
  snippets: {
    pixel_tag: string;
    shopify_customer_events: string;
    shopify_cart_attributes: string;
    webhook_url: string;
  };
}

export interface IntegrationField {
  key: string;
  label: string;
  placeholder: string;
  is_secret: boolean;
  value: string;
  has_value: boolean;
}

export interface IntegrationCard {
  id: string;
  name: string;
  description: string;
  configured: boolean;
  fields: IntegrationField[];
  setup_steps: string[];
}

export interface SettingsResponse {
  mode: AppMode;
  any_live_configured: boolean;
  database_path: string;
  database_url_configured: boolean;
  port: number;
  integrations: IntegrationCard[];
}
