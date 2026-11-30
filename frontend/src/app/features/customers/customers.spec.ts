import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../core/auth/auth.service';
import { API_BASE_URL } from '../../core/config/api-base-url.token';
import {
  CustomerHistoryEntry,
  CustomerItem,
  CustomersApiService,
  PaginatedResponse,
} from '../../core/customers/customers.api';
import { ToastService } from '../../core/toast/toast';
import { CustomerDetailComponent } from './customer-detail';
import { CustomerFormComponent } from './customer-form';
import { CustomersListComponent } from './customers-list';

const API_URL = 'http://localhost:8000/api/v1';

function buildCustomer(overrides: Partial<CustomerItem> = {}): CustomerItem {
  return {
    id: 1,
    name: 'Bar Le Phare',
    customer_type: 'BAR',
    customer_type_label: 'Bar',
    contact_name: 'Jean Ngono',
    phone: '+237 670 000 111',
    phone_secondary: '+237 690 000 222',
    city: 'Douala',
    district: 'Bonabéri',
    address: 'Carrefour Mutzig',
    notes: 'Client régulier',
    is_active: true,
    created_by: { id: 10, username: 'admin' },
    created_at: '2026-10-01T08:30:00+01:00',
    updated_at: '2026-10-02T10:15:00+01:00',
    ...overrides,
  };
}

describe('Module Clientèle (Mission 07 B1 — F1-A / F1-B / F1-C)', () => {
  let httpMock: HttpTestingController;
  let permissions: Set<string>;
  let authStub: { hasPermission: (perm: string) => boolean };
  let toastStub: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    warning: ReturnType<typeof vi.fn>;
    info: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    permissions = new Set<string>(['customers.view', 'customers.manage']);
    authStub = {
      hasPermission: (perm: string) => permissions.has(perm),
    };
    toastStub = {
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn(),
      info: vi.fn(),
    };
  });

  function configureTestingModule(
    queryParams$ = new BehaviorSubject(convertToParamMap({})),
    paramMap$ = new BehaviorSubject(convertToParamMap({})),
  ) {
    TestBed.configureTestingModule({
      imports: [CustomersListComponent, CustomerFormComponent, CustomerDetailComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'clients', component: CustomersListComponent },
          { path: 'clients/:id', component: CustomerDetailComponent },
          { path: 'clients/:id/modifier', component: CustomerFormComponent },
        ]),
        { provide: API_BASE_URL, useValue: API_URL },
        { provide: AuthService, useValue: authStub },
        { provide: ToastService, useValue: toastStub },
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: queryParams$.asObservable(),
            paramMap: paramMap$.asObservable(),
            snapshot: {
              paramMap: paramMap$.getValue(),
              queryParamMap: queryParams$.getValue(),
            },
          },
        },
      ],
    });

    httpMock = TestBed.inject(HttpTestingController);
  }

  it('CustomersApiService appelle les bons endpoints sous API_BASE_URL sans DELETE', () => {
    configureTestingModule();
    const api = TestBed.inject(CustomersApiService);

    api
      .list({
        search: 'phare',
        customer_type: 'BAR',
        city: 'Douala',
        is_active: 'true',
        ordering: 'name',
        page: 2,
        page_size: 20,
      })
      .subscribe((res) => {
        expect(res.count).toBe(1);
        expect(res.results[0].name).toBe('Bar Le Phare');
      });

    const listReq = httpMock.expectOne(
      (r) =>
        r.url === `${API_URL}/customers/` &&
        r.method === 'GET' &&
        r.params.get('search') === 'phare' &&
        r.params.get('customer_type') === 'BAR' &&
        r.params.get('city') === 'Douala' &&
        r.params.get('is_active') === 'true' &&
        r.params.get('ordering') === 'name' &&
        r.params.get('page') === '2' &&
        r.params.get('page_size') === '20',
    );
    listReq.flush({
      count: 1,
      page: 2,
      page_size: 20,
      results: [buildCustomer()],
    });

    api.create({ name: 'Hôtel Central', phone: '677001122', city: 'Yaoundé' }).subscribe((c) => {
      expect(c.id).toBe(5);
    });
    const postReq = httpMock.expectOne(`${API_URL}/customers/`);
    expect(postReq.request.method).toBe('POST');
    expect((postReq.request.body as Record<string, unknown>)['is_active']).toBeUndefined();
    postReq.flush(buildCustomer({ id: 5, name: 'Hôtel Central', city: 'Yaoundé' }));

    api.patch(5, { is_active: false }).subscribe((c) => {
      expect(c.is_active).toBe(false);
    });
    const patchReq = httpMock.expectOne(`${API_URL}/customers/5/`);
    expect(patchReq.request.method).toBe('PATCH');
    expect(patchReq.request.body).toEqual({ is_active: false });
    patchReq.flush(buildCustomer({ id: 5, is_active: false }));

    expect((api as unknown as Record<string, unknown>)['delete']).toBeUndefined();
    httpMock.verify();
  });

  it('CustomersListComponent gère recherche debounce 300ms, filtres, état vide et erreur', () => {
    vi.useFakeTimers();
    try {
      const query$ = new BehaviorSubject(convertToParamMap({}));
      configureTestingModule(query$);
      const router = TestBed.inject(Router);
      const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

      const fixture: ComponentFixture<CustomersListComponent> =
        TestBed.createComponent(CustomersListComponent);
      fixture.detectChanges();

      const initialReq = httpMock.expectOne((r) => r.url === `${API_URL}/customers/`);
      initialReq.flush({
        count: 1,
        page: 1,
        page_size: 20,
        results: [buildCustomer()],
      });
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent as string;
      expect(text).toContain('Gestion de la clientèle');
      expect(text).toContain('Ajouter un client');
      expect(text).toContain('Bar Le Phare');

      const searchInput = fixture.nativeElement.querySelector(
        '#customer-search',
      ) as HTMLInputElement;
      searchInput.value = 'mutzig';
      searchInput.dispatchEvent(new Event('input'));

      vi.advanceTimersByTime(150);
      expect(navSpy).not.toHaveBeenCalled();

      vi.advanceTimersByTime(150);
      expect(navSpy).toHaveBeenCalledWith(
        [],
        expect.objectContaining({
          queryParams: expect.objectContaining({ search: 'mutzig', page: 1 }),
        }),
      );

      query$.next(convertToParamMap({ search: 'inconnu' }));
      fixture.detectChanges();
      const emptyReq = httpMock.expectOne((r) => r.url === `${API_URL}/customers/`);
      emptyReq.flush({ count: 0, page: 1, page_size: 20, results: [] });
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('Aucun client trouvé');

      query$.next(convertToParamMap({ search: 'erreur' }));
      fixture.detectChanges();
      const errReq = httpMock.expectOne((r) => r.url === `${API_URL}/customers/`);
      errReq.flush(
        { code: 'server_error', detail: 'Erreur serveur simulée' },
        { status: 500, statusText: 'Server Error' },
      );
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('Erreur serveur simulée');

      httpMock.verify();
    } finally {
      vi.useRealTimers();
    }
  });

  it('CustomerFormComponent affiche erreurs 400 par champ en création et envoie un PATCH partiel en édition', () => {
    const paramMap$ = new BehaviorSubject(convertToParamMap({}));
    configureTestingModule(new BehaviorSubject(convertToParamMap({})), paramMap$);
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const createFixture: ComponentFixture<CustomerFormComponent> =
      TestBed.createComponent(CustomerFormComponent);
    createFixture.detectChanges();

    const setVal = (selector: string, value: string, eventName = 'input') => {
      const el = createFixture.nativeElement.querySelector(selector) as
        | HTMLInputElement
        | HTMLSelectElement
        | HTMLTextAreaElement;
      el.value = value;
      el.dispatchEvent(new Event(eventName));
    };

    setVal('#cf-name', 'Restaurant Le Coin');
    setVal('#cf-type', 'RESTAURANT', 'change');
    setVal('#cf-phone', '699112233');
    setVal('#cf-city', 'Douala');

    const formEl = createFixture.nativeElement.querySelector('form') as HTMLFormElement;
    formEl.dispatchEvent(new Event('submit'));

    const postReq = httpMock.expectOne(`${API_URL}/customers/`);
    expect(postReq.request.method).toBe('POST');
    postReq.flush(
      {
        code: 'validation_error',
        detail: 'Erreur de validation',
        errors: { phone: ['Numéro invalide côté serveur'] },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    createFixture.detectChanges();

    expect(createFixture.nativeElement.textContent).toContain('Numéro invalide côté serveur');
    expect(toastStub.error).toHaveBeenCalledWith('Erreur de validation');

    setVal('#cf-phone', '+237 699 112 233');
    formEl.dispatchEvent(new Event('submit'));
    const postOk = httpMock.expectOne(`${API_URL}/customers/`);
    postOk.flush(buildCustomer({ id: 42, name: 'Restaurant Le Coin', customer_type: 'RESTAURANT' }));
    createFixture.detectChanges();

    expect(toastStub.success).toHaveBeenCalled();
    expect(navSpy).toHaveBeenCalledWith(['/clients', 42]);

    TestBed.resetTestingModule();
    const editParams$ = new BehaviorSubject(convertToParamMap({ id: '42' }));
    configureTestingModule(new BehaviorSubject(convertToParamMap({})), editParams$);
    const editFixture = TestBed.createComponent(CustomerFormComponent);
    editFixture.detectChanges();

    const getReq = httpMock.expectOne(`${API_URL}/customers/42/`);
    getReq.flush(buildCustomer({ id: 42, name: 'Restaurant Le Coin', city: 'Douala' }));
    editFixture.detectChanges();

    const cityInput = editFixture.nativeElement.querySelector('#cf-city') as HTMLInputElement;
    cityInput.value = 'Yaoundé';
    cityInput.dispatchEvent(new Event('input'));

    const editForm = editFixture.nativeElement.querySelector('form') as HTMLFormElement;
    editForm.dispatchEvent(new Event('submit'));

    const patchReq = httpMock.expectOne(`${API_URL}/customers/42/`);
    expect(patchReq.request.method).toBe('PATCH');
    expect(patchReq.request.body).toEqual({ city: 'Yaoundé' });
    patchReq.flush(buildCustomer({ id: 42, name: 'Restaurant Le Coin', city: 'Yaoundé' }));

    httpMock.verify();
  });

  it('CustomerDetailComponent affiche fiche, historique et gère activation/désactivation avec confirmation', () => {
    const paramMap$ = new BehaviorSubject(convertToParamMap({ id: '7' }));
    configureTestingModule(new BehaviorSubject(convertToParamMap({})), paramMap$);

    const fixture: ComponentFixture<CustomerDetailComponent> =
      TestBed.createComponent(CustomerDetailComponent);
    fixture.detectChanges();

    const detailReq = httpMock.expectOne(`${API_URL}/customers/7/`);
    detailReq.flush(buildCustomer({ id: 7, name: 'Boutique Soleil', is_active: true }));

    const historyReq = httpMock.expectOne(
      (r) => r.url === `${API_URL}/customers/7/history/` && r.method === 'GET',
    );
    const historyPage: PaginatedResponse<CustomerHistoryEntry> = {
      count: 1,
      page: 1,
      page_size: 20,
      results: [
        {
          id: 101,
          action: 'customer_created',
          action_label: 'Création du client',
          actor: { id: 1, username: 'admin' },
          actor_label: 'admin',
          details: { customer_id: 7, name: 'Boutique Soleil' },
          created_at: '2026-10-01T08:30:00+01:00',
        },
      ],
    };
    historyReq.flush(historyPage);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Boutique Soleil');
    expect(text).toContain('Création du client');
    expect(text).toContain('Statistiques et activité commerciale');

    const allButtons: HTMLButtonElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    );
    const deactivateBtn = allButtons.find((b) => b.textContent?.trim() === 'Désactiver');
    deactivateBtn?.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Confirmer la désactivation');

    const modalButtons: HTMLButtonElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    );
    const confirmBtn = modalButtons.find(
      (b) => b.textContent?.trim() === 'Confirmer la désactivation',
    );
    confirmBtn?.click();

    const patchDeactivate = httpMock.expectOne(`${API_URL}/customers/7/`);
    expect(patchDeactivate.request.method).toBe('PATCH');
    expect(patchDeactivate.request.body).toEqual({ is_active: false });
    patchDeactivate.flush(buildCustomer({ id: 7, name: 'Boutique Soleil', is_active: false }));

    const historyAfterDeactivate = httpMock.expectOne(
      (r) => r.url === `${API_URL}/customers/7/history/`,
    );
    historyAfterDeactivate.flush(historyPage);
    fixture.detectChanges();

    expect(toastStub.success).toHaveBeenCalledWith('Le client a bien été désactivé.');
    expect(fixture.nativeElement.textContent).toContain('Client désactivé');

    const updatedButtons: HTMLButtonElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    );
    const activateBtn = updatedButtons.find((b) => b.textContent?.trim() === 'Activer');
    activateBtn?.click();

    const patchActivate = httpMock.expectOne(`${API_URL}/customers/7/`);
    expect(patchActivate.request.method).toBe('PATCH');
    expect(patchActivate.request.body).toEqual({ is_active: true });
    patchActivate.flush(buildCustomer({ id: 7, name: 'Boutique Soleil', is_active: true }));

    const historyAfterActivate = httpMock.expectOne(
      (r) => r.url === `${API_URL}/customers/7/history/`,
    );
    historyAfterActivate.flush(historyPage);
    fixture.detectChanges();

    expect(toastStub.success).toHaveBeenCalledWith('Le client a bien été activé.');
    httpMock.verify();
  });
});
