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
      }
      // Les 403 sont gérés localement par chaque composant (message contextuel
      // dans la section concernée) — pas de toast global ici.

      return throwError(() => apiError);
    }),
  );
};

