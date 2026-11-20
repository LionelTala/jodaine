import { Injectable, signal } from '@angular/core';

import { ApiError } from '../models/api-error.model';

/** Point central où aboutissent toutes les erreurs HTTP (affichage à brancher plus tard). */
@Injectable({ providedIn: 'root' })
export class ErrorService {
  private readonly lastErrorState = signal<ApiError | null>(null);

  readonly lastError = this.lastErrorState.asReadonly();

  report(error: ApiError): void {
    this.lastErrorState.set(error);
  }

  clear(): void {
    this.lastErrorState.set(null);
  }
}
