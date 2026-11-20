import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { App } from './app';
import { API_BASE_URL } from './core/config/api-base-url.token';

const HEALTH_URL = 'http://test.local/api/v1/health/';

describe('App', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: 'http://test.local/api/v1' },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('affiche le nom du projet', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    http.expectOne(HEALTH_URL).flush({ status: 'ok', api_version: 'v1', database: 'ok' });
    expect(fixture.nativeElement.querySelector('h1')?.textContent).toContain('JODAINE AFRICA');
  });

  it('affiche l’état de l’API quand health répond', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    http.expectOne(HEALTH_URL).flush({ status: 'ok', api_version: 'v1', database: 'ok' });
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('API : ok');
    expect(text).toContain('Base de données : ok');
  });

  it('affiche un message d’erreur quand l’API est indisponible', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    http
      .expectOne(HEALTH_URL)
      .flush({ database: 'unavailable' }, { status: 503, statusText: 'Service Unavailable' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeTruthy();
  });
});
