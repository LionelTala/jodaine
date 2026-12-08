import { inject } from '@angular/core';
import { CanActivateFn, CanMatchFn, Router } from '@angular/router';
import { map, take } from 'rxjs';

import { ToastService } from '../toast/toast';
import { AuthService, UserRole, sanitizeReturnUrl } from './auth.service';

/**
 * Attend que l'état d'auth soit connu (via `stateReady$`), puis évalue.
 * Ne déclenche AUCUN fetch : le bootstrap est la seule source de vérité.
 */
function whenReady<T>(auth: AuthService, evaluate: () => T): T | import('rxjs').Observable<T> {
  if (auth.status() !== 'unknown') {
    return evaluate();
  }
  return auth.stateReady$.pipe(
    take(1),
    map(() => evaluate()),
  );
}

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return whenReady(auth, () => {
    if (auth.isAuthenticated()) {
      return true;
    }

    const safeReturn = sanitizeReturnUrl(state.url);
    if (safeReturn && safeReturn !== '/login') {
      return router.createUrlTree(['/login'], { queryParams: { returnUrl: safeReturn } });
    }
    return router.createUrlTree(['/login']);
  });
};

export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return whenReady(auth, () => {
    if (auth.isAuthenticated()) {
      return router.createUrlTree(['/accueil']);
    }
    return true;
  });
};

export function roleGuard(...allowedRoles: UserRole[]): CanActivateFn {
  return () => {
    const auth = inject(AuthService);
    const router = inject(Router);

    return whenReady(auth, () => {
      if (!auth.isAuthenticated()) {
        return router.createUrlTree(['/login']);
      }
      if (auth.hasRole(...allowedRoles)) {
        return true;
      }
      return router.createUrlTree(['/accueil']);
    });
  };
}

export function permissionGuard(code: string): CanActivateFn {
  return (_route, state) => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const toast = inject(ToastService);

    return whenReady(auth, () => {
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
    });
  };
}

export function anyPermissionGuard(...codes: string[]): CanActivateFn {
  return (_route, state) => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const toast = inject(ToastService);

    return whenReady(auth, () => {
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
    });
  };
}

/** canMatch pour la landing : attend l'état, puis n'autorise que les visiteurs. */
export const landingForVisitorsOnly: CanMatchFn = () => {
  const auth = inject(AuthService);
  return whenReady(auth, () => !auth.isAuthenticated());
};

/** canActivate pour `/` : redirige les connectés vers /accueil, après résolution. */
export const redirectAuthenticatedFromRoot: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return whenReady(auth, () =>
    auth.isAuthenticated() ? router.createUrlTree(['/accueil']) : true,
  );
};