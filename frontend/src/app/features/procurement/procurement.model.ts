export type ForecastHorizon = 7 | 15 | 30;
export type PackagingType = 'CRATE' | 'CARTON';
export type ProcurementPriority =
  | 'rupture'
  | 'below_threshold'
  | 'near_threshold'
  | 'sufficient'
  | 'no_threshold';

export interface ProcurementBrand {
  id: number;
  name: string;
}

export interface ProcurementProduct {
  id: number;
  reference: string;
  name: string;
  brand: ProcurementBrand | null;
  packaging_type: PackagingType;
  packaging_type_label: string;
  units_per_pack: number;
}

export interface ProcurementSuggestion {
  product: ProcurementProduct;
  stock_bottles: number;
  stock_packs: number;
  threshold_packs: number | null;
  threshold_bottles: number | null;
  ratio: number | null;
  priority: ProcurementPriority;
  priority_label: string;
  daily_avg_bottles: number | null;
  forecast_demand_bottles: number | null;
  need_bottles: number | null;
  recommended_packs: number;
  history_sufficient: boolean;
  history_days_observed: number;
  catalogue_purchase_price_pack: number;
  estimated_cost: number;
}

export interface ProcurementSuggestionsResponse {
  count: number;
  page: number;
  page_size: number;
  horizon: ForecastHorizon;
  history_days: number;
  results: ProcurementSuggestion[];
}

export interface ProcurementSuggestionsQuery {
  horizon?: ForecastHorizon;
  search?: string;
  packaging_type?: PackagingType | '';
  priority?: ProcurementPriority | '';
  page?: number;
  page_size?: number;
}

export interface ProcurementOrderLinePayload {
  product: number;
  quantity_packs: number;
}

export interface ProcurementOrderPdfPayload {
  depot_id?: number;
  lines: ProcurementOrderLinePayload[];
}

