export type CustomerPeriodPreset =
  | 'ALL'
  | 'TODAY'
  | 'YESTERDAY'
  | 'THIS_WEEK'
  | 'THIS_MONTH'
  | 'LAST_MONTH'
  | 'THIS_YEAR'
  | 'CUSTOM';

export type CustomerProductFormat = 'PACK' | 'HALF' | 'UNIT';

export type CustomerOrderOrdering =
  | '-created_at'
  | 'created_at'
  | '-total_paid'
  | 'total_paid'
  | '-reference'
  | 'reference';

export interface CustomerStatisticsSummary {
  total_orders: number;
  total_amount_fcfa: string;
  average_order_amount_fcfa: string;
  total_discount_fcfa: string;
  last_order_at: string | null;
  distinct_products_count: number;
}

export interface CustomerTopProduct {
  product_id: number;
  product_reference: string;
  product_name: string;
  brand_name: string;
  format: CustomerProductFormat;
  format_label: string;
  units_per_pack_snapshot: number;
  quantity: number;
  amount_fcfa: string;
  order_count: number;
}

export interface CustomerStatisticsResponse {
  summary: CustomerStatisticsSummary;
  top_products: CustomerTopProduct[];
}

export interface CustomerStatisticsQuery {
  date_from?: string;
  date_to?: string;
}

export interface CustomerOrderHistoryItem {
  id: number;
  reference: string;
  created_at: string;
  status: string;
  payment_status: string;
  lines_count: number;
  total_paid: string;
  total_discount: string;
  detail_url: string;
}

export interface CustomerOrdersResponse {
  count: number;
  page: number;
  page_size: number;
  results: CustomerOrderHistoryItem[];
}

export interface CustomerOrdersQuery {
  date_from?: string;
  date_to?: string;
  page?: number;
  page_size?: number;
  ordering?: CustomerOrderOrdering;
}
