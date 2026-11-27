import { Component, signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService, UserOut } from '../../core/auth/auth.service';
import { API_BASE_URL } from '../../core/config/api-base-url.token';
import { ToastService } from '../../core/toast/toast';
import { PageHeaderComponent } from '../../shared/page-header';
import { Home } from './home';

@Component({ selector: 'app-stub-target', template: '<p>Cible</p>' })
class StubTargetComponent {}

const API = 'http://api.local/api/v1';

const EMPLOYEE_USER: UserOut = {
  id: 2,
  username: 'employe_jd',
  email: 'emp@jodaine.cm',
  first_name: 'Paul',
  last_name: 'Ndi',
  role: 'EMPLOYEE',
  permissions: [],
};

const NO_FIRST_NAME_USER: UserOut = {
  id: 3,
  username: 'caissier_bonaberi',
  email: 'caissier@jodaine.cm',
  first_name: '',
  last_name: '',
  role: 'EMPLOYEE',
  permissions: [],
};

const ADMIN_USER: UserOut = {
  id: 1,
  username: 'admin_jd',
  email: 'admin@jodaine.cm',
  first_name: 'Lionel',
  last_name: 'Tala',
  role: 'ADMIN',
  permissions: [],
};

const SUPER_ADMIN_USER: UserOut = {
  id: 9,
  username: 'super_jd',
  email: 'super@jodaine.cm',
  first_name: 'Francis',
  last_name: 'Sikali',
  role: 'SUPER_ADMIN',
  permissions: [],
};

