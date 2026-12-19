export interface DepotRef {
  id: number;
  code: string;
  name: string;
}

export interface Depot {
  id: number;
  code: string;
  name: string;
  address: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaginatedResponse<T> {
  count: number;
  page: number;
  page_size: number;
  results: T[];
}

export interface DepotListQuery {
  search?: string;
  page?: number;
  page_size?: number;
}

export interface CreateDepotPayload {
  code: string;
  name: string;
  address?: string | null;
}

export interface UpdateDepotPayload {
  code?: string;
  name?: string;
  address?: string | null;
}