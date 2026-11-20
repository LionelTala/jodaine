import { HttpErrorResponse } from '@angular/common/http';

export type ApiErrorKind = 'network' | 'client' | 'server' | 'unknown';

/** Erreur normalisée : c'est la seule forme d'erreur HTTP que voit le reste de l'application. */
export interface ApiError {
  status: number;
  kind: ApiErrorKind;
  message: string;
  url?: string;
}

export function toApiError(error: unknown): ApiError {
  if (!(error instanceof HttpErrorResponse)) {
    return { status: -1, kind: 'unknown', message: 'Une erreur inattendue est survenue.' };
  }

  const url = error.url ?? undefined;

  if (error.status === 0) {
    return {
      status: 0,
      kind: 'network',
      message: 'Impossible de joindre le serveur. Vérifiez votre connexion.',
      url,
    };
  }

  if (error.status >= 500) {
    return {
      status: error.status,
      kind: 'server',
      message: 'Le serveur a rencontré une erreur. Réessayez dans un instant.',
      url,
    };
  }

  return {
    status: error.status,
    kind: 'client',
    message: error.error?.detail ?? 'La requête a échoué.',
    url,
  };
}