describe('En-tête de page et page d accueil (Mission 04 — Tâche T2)', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let toast: ToastService;
  let router: Router;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 21, 10, 0, 0));

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [PageHeaderComponent, Home, StubTargetComponent],
      providers: [
        provideRouter([
          { path: '', component: Home },
          { path: 'mot-de-passe', component: StubTargetComponent },
          { path: 'utilisateurs', component: StubTargetComponent },
          { path: 'utilisateurs/historique', component: StubTargetComponent },
          { path: '**', redirectTo: '' },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: API },
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    toast = TestBed.inject(ToastService);
    router = TestBed.inject(Router);
    auth.setCsrfToken('csrf-t2');
  });

    function flushPendingDashboardSummary(): void {
    const pending = http.match((req) => req.url.includes('/dashboard/summary/'));
    for (const req of pending) {
      req.flush({
        period: {
          code: 'this_month',
          label: 'Ce mois',
          date_from: '2026-11-01',
          date_to: '2026-11-23',
        },
        modules: {
          sales: null,
          customers: null,
          stock: null,
          cash: null,
          banking: null,
        },
      });
    }
  }

  afterEach(() => {
    vi.useRealTimers();
    toast.clear();
    flushPendingDashboardSummary();
    http.verify();
    TestBed.resetTestingModule();
  });

  it('PageHeader : titre dans h1, sous-titre facultatif sans paragraphe vide et projection [actions]', () => {
    @Component({
      imports: [PageHeaderComponent],
      template: `
        <app-page-header [title]="title()" [subtitle]="subtitle()">
          <button actions type="button">Action test</button>
        </app-page-header>
      `,
    })
    class HostComponent {
      title = signal('Titre de page');
      subtitle = signal<string | undefined>(undefined);
    }

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    flushPendingDashboardSummary();

    const h1 = fixture.nativeElement.querySelector('h1');
    expect(h1?.textContent).toContain('Titre de page');
    expect(fixture.nativeElement.querySelector('.page-header__subtitle')).toBeNull();
    expect(fixture.nativeElement.querySelector('[actions]')?.textContent).toContain('Action test');

    fixture.componentInstance.subtitle.set('Sous-titre affiché');
    fixture.detectChanges();
    flushPendingDashboardSummary();
    expect(fixture.nativeElement.querySelector('.page-header__subtitle')?.textContent).toContain(
      'Sous-titre affiché',
    );
  });

  it('Home : salutation Bonjour/Bonsoir, repli sur username, rôle et accès rapides selon le profil', () => {
    auth.login({ identifier: 'emp', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: EMPLOYEE_USER, csrfToken: 'tok' });

    const fixture = TestBed.createComponent(Home);
    fixture.detectChanges();
    flushPendingDashboardSummary();

    expect(fixture.nativeElement.querySelector('h1')?.textContent).toContain('Bonjour, Paul');
    expect(fixture.nativeElement.textContent).toContain(
      'Vous êtes connecté en tant que Employé.',
    );

    const empLinks: NodeListOf<HTMLAnchorElement> =
      fixture.nativeElement.querySelectorAll('.quick-card');
    const empLabels = Array.from(empLinks).map((a) => a.textContent ?? '');
    expect(empLabels.some((l) => l.includes('Changer mon mot de passe'))).toBe(true);
    expect(empLabels.some((l) => l.includes('Utilisateurs'))).toBe(false);
    expect(empLabels.some((l) => l.includes('Historique'))).toBe(false);
    expect(empLabels.some((l) => l.includes('Accueil'))).toBe(false);

    const pwdLink = Array.from(empLinks).find((a) =>
      (a.textContent ?? '').includes('Changer mon mot de passe'),
    );
    expect(pwdLink?.getAttribute('href')).toBe('/mot-de-passe');

    // Passage à 18h00 -> Bonsoir
    vi.setSystemTime(new Date(2026, 10, 21, 18, 0, 0));
    auth.login({ identifier: 'caissier', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: NO_FIRST_NAME_USER, csrfToken: 'tok' });
    fixture.detectChanges();
    flushPendingDashboardSummary();
    expect(fixture.nativeElement.querySelector('h1')?.textContent).toContain(
      'Bonsoir, caissier_bonaberi',
    );

    // ADMIN : Utilisateurs, Historique et Mot de passe
    auth.login({ identifier: 'admin', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: ADMIN_USER, csrfToken: 'tok' });
    fixture.detectChanges();
    flushPendingDashboardSummary();
    expect(fixture.nativeElement.textContent).toContain(
      'Vous êtes connecté en tant que Administrateur.',
    );
    const adminCards = Array.from(
      fixture.nativeElement.querySelectorAll('.quick-card') as NodeListOf<HTMLAnchorElement>,
    );
    const adminTexts = adminCards.map((a) => a.textContent ?? '');
    expect(adminTexts.some((t) => t.includes('Utilisateurs'))).toBe(true);
    expect(adminTexts.some((t) => t.includes('Historique'))).toBe(true);
    expect(adminTexts.some((t) => t.includes('Changer mon mot de passe'))).toBe(true);
    expect(adminTexts.some((t) => t.includes('Accueil'))).toBe(false);

    const usersCard = adminCards.find((a) => (a.textContent ?? '').includes('Utilisateurs'));
    const historyCard = adminCards.find((a) => (a.textContent ?? '').includes('Historique'));
    expect(usersCard?.getAttribute('href')).toBe('/utilisateurs');
    expect(historyCard?.getAttribute('href')).toBe('/utilisateurs/historique');

    // SUPER_ADMIN : mêmes cartes et libellé Super administrateur
    auth.login({ identifier: 'super', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: SUPER_ADMIN_USER, csrfToken: 'tok' });
    fixture.detectChanges();
    flushPendingDashboardSummary();
    expect(fixture.nativeElement.textContent).toContain(
      'Vous êtes connecté en tant que Super administrateur.',
    );

    // Absence de contenu fictif ou modules métiers non développés
    expect(fixture.nativeElement.querySelector('canvas')).toBeNull();
    const fullText = fixture.nativeElement.textContent ?? '';
    for (const forbidden of [
      'Clients',
      'Produits',
      'Stocks',
      'Ventes',
      'Approvisionnements',
      'Caisse',
      'Banque',
      'Rapports',
      'Documents',
    ]) {
      expect(fullText).not.toContain(forbidden);
    }
    void router;
  });
});
