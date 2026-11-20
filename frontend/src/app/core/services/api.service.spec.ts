import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { API_BASE_URL } from '../config/api-base-url.token';
import { httpErrorInterceptor } from '../interceptors/http-error.interceptor';
import { ApiError } from '../models/api-error.model';
import { ApiService } from './api.service';
import { ErrorService } from './error.service';

describe('ApiService et gestion centralisée des erreurs', () => {
  let api: ApiService;
  let http: HttpTestingController;
  let errors: ErrorService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([httpErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: 'http://test.local/api/v1/' },
      ],
    });
    api = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
    errors = TestBed.inject(ErrorService);
  });

  afterEach(() => http.verify());

  it('construit l\'URL à partir de la base configurée, sans double slash', () => {
    api.get('/health/').subscribe();
    const req = http.expectOne('http://test.local/api/v1/health/');
    expect(req.request.method).toBe('GET');
    req.flush({});
  });

  it('renvoie le corps de la réponse en cas de succès', () => {
    let result: unknown;
    api.get('health/').subscribe((r) => (result = r));
    http.expectOne('http://test.local/api/v1/health/').flush({ status: 'ok' });
    expect(result).toEqual({ status: 'ok' });
    expect(errors.lastError()).toBeNull();
  });

  it('normalise une erreur serveur (5xx)', () => {
    let caught: ApiError | undefined;
    api.get('health/').subscribe({ error: (e) => (caught = e) });
    http
      .expectOne('http://test.local/api/v1/health/')
      .flush({ database: 'unavailable' }, { status: 503, statusText: 'Service Unavailable' });
    expect(caught?.kind).toBe('server');
    expect(caught?.status).toBe(503);
    expect(errors.lastError()).toEqual(caught);
  });

  it('normalise une erreur réseau (serveur injoignable)', () => {
    let caught: ApiError | undefined;
    api.get('health/').subscribe({ error: (e) => (caught = e) });
    http.expectOne('http://test.local/api/v1/health/').error(new ProgressEvent('error'));
    expect(caught?.kind).toBe('network');
    expect(caught?.status).toBe(0);
  });

  it('normalise une erreur client (4xx) avec le message du serveur', () => {
    let caught: ApiError | undefined;
    api.get('inconnu/').subscribe({ error: (e) => (caught = e) });
    http
      .expectOne('http://test.local/api/v1/inconnu/')
      .flush({ detail: 'Introuvable.' }, { status: 404, statusText: 'Not Found' });
    expect(caught?.kind).toBe('client');
    expect(caught?.message).toBe('Introuvable.');
  });
});
