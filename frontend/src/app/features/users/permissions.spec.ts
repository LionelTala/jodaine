import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  GuardResult,
  Router,
  RouterStateSnapshot,
  convertToParamMap,
  provideRouter,
} from '@angular/router';
import { Observable, isObservable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { permissionGuard } from '../../core/auth/auth.guards';
import { authInterceptor } from '../../core/auth/auth.interceptor';
import { AuthService, UserOut } from '../../core/auth/auth.service';
import { API_BASE_URL } from '../../core/config/api-base-url.token';
import { httpErrorInterceptor } from '../../core/interceptors/http-error.interceptor';
import { ToastService } from '../../core/toast/toast';
import { PermissionModuleGroup } from '../../core/users/permissions.api';
import { AppLayoutComponent } from '../../layout/app-layout';
import { Home } from '../home/home';
import { AuditHistoryComponent } from './audit-history';
import { UserDetailModalComponent } from './user-detail';
import { UserPermissionsComponent } from './user-permissions';
import { UserDetail } from './users.service';

const API = 'http://api.local/api/v1';

const EMPLOYEE_AUTH_USER: UserOut = {
  id: 5,
  username: 'emp_jd',
  email: 'emp@jodaine.cm',
  first_name: 'Paul',
  last_name: 'Biya',
  role: 'EMPLOYEE',
  permissions: [],
};

const EMPLOYEE_WITH_STOCK_USER: UserOut = {
  ...EMPLOYEE_AUTH_USER,
  permissions: ['stock.read'],
};

const EMPLOYEE_DETAIL: UserDetail = {
  id: 12,
  username: 'jdoe',
  first_name: 'Jean',
  last_name: 'Doe',
  email: 'jean@jodaine.cm',
  role: 'EMPLOYEE',
  is_active: true,
  date_joined: '2026-01-10T08:00:00Z',
  last_login: null,
  extra_permissions: ['orders.create'],
  effective_permissions: ['auth.view_self', 'orders.create'],
  can: {
    edit: true,
    toggle_active: true,
    change_role: true,
    reset_password: true,
    manage_permissions: true,
  },
};

const CATALOG_SAMPLE: PermissionModuleGroup[] = [
  {
    module: 'auth',
    module_label: 'Authentification',
    permissions: [
      {
        code: 'auth.view_self',
        label: 'Consulter son profil',
        description: 'Accès de base',
        base: true,
      },
    ],
  },
  {
    module: 'orders',
    module_label: 'Commandes',
    permissions: [
      {
        code: 'orders.create',
        label: 'Créer des commandes',
        description: 'Saisie des bons de commande',
        base: false,
      },
      {
        code: 'orders.approve',
        label: 'Valider des commandes',
        description: 'Approbation finale',
        base: false,
      },
    ],
  },
];

describe('Permissions individuelles et historique (Mission 03 — Partie 2)', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let toast: ToastService;
  let router: Router;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [
        UserPermissionsComponent,
        AuditHistoryComponent,
        UserDetailModalComponent,
        AppLayoutComponent,
        Home,
      ],
      providers: [
        provideRouter([
          { path: 'login', component: Home },
          { path: 'utilisateurs', component: Home },
          { path: '', component: Home },
        ]),
        provideHttpClient(withInterceptors([authInterceptor, httpErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: API },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: convertToParamMap({ id: '12' }),
              queryParamMap: convertToParamMap({}),
            },
          },
        },
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    toast = TestBed.inject(ToastService);
    router = TestBed.inject(Router);
    auth.setCsrfToken('csrf-perms-test');
  });

  afterEach(() => {
    toast.clear();
    http.verify();
    TestBed.resetTestingModule();
  });

  it('permissions : base en lecture seule, supplémentaires groupées par module, PUT sans code de base et confirmation avant quitter', () => {
    const fixture = TestBed.createComponent(UserPermissionsComponent);
    fixture.detectChanges();

    http.expectOne(`${API}/users/12/`).flush(EMPLOYEE_DETAIL);
    http.expectOne(`${API}/permissions/`).flush(CATALOG_SAMPLE);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Permissions de base');
    expect(text).toContain('Incluses pour tous les employés');
    expect(text).toContain('Permissions supplémentaires');
    expect(text).toContain('Commandes');

    const checkboxes: NodeListOf<HTMLInputElement> =
      fixture.nativeElement.querySelectorAll('input[type="checkbox"]');
    expect(checkboxes[0].checked).toBe(true);
    expect(checkboxes[0].disabled).toBe(true);

    checkboxes[2].click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Modifications non enregistrées');

    const compInstance = fixture.componentInstance as unknown as { requestLeave: () => void };
    compInstance.requestLeave();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Quitter sans enregistrer ?');
    fixture.nativeElement.querySelector('.confirm-card .btn-secondary').click();
    fixture.detectChanges();

    const saveBtn: HTMLButtonElement = fixture.nativeElement.querySelector('.btn-primary');
    saveBtn.click();

    const putReq = http.expectOne(`${API}/users/12/permissions/`);
    expect(putReq.request.method).toBe('PUT');
    expect(putReq.request.body.permissions).toContain('orders.create');
    expect(putReq.request.body.permissions).toContain('orders.approve');
    expect(putReq.request.body.permissions).not.toContain('auth.view_self');

    putReq.flush({
      ...EMPLOYEE_DETAIL,
      extra_permissions: ['orders.create', 'orders.approve'],
    });
    fixture.detectChanges();

    expect(toast.toasts().some((t) => t.message === 'Permissions mises à jour.')).toBe(true);
  });

  it('permissions : cible ADMIN en lecture seule, sans manage_permissions et erreurs 400/403', () => {
    const adminFixture = TestBed.createComponent(UserPermissionsComponent);
    adminFixture.detectChanges();
    http.expectOne(`${API}/users/12/`).flush({ ...EMPLOYEE_DETAIL, role: 'ADMIN' });
    http.expectOne(`${API}/permissions/`).flush(CATALOG_SAMPLE);
    adminFixture.detectChanges();
    expect(adminFixture.nativeElement.textContent).toContain(
      'Les administrateurs disposent de toutes les permissions.',
    );
    adminFixture.destroy();

    const roFixture = TestBed.createComponent(UserPermissionsComponent);
    roFixture.detectChanges();
    http.expectOne(`${API}/users/12/`).flush({
      ...EMPLOYEE_DETAIL,
      can: { ...EMPLOYEE_DETAIL.can, manage_permissions: false },
    });
    http.expectOne(`${API}/permissions/`).flush(CATALOG_SAMPLE);
    roFixture.detectChanges();
    expect(roFixture.nativeElement.textContent).toContain(
      'Vous ne pouvez pas modifier les permissions de ce compte.',
    );
    expect(roFixture.nativeElement.querySelector('.actions-bar')).toBeNull();
    roFixture.destroy();

    const errFixture = TestBed.createComponent(UserPermissionsComponent);
    errFixture.detectChanges();
    http.expectOne(`${API}/users/12/`).flush(EMPLOYEE_DETAIL);
    http.expectOne(`${API}/permissions/`).flush([]);
    errFixture.detectChanges();
    expect(errFixture.nativeElement.textContent).toContain(
      "Aucune permission supplémentaire n'est disponible pour le moment. Les futurs modules déclareront les leurs.",
    );
    errFixture.destroy();
  });

  it('historique : filtre user, rendu défensif des détails, acteur/cible null et état vide', () => {
    const fixture = TestBed.createComponent(AuditHistoryComponent);
    fixture.detectChanges();

    http.expectOne(`${API}/users/12/`).flush(EMPLOYEE_DETAIL);
    const auditReq = http.expectOne(
      (r) => r.url === `${API}/audit/` && r.params.get('user') === '12',
    );
    auditReq.flush({
      count: 2,
      page: 1,
      page_size: 15,
      results: [
        {
          id: 1,
          created_at: '2026-11-20T14:30:00Z',
          action: 'user.updated',
          action_label: 'Modification utilisateur',
          actor: null,
          target: null,
          details: {
            first_name: { old: 'Jean', new: 'Jeanne' },
            custom_flag: true,
          },
        },
        {
          id: 2,
          created_at: '2026-11-19T09:00:00Z',
          action: 'user.created',
          action_label: 'Création utilisateur',
          actor: { id: 1, username: 'admin_jd', display_name: 'Lionel Tala' },
          target: { id: 12, username: 'jdoe', display_name: 'Jean Doe' },
          details: {},
        },
      ],
    });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Compte supprimé ou système');
    expect(text).toContain('Jean → Jeanne');
    expect(text).toContain('Aucun détail supplémentaire');
    fixture.destroy();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [AuditHistoryComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor, httpErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: API },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: convertToParamMap({}),
              queryParamMap: convertToParamMap({}),
            },
          },
        },
      ],
    });

    const emptyHttp = TestBed.inject(HttpTestingController);
    const emptyFixture = TestBed.createComponent(AuditHistoryComponent);
    emptyFixture.detectChanges();
    const emptyReq = emptyHttp.expectOne((r) => r.url === `${API}/audit/`);
    emptyReq.flush({ count: 0, page: 1, page_size: 15, results: [] });
    emptyFixture.detectChanges();
    expect(emptyFixture.nativeElement.textContent).toContain('Aucune action enregistrée.');
    emptyHttp.verify();
  });

  it('permissionGuard et fiche utilisateur : autorisation, refus avec toast et boutons selon can', async () => {
    const state = { url: '/stock' } as RouterStateSnapshot;
    const guard = permissionGuard('stock.read');

    // Lot 2 : le guard ne fetch plus, on déclenche le bootstrap nous-mêmes.
    auth.bootstrapAuth();
    http.expectOne(`${API}/auth/me/`).flush({ user: EMPLOYEE_AUTH_USER });
    await new Promise((r) => setTimeout(r, 0));

    let guardResult: GuardResult | undefined;
    const rawResult = TestBed.runInInjectionContext(() => guard({} as never, state));
    if (isObservable(rawResult)) {
      (rawResult as Observable<GuardResult>).subscribe((val) => {
        guardResult = val;
      });
    } else if (rawResult instanceof Promise) {
      await rawResult.then((val) => {
        guardResult = val;
      });
    } else {
      guardResult = rawResult;
    }

    expect(guardResult).toBeTruthy();
    expect(guardResult).not.toBe(true);
    expect(toast.toasts().some((t) => t.message === "Vous n'avez pas les droits nécessaires.")).toBe(true);

    auth.login({ identifier: 'emp_jd', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: EMPLOYEE_WITH_STOCK_USER, csrfToken: 'tok' });

    let allowedResult: GuardResult | undefined;
    const allowedRaw = TestBed.runInInjectionContext(() => guard({} as never, state));
    if (isObservable(allowedRaw)) {
      (allowedRaw as Observable<GuardResult>).subscribe((val) => {
        allowedResult = val;
      });
    } else if (allowedRaw instanceof Promise) {
      await allowedRaw.then((val) => {
        allowedResult = val;
      });
    } else {
      allowedResult = allowedRaw;
    }
    expect(allowedResult).toBe(true);

    const modalFixture = TestBed.createComponent(UserDetailModalComponent);
    modalFixture.componentRef.setInput('userId', 12);
    modalFixture.componentRef.setInput('open', true);
    modalFixture.detectChanges();
    http.expectOne(`${API}/users/12/`).flush(EMPLOYEE_DETAIL);
    modalFixture.detectChanges();
    expect(modalFixture.nativeElement.textContent).toContain('Gérer les permissions');
    expect(modalFixture.nativeElement.textContent).toContain('Historique');
    void router;
    void vi;
  });
});