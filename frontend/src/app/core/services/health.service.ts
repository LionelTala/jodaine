import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from './api.service';

export interface HealthResponse {
  status: 'ok' | 'degraded';
  api_version: string;
  database: 'ok' | 'unavailable';
}

/** Vérifie que l'API répond et que la base de données est joignable. */
@Injectable({ providedIn: 'root' })
export class HealthService {
  private readonly api = inject(ApiService);

  check(): Observable<HealthResponse> {
    return this.api.get<HealthResponse>('health/');
  }
}
