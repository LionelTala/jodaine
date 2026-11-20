import { InjectionToken } from '@angular/core';

/** URL de base de l'API REST, sans slash final (ex. https://api.exemple.com/api/v1). */
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL');
