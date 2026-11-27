import { HttpErrorResponse } from '@angular/common/http';

export type ApiErrorKind = 'network' | 'client' | 'server' | 'unknown';

export type ApiFieldErrors = Record<string, string[]>;

/** Erreur normalisée : c'est la seule forme d'erreur HTTP que voit le reste de l'application. */
export interface ApiError {
  status: number;
  kind: ApiErrorKind;
  code?: string;
  message: string;
  errors?: ApiFieldErrors;
  retryAfter?: number;
  url?: string;
}

function parseFieldErrors(raw: unknown): ApiFieldErrors | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }

  const result: ApiFieldErrors = {};
  for (const [field, messages] of Object.entries(raw as Record<string, unknown>)) {
    if (Array.isArray(messages)) {
      const clean = messages.filter((m): m is string => typeof m === 'string');
      if (clean.length > 0) {
        result[field] = clean;
      }
    } else if (typeof messages === 'string') {
      result[field] = [messages];
    }
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

export function toApiError(error: unknown): ApiError {
  if (error && typeof error === 'object' && 'kind' in error && 'status' in error && 'message' in error) {
    return error as ApiError;
  }

  if (!(error instanceof HttpErrorResponse)) {
    return { status: -1, kind: 'unknown', message: 'Une erreur inattendue est survenue.' };
  }

  const url = error.url ?? undefined;
  const payload = error.error && typeof error.error === 'object' ? (error.error as Record<string, unknown>) : null;
  const code = payload && typeof payload['code'] === 'string' ? payload['code'] : undefined;
  const errors = payload ? parseFieldErrors(payload['errors']) : undefined;
  const retryAfter =
    payload && typeof payload['retry_after'] === 'number' && Number.isFinite(payload['retry_after'])
      ? payload['retry_after']
      : undefined;

  if (error.status === 0) {
    return {
      status: 0,
      kind: 'network',
      code,
      message: 'Impossible de joindre le serveur. Vérifiez votre connexion.',
      errors,
      retryAfter,
      url,
    };
  }

  if (error.status >= 500) {
    return {
      status: error.status,
      kind: 'server',
      code: code ?? 'server_error',
      message:
        payload && typeof payload['detail'] === 'string' && payload['detail'].trim().length > 0
          ? payload['detail']
          : 'Le serveur a rencontré une erreur. Réessayez dans un instant.',
      errors,
      retryAfter,
      url,
    };
  }

  const detail =
    payload && typeof payload['detail'] === 'string' && payload['detail'].trim().length > 0
      ? payload['detail']
      : 'La requête a échoué.';

  return {
    status: error.status,
    kind: 'client',
    code,
    message: detail,
    errors,
    retryAfter,
    url,
  };
}
