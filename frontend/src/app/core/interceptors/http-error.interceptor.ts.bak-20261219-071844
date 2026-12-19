import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';

import { toApiError } from '../models/api-error.model';
import { ErrorService } from '../services/error.service';
import { ToastService } from '../toast/toast';

export const httpErrorInterceptor: HttpInterceptorFn = (req, next) => {
  const errors = inject(ErrorService);
  const toast = inject(ToastService);

  return next(req).pipe(
    catchError((error: unknown) => {
      const apiError = toApiError(error);
      errors.report(apiError);

      if (apiError.kind === 'network') {
        toast.error('Impossible de joindre le serveur. Vérifiez votre connexion.');
      } else if (apiError.kind === 'server') {
        toast.error('Le serveur a rencontré une erreur. Réessayez dans un instant.');
      } else if (apiError.status === 403 && apiError.code === 'permission_denied') {
        toast.error("Vous n'avez pas les droits nécessaires pour cette action.");
      }

      return throwError(() => apiError);
    }),
  );
};
