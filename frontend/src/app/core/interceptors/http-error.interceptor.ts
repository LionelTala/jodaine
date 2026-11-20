import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';

import { toApiError } from '../models/api-error.model';
import { ErrorService } from '../services/error.service';

export const httpErrorInterceptor: HttpInterceptorFn = (req, next) => {
  const errors = inject(ErrorService);

  return next(req).pipe(
    catchError((error: unknown) => {
      const apiError = toApiError(error);
      errors.report(apiError);
      return throwError(() => apiError);
    }),
  );
};
