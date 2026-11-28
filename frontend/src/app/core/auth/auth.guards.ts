import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';

import { ToastService } from '../toast/toast';
import { AuthService, UserRole, sanitizeReturnUrl } from './auth.service';

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  const evaluate = (): boolean | ReturnType<Router['createUrlTree']> => {
    if (auth.isAuthenticated()) {
      return true;
    }

    const safeReturn = sanitizeReturnUrl(state.url);
    if (safeReturn && safeReturn !== '/login') {
      return router.createUrlTree(['/login'], { queryParams: { returnUrl: safeReturn } });
    }
    return router.createUrlTree(['/login']);
  };

  if (auth.status() === 'unknown') {
    return auth.loadCurrentUser().pipe(map(() => evaluate()));
  }

  return evaluate();
};

export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  const evaluate = (): boolean | ReturnType<Router['createUrlTree']> => {
    if (auth.isAuthenticated()) {
      return router.createUrlTree(['/accueil']);
    }
    return true;
  };

  if (auth.status() === 'unknown') {
    return auth.loadCurrentUser().pipe(map(() => evaluate()));
  }

  return evaluate();
};

export function roleGuard(...allowedRoles: UserRole[]): CanActivateFn {
  return () => {
    const auth = inject(AuthService);
    const router = inject(Router);

    const evaluate = (): boolean | ReturnType<Router['createUrlTree']> => {
      if (!auth.isAuthenticated()) {
        return router.createUrlTree(['/login']);
      }
      if (auth.hasRole(...allowedRoles)) {
        return true;
      }
      return router.createUrlTree(['/accueil']);
    };

    if (auth.status() === 'unknown') {
      return auth.loadCurrentUser().pipe(map(() => evaluate()));
    }

    return evaluate();
  };
}

export function permissionGuard(code: string): CanActivateFn {
  return (_route, state) => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const toast = inject(ToastService);

    const evaluate = (): boolean | ReturnType<Router['createUrlTree']> => {
      if (!auth.isAuthenticated()) {
        const safeReturn = sanitizeReturnUrl(state.url);
        if (safeReturn && safeReturn !== '/login') {
          return router.createUrlTree(['/login'], { queryParams: { returnUrl: safeReturn } });
        }
        return router.createUrlTree(['/login']);
      }

      if (auth.hasPermission(code)) {
        return true;
      }

      toast.error("Vous n'avez pas les droits nécessaires.");
      return router.createUrlTree(['/accueil']);
    };

    if (auth.status() === 'unknown') {
      return auth.loadCurrentUser().pipe(map(() => evaluate()));
    }

    return evaluate();
  };
}

export function anyPermissionGuard(...codes: string[]): CanActivateFn {
  return (_route, state) => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const toast = inject(ToastService);

    const evaluate = (): boolean | ReturnType<Router['createUrlTree']> => {
      if (!auth.isAuthenticated()) {
        const safeReturn = sanitizeReturnUrl(state.url);
        if (safeReturn && safeReturn !== '/login') {
          return router.createUrlTree(['/login'], { queryParams: { returnUrl: safeReturn } });
        }
        return router.createUrlTree(['/login']);
      }

      if (codes.some((code) => auth.hasPermission(code))) {
        return true;
      }

      toast.error("Vous n'avez pas les droits nécessaires.");
      return router.createUrlTree(['/accueil']);
    };

    if (auth.status() === 'unknown') {
      return auth.loadCurrentUser().pipe(map(() => evaluate()));
    }

    return evaluate();
  };
}