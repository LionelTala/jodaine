import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter } from '@angular/router';

import { environment } from '../environments/environment';
import { routes } from './app.routes';
import { authInterceptor } from './core/auth/auth.interceptor';
import { AuthService } from './core/auth/auth.service';
import { API_BASE_URL } from './core/config/api-base-url.token';
import { httpErrorInterceptor } from './core/interceptors/http-error.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(withInterceptors([authInterceptor, httpErrorInterceptor])),
    { provide: API_BASE_URL, useValue: environment.apiUrl },
    // NE BLOQUE PAS le bootstrap : lance auth/me/ en arrière-plan.
    provideAppInitializer(() => {
      const auth = inject(AuthService);
      auth.bootstrapAuth();
      // Retour void : le boot n'attend PAS la réponse.
    }),
  ],
};