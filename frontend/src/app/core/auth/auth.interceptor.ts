import { HttpEvent, HttpHandlerFn, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { Observable, catchError, switchMap, throwError } from 'rxjs';

import { API_BASE_URL } from '../config/api-base-url.token';
import { ApiError, toApiError } from '../models/api-error.model';
import { AuthService } from './auth.service';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const RETRIED_HEADER = 'X-JA-CSRF-Retried';

function isApiRequest(url: string, apiBaseUrl: string): boolean {
  const normalizedBase = apiBaseUrl.replace(/\/+$/, '');
  if (!normalizedBase) {
    return !url.startsWith('http://') && !url.startsWith('https://');
  }
  return url === normalizedBase || url.startsWith(`${normalizedBase}/`);
}

function isAuthEndpoint(url: string, suffix: string): boolean {
  return url.endsWith(`/auth/${suffix}`) || url.includes(`/auth/${suffix}?`);
}

function attachCredentialsAndCsrf(
  req: HttpRequest<unknown>,
  isApi: boolean,
  csrfToken: string | null,
): HttpRequest<unknown> {
  if (!isApi) {
    return req;
  }

  const isMutating = MUTATING_METHODS.has(req.method.toUpperCase());
  const headers =
    isMutating && csrfToken
      ? req.headers.set('X-CSRFToken', csrfToken)
      : req.headers;

  return req.clone({
    withCredentials: true,
    headers,
  });
}

export const authInterceptor: HttpInterceptorFn = (
  req: HttpRequest<unknown>,
  next: HttpHandlerFn,
): Observable<HttpEvent<unknown>> => {
  const apiBaseUrl = inject(API_BASE_URL);
  const auth = inject(AuthService);

  const isApi = isApiRequest(req.url, apiBaseUrl);
  if (!isApi) {
    return next(req);
  }

  const isMutating = MUTATING_METHODS.has(req.method.toUpperCase());
  const existingToken = auth.getCsrfToken();

  const sendWithToken = (token: string | null): Observable<HttpEvent<unknown>> => {
    const prepared = attachCredentialsAndCsrf(req, true, token);
    return next(prepared).pipe(
      catchError((rawError: unknown) => {
        const apiError: ApiError = toApiError(rawError);

        if (apiError.status === 403 && apiError.code === 'csrf_failed' && isMutating && !req.headers.has(RETRIED_HEADER)) {
          return auth.fetchCsrfToken().pipe(
            switchMap((freshToken) => {
              const retryReq = req.clone({
                withCredentials: true,
                headers: req.headers
                  .set('X-CSRFToken', freshToken)
                  .set(RETRIED_HEADER, '1'),
              });
              return next(retryReq);
            }),
            catchError((retryErr: unknown) => throwError(() => toApiError(retryErr))),
          );
        }

        if (
          apiError.status === 401 &&
          apiError.code === 'not_authenticated' &&
          !isAuthEndpoint(req.url, 'me/') &&
          !isAuthEndpoint(req.url, 'login/')
        ) {
          const currentPath =
            typeof window !== 'undefined' && window.location
              ? `${window.location.pathname}${window.location.search}`
              : undefined;
          auth.handleSessionExpired(currentPath);
        }

        return throwError(() => apiError);
      }),
    );
  };

  if (isMutating && !existingToken && !isAuthEndpoint(req.url, 'csrf/')) {
    return auth.fetchCsrfToken().pipe(
      switchMap((token) => sendWithToken(token)),
      catchError(() => sendWithToken(null)),
    );
  }

  return sendWithToken(existingToken);
};
