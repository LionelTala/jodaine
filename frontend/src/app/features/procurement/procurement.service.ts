import { HttpClient, HttpParams, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { API_BASE_URL } from '../../core/config/api-base-url.token';
import {
  ForecastHorizon,
  PackagingType,
  ProcurementPriority,
  ProcurementSuggestionsResponse,
} from './procurement.model';

export interface ProcurementSuggestionsParams {
  horizon?: ForecastHorizon;
  search?: string;
  packaging_type?: PackagingType | '';
  priority?: ProcurementPriority | '';
  page?: number;
  page_size?: number;
}

export interface OrderPdfLinePayload {
  product: number;
  quantity_packs: number;
}

export interface GenerateOrderPdfPayload {
  depot_id?: number;
  lines: OrderPdfLinePayload[];
}

@Injectable({
  providedIn: 'root',
})
export class ProcurementService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  getSuggestions(
    filters: ProcurementSuggestionsParams = {},
  ): Observable<ProcurementSuggestionsResponse> {
    let params = new HttpParams()
      .set('horizon', String(filters.horizon ?? 30))
      .set('page', String(filters.page ?? 1))
      .set('page_size', String(filters.page_size ?? 20));

    const trimmedSearch = filters.search?.trim();
    if (trimmedSearch) {
      params = params.set('search', trimmedSearch);
    }

    if (filters.packaging_type) {
      params = params.set('packaging_type', filters.packaging_type);
    }

    if (filters.priority) {
      params = params.set('priority', filters.priority);
    }

    const url = this.buildEndpointUrl('procurement/suggestions/');
    return this.http.get<ProcurementSuggestionsResponse>(url, {
      params,
      withCredentials: true,
    });
  }

  downloadOrderPdf(payload: GenerateOrderPdfPayload): Observable<HttpResponse<Blob>> {
    const url = this.buildEndpointUrl('procurement/order/pdf/');
    return this.http.post(url, payload, {
      withCredentials: true,
      observe: 'response',
      responseType: 'blob',
    });
  }

  private buildEndpointUrl(path: string): string {
    const cleanBase = this.baseUrl.replace(/\/+$/, '');
    const cleanPath = path.replace(/^\/+/, '');
    return `${cleanBase}/${cleanPath}`;
  }
}

