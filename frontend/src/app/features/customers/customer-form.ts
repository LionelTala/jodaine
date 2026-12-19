import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  ApiError,
  CustomerCreatePayload,
  CustomerItem,
  CustomerPatchPayload,
  CustomerType,
  CustomersApiService,
  isDepotMissing,
} from '../../core/customers/customers.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { ToastService } from '../../core/toast/toast';
import { PageHeaderComponent } from '../../shared/page-header';

interface CustomerTypeChoice {
  value: CustomerType;
  label: string;
}

const CUSTOMER_TYPE_CHOICES: CustomerTypeChoice[] = [
  { value: 'BAR', label: 'Bar' },
  { value: 'RESTAURANT', label: 'Restaurant' },
  { value: 'BOUTIQUE', label: 'Boutique' },
  { value: 'HOTEL', label: 'Hôtel' },
  { value: 'PARTICULIER', label: 'Particulier' },
  { value: 'AUTRE', label: 'Autre' },
];

const PHONE_REGEX = /^\+?[0-9][0-9\s\-]{4,28}[0-9]$/;

type EditableField =
  | 'name'
  | 'customer_type'
  | 'contact_name'
  | 'phone'
  | 'phone_secondary'
  | 'city'
  | 'district'
  | 'address'
  | 'notes'
  | 'credit_limit';

interface FormSnapshot {
  name: string;
  customer_type: CustomerType;
  contact_name: string;
  phone: string;
  phone_secondary: string;
  city: string;
  district: string;
  address: string;
  notes: string;
  credit_limit: number | null;
}

@Component({
  selector: 'app-customer-form',
  imports: [RouterLink, PageHeaderComponent],
  template: `
    <section class="customer-form-page">
      <app-page-header
        [title]="isEditMode() ? 'Modifier le client' : 'Nouveau client'"
        [subtitle]="
          isEditMode()
            ? 'Mettez à jour les informations de la fiche client.'
            : 'Enregistrez un nouveau client dans la base Jodaine Africa.'
        "
      >
        <div actions class="header-actions">
          @if (showDepotSelector() && !isEditMode()) {
            <div class="depot-slot">
              <label for="cf-depot" class="depot-label">Dépôt</label>
              <select
                id="cf-depot"
                class="depot-select"
                [value]="depotId() ?? ''"
                (change)="onDepotChange($event)"
              >
                <option value="">— Sélectionner —</option>
                @for (d of depots(); track d.id) {
                  <option [value]="d.id">{{ d.code }} — {{ d.name }}</option>
                }
              </select>
            </div>
          } @else if (isEditMode() && existingDepot(); as prodDepot) {
            <span class="depot-badge" title="Dépôt du client">
              {{ prodDepot.code }} — {{ prodDepot.name }}
            </span>
          } @else if (!showDepotSelector() && auth.user()?.depot; as empDepot) {
            <span class="depot-badge">{{ empDepot.code }} — {{ empDepot.name }}</span>
          }

          <a [routerLink]="backLink()" [queryParams]="{ depot: depotId() ?? null }" class="btn-secondary">
            Retour
          </a>
        </div>
      </app-page-header>

      @if (!canManage()) {
        <div class="state-card state-card--error" role="alert">
          <p class="state-title">Accès non autorisé</p>
          <p class="state-desc">
            Vous ne disposez pas de la permission requise (<code>customers.manage</code>) pour créer ou modifier un client.
          </p>
          <a routerLink="/clients" class="btn-secondary">Retour à la liste</a>
        </div>
      } @else if (needsDepot()) {
        <div class="state-card" role="status">
          <p class="state-title">Veuillez sélectionner un dépôt pour créer un client.</p>
          <p class="state-desc">Utilisez le sélecteur « Dépôt » ci-dessus.</p>
        </div>
      } @else if (loadingInitial()) {
        <div class="state-card" role="status" aria-live="polite">
          <div class="spinner" aria-hidden="true"></div>
          <p class="state-title">Chargement de la fiche client…</p>
        </div>
      } @else if (loadError(); as loadErr) {
        <div class="state-card state-card--error" role="alert">
          <p class="state-title">Impossible de charger le client</p>
          <p class="state-desc">{{ loadErr }}</p>
          <div class="state-actions">
            <button type="button" class="btn-secondary" (click)="loadCustomerForEdit()">
              Réessayer
            </button>
            <a routerLink="/clients" class="btn-secondary">Retour à la liste</a>
          </div>
        </div>
      } @else {
        <form class="form-card" (submit)="onSubmit($event)" novalidate>
          @if (globalError(); as gErr) {
            <div class="alert-banner" role="alert">
              <p class="alert-banner__title">{{ gErr }}</p>
              @if (unmappedFieldErrors().length > 0) {
                <ul class="alert-banner__list">
                  @for (item of unmappedFieldErrors(); track item) {
                    <li>{{ item }}</li>
                  }
                </ul>
              }
            </div>
          }

          <div class="form-section">
            <h2 class="section-title">Identité et catégorie</h2>
            <div class="form-grid">
              <div class="field field--span-2">
                <label class="label" for="cf-name">
                  Nom de l'établissement ou nom du client <span class="req">*</span>
                </label>
                <input
                  id="cf-name"
                  type="text"
                  maxlength="200"
                  class="input"
                  [class.input--invalid]="hasError('name')"
                  [value]="name()"
                  (input)="onFieldInput('name', $event)"
                  placeholder="Ex. Bar Le Phare, Restaurant Chez Maman..."
                />
                @for (msg of fieldErrors('name'); track msg) {
                  <span class="field-error" role="alert">{{ msg }}</span>
                }
              </div>

              <div class="field">
                <label class="label" for="cf-type">
                  Type de clientèle <span class="req">*</span>
                </label>
                <select
                  id="cf-type"
                  class="select"
                  [class.input--invalid]="hasError('customer_type')"
                  [value]="customerType()"
                  (change)="onTypeChange($event)"
                >
                  @for (opt of typeChoices; track opt.value) {
                    <option [value]="opt.value">{{ opt.label }}</option>
                  }
                </select>
                @for (msg of fieldErrors('customer_type'); track msg) {
                  <span class="field-error" role="alert">{{ msg }}</span>
                }
              </div>

              <div class="field">
                <label class="label" for="cf-contact">
                  Nom du contact <span class="opt">(facultatif)</span>
                </label>
                <input
                  id="cf-contact"
                  type="text"
                  class="input"
                  [class.input--invalid]="hasError('contact_name')"
                  [value]="contactName()"
                  (input)="onFieldInput('contact_name', $event)"
                  placeholder="Personne référente"
                />
                @for (msg of fieldErrors('contact_name'); track msg) {
                  <span class="field-error" role="alert">{{ msg }}</span>
                }
              </div>
            </div>
          </div>

          <div class="form-section">
            <h2 class="section-title">Coordonnées</h2>
            <div class="form-grid">
              <div class="field">
                <label class="label" for="cf-phone">
                  Téléphone <span class="req">*</span>
                </label>
                <input
                  id="cf-phone"
                  type="tel"
                  class="input"
                  [class.input--invalid]="hasError('phone')"
                  [value]="phone()"
                  (input)="onFieldInput('phone', $event)"
                  placeholder="Ex. +237 6XX XXX XXX"
                />
                @for (msg of fieldErrors('phone'); track msg) {
                  <span class="field-error" role="alert">{{ msg }}</span>
                }
              </div>

              <div class="field">
                <label class="label" for="cf-phone-sec">
                  Téléphone secondaire <span class="opt">(facultatif)</span>
                </label>
                <input
                  id="cf-phone-sec"
                  type="tel"
                  class="input"
                  [class.input--invalid]="hasError('phone_secondary')"
                  [value]="phoneSecondary()"
                  (input)="onFieldInput('phone_secondary', $event)"
                  placeholder="Numéro alternatif"
                />
                @for (msg of fieldErrors('phone_secondary'); track msg) {
                  <span class="field-error" role="alert">{{ msg }}</span>
                }
              </div>
            </div>
          </div>

          <div class="form-section">
            <h2 class="section-title">Localisation et notes</h2>
            <div class="form-grid">
              <div class="field">
                <label class="label" for="cf-city">
                  Ville <span class="req">*</span>
                </label>
                <input
                  id="cf-city"
                  type="text"
                  class="input"
                  [class.input--invalid]="hasError('city')"
                  [value]="city()"
                  (input)="onFieldInput('city', $event)"
                  placeholder="Ex. Douala, Yaoundé..."
                />
                @for (msg of fieldErrors('city'); track msg) {
                  <span class="field-error" role="alert">{{ msg }}</span>
                }
              </div>

              <div class="field">
                <label class="label" for="cf-district">
                  Quartier / localisation <span class="opt">(facultatif)</span>
                </label>
                <input
                  id="cf-district"
                  type="text"
                  class="input"
                  [class.input--invalid]="hasError('district')"
                  [value]="district()"
                  (input)="onFieldInput('district', $event)"
                  placeholder="Ex. Bonabéri, Akwa, Bastos..."
                />
                @for (msg of fieldErrors('district'); track msg) {
                  <span class="field-error" role="alert">{{ msg }}</span>
                }
              </div>

              <div class="field field--span-2">
                <label class="label" for="cf-address">
                  Adresse ou indications complémentaires <span class="opt">(facultatif)</span>
                </label>
                <textarea
                  id="cf-address"
                  rows="2"
                  class="textarea"
                  [class.input--invalid]="hasError('address')"
                  [value]="address()"
                  (input)="onFieldInput('address', $event)"
                  placeholder="Repères d'accès, repère routier, étage..."
                ></textarea>
                @for (msg of fieldErrors('address'); track msg) {
                  <span class="field-error" role="alert">{{ msg }}</span>
                }
              </div>

              <div class="field field--span-2">
                <label class="label" for="cf-notes">
                  Notes internes <span class="opt">(facultatif)</span>
                </label>
                <textarea
                  id="cf-notes"
                  rows="3"
                  class="textarea"
                  [class.input--invalid]="hasError('notes')"
                  [value]="notes()"
                  (input)="onFieldInput('notes', $event)"
                  placeholder="Informations utiles pour l'équipe..."
                ></textarea>
                @for (msg of fieldErrors('notes'); track msg) {
                  <span class="field-error" role="alert">{{ msg }}</span>
                }
              </div>
            </div>
          </div>

          <div class="form-section">
            <h2 class="section-title">Crédit</h2>
            <div class="form-grid">
              <div class="field">
                <label class="label" for="cf-credit">
                  Limite de crédit (FCFA) <span class="opt">(facultatif)</span>
                </label>
                <input
                  id="cf-credit"
                  type="text"
                  inputmode="numeric"
                  class="input"
                  [class.input--invalid]="hasError('credit_limit')"
                  [value]="creditLimitInput()"
                  (input)="onCreditLimitInput($event)"
                  placeholder="Vide = pas de limite"
                />
                <p class="hint-text">Dettes maximum autorisées pour ce client. Utilisé pour les paiements échelonnés.</p>
                @for (msg of fieldErrors('credit_limit'); track msg) {
                  <span class="field-error" role="alert">{{ msg }}</span>
                }
              </div>
            </div>
          </div>

          <div class="form-actions">
            <a [routerLink]="backLink()" [queryParams]="{ depot: depotId() ?? null }" class="btn-secondary">
              Annuler
            </a>
            <button
              type="submit"
              class="btn-primary-orange"
              [disabled]="submitting()"
            >
              @if (submitting()) {
                <span>Enregistrement…</span>
              } @else {
                <span>{{ isEditMode() ? 'Enregistrer les modifications' : 'Créer le client' }}</span>
              }
            </button>
          </div>
        </form>
      }
    </section>
  `,
  styles: [`
    .customer-form-page {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
      max-width: 920px;
    }

    .header-actions {
      display: flex;
      align-items: flex-end;
      gap: 0.6rem;
      flex-wrap: wrap;
    }

    .depot-slot {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      min-width: 14rem;
    }

    .depot-label {
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--jd-muted, #5b6b82);
    }

    .depot-select {
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text, #1f2a44);
      padding: 0.5rem 0.7rem;
      font-size: 0.88rem;
      font-family: inherit;
      cursor: pointer;
    }

    .depot-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.42rem 0.65rem;
      border-radius: 8px;
      background: var(--jd-bg, #f4f7fc);
      border: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
      white-space: nowrap;
    }

    .btn-primary-orange {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.4rem;
      padding: 0.62rem 1.15rem;
      border-radius: 8px;
      border: 1px solid var(--jd-orange, #f97316);
      background: var(--jd-orange, #f97316);
      color: #ffffff;
      font-weight: 600;
      font-size: 0.9rem;
      text-decoration: none;
      cursor: pointer;
    }

    .btn-primary-orange:hover:not(:disabled) {
      filter: brightness(0.95);
    }

    .btn-primary-orange:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.58rem 1rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      font-size: 0.88rem;
      text-decoration: none;
      cursor: pointer;
    }

    .btn-secondary:hover {
      background: #f8fafc;
    }

    .form-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 1.35rem 1.5rem;
      display: flex;
      flex-direction: column;
      gap: 1.5rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }

    .form-section {
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
    }

    .section-title {
      margin: 0;
      font-size: 0.98rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
      padding-bottom: 0.4rem;
      border-bottom: 1px solid #f1f5f9;
    }

    .form-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1rem 1.15rem;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      min-width: 0;
    }

    .field--span-2 {
      grid-column: span 2;
    }

    .label {
      font-size: 0.84rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
    }

    .req {
      color: #dc2626;
      font-weight: 700;
    }

    .opt {
      color: #64748b;
      font-weight: 400;
      font-size: 0.78rem;
    }

    .input,
    .select,
    .textarea {
      width: 100%;
      box-sizing: border-box;
      padding: 0.56rem 0.75rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      color: #0f172a;
      font-size: 0.9rem;
      font-family: inherit;
    }

    .textarea {
      resize: vertical;
      min-height: 64px;
    }

    .input:focus,
    .select:focus,
    .textarea:focus {
      outline: none;
      border-color: var(--jd-navy, #0a2a66);
      box-shadow: 0 0 0 2px rgba(10, 42, 102, 0.12);
    }

    .input--invalid {
      border-color: #dc2626;
      background: #fffafa;
    }

    .field-error {
      font-size: 0.8rem;
      color: #dc2626;
      font-weight: 500;
    }

    .hint-text {
      margin: 0;
      font-size: 0.78rem;
      color: #64748b;
    }

    .alert-banner {
      padding: 0.85rem 1rem;
      border-radius: 8px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #991b1b;
    }

    .alert-banner__title {
      margin: 0;
      font-weight: 600;
      font-size: 0.88rem;
    }

    .alert-banner__list {
      margin: 0.4rem 0 0;
      padding-left: 1.2rem;
      font-size: 0.83rem;
    }

    .form-actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 0.75rem;
      padding-top: 0.85rem;
      border-top: 1px solid #f1f5f9;
      flex-wrap: wrap;
    }

    .state-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 2rem 1.5rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.65rem;
    }

    .state-card--error {
      border-color: #fecaca;
      background: #fffafa;
    }

    .state-title {
      margin: 0;
      font-weight: 700;
      font-size: 1rem;
      color: var(--jd-navy, #0a2a66);
    }

    .state-desc {
      margin: 0;
      max-width: 480px;
      font-size: 0.9rem;
      color: #64748b;
    }

    .state-actions {
      display: flex;
      gap: 0.6rem;
      flex-wrap: wrap;
      justify-content: center;
    }

    .spinner {
      width: 26px;
      height: 26px;
      border: 3px solid #e2e8f0;
      border-top-color: var(--jd-orange, #f97316);
      border-radius: 999px;
      animation: spin 0.75s linear infinite;
    }

    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }

    @media (max-width: 640px) {
      .form-card {
        padding: 1rem;
      }

      .form-grid {
        grid-template-columns: 1fr;
      }

      .field--span-2 {
        grid-column: span 1;
      }

      .form-actions {
        justify-content: stretch;
      }

      .form-actions .btn-secondary,
      .form-actions .btn-primary-orange {
        flex: 1 1 auto;
      }
    }
  `],
})
export class CustomerFormComponent implements OnInit, OnDestroy {
  private readonly customersApi = inject(CustomersApiService);
  protected readonly auth = inject(AuthService);
  private readonly depotService = inject(DepotService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  private readonly destroy$ = new Subject<void>();

  protected readonly typeChoices = CUSTOMER_TYPE_CHOICES;

  protected readonly canManage = computed<boolean>(() =>
    this.auth.hasPermission('customers.manage'),
  );

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);

  private readonly customerId = signal<number | null>(null);
  protected readonly isEditMode = computed<boolean>(() => this.customerId() !== null);
  protected readonly existingCustomer = signal<CustomerItem | null>(null);
  protected readonly existingDepot = computed(() => {
    const c = this.existingCustomer();
    if (!c || c.depot_id === null || c.depot_id === undefined) return null;
    const id = Number(c.depot_id);
    if (!Number.isFinite(id)) return null;
    return this.depots().find((d) => Number(d.id) === id) ?? null;
  });

  protected readonly needsDepot = computed(
    () => !this.isEditMode() && this.showDepotSelector() && this.depotId() === null,
  );

  protected readonly backLink = computed<string | unknown[]>(() => {
    const id = this.customerId();
    return id !== null ? ['/clients', id] : '/clients';
  });

  protected readonly loadingInitial = signal<boolean>(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly submitting = signal<boolean>(false);
  protected readonly globalError = signal<string | null>(null);
  protected readonly serverFieldErrors = signal<Record<string, string[]>>({});
  protected readonly clientFieldErrors = signal<Record<string, string[]>>({});

  protected readonly name = signal<string>('');
  protected readonly customerType = signal<CustomerType>('AUTRE');
  protected readonly contactName = signal<string>('');
  protected readonly phone = signal<string>('');
  protected readonly phoneSecondary = signal<string>('');
  protected readonly city = signal<string>('');
  protected readonly district = signal<string>('');
  protected readonly address = signal<string>('');
  protected readonly notes = signal<string>('');
  protected readonly creditLimitInput = signal<string>('');

  private initialSnapshot: FormSnapshot | null = null;

  protected readonly unmappedFieldErrors = computed<string[]>(() => {
    const knownKeys = new Set<string>([
      'name',
      'customer_type',
      'contact_name',
      'phone',
      'phone_secondary',
      'city',
      'district',
      'address',
      'notes',
      'credit_limit',
      'non_field_errors',
    ]);
    const srv = this.serverFieldErrors();
    const extra: string[] = [];

    for (const key of Object.keys(srv)) {
      if (!knownKeys.has(key) && Array.isArray(srv[key])) {
        for (const msg of srv[key]) {
          extra.push(`${key} : ${msg}`);
        }
      }
    }
    if (Array.isArray(srv['non_field_errors'])) {
      extra.push(...srv['non_field_errors']);
    }
    return extra;
  });

  ngOnInit(): void {
    if (this.showDepotSelector()) {
      this.depotService.list({ page: 1, page_size: 100 }).subscribe({
        next: (res) => this.depots.set(res.results ?? []),
        error: () => this.depots.set([]),
      });
    }

    this.route.queryParamMap.pipe(takeUntil(this.destroy$)).subscribe((params) => {
      const qDepotRaw = params.get('depot');
      const qDepot = qDepotRaw ? Number.parseInt(qDepotRaw, 10) : NaN;
      const nextDepotId = Number.isFinite(qDepot) && qDepot > 0 ? qDepot : null;
      this.depotId.set(nextDepotId);
    });

    const rawId = this.route.snapshot.paramMap.get('id');
    if (rawId) {
      const parsed = Number.parseInt(rawId, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        this.customerId.set(parsed);
        if (this.canManage()) {
          this.loadCustomerForEdit();
        }
      } else {
        this.loadError.set('Identifiant de client invalide.');
      }
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  protected onDepotChange(event: Event): void {
    if (this.isEditMode()) return;
    const select = event.target as HTMLSelectElement;
    const raw = select.value;
    const next = raw ? Number.parseInt(raw, 10) : null;
    const valid = next !== null && Number.isFinite(next) && next > 0 ? next : null;
    this.depotId.set(valid);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { depot: valid },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected loadCustomerForEdit(): void {
    const id = this.customerId();
    if (id === null) return;

    this.loadingInitial.set(true);
    this.loadError.set(null);

    this.customersApi.getById(id, null).subscribe({
      next: (customer: CustomerItem) => {
        this.existingCustomer.set(customer);
        this.applyCustomerToForm(customer);
        this.loadingInitial.set(false);
      },
      error: (err: ApiError) => {
        this.loadError.set(err?.message || 'Impossible de charger les informations du client.');
        this.loadingInitial.set(false);
      },
    });
  }

  private applyCustomerToForm(customer: CustomerItem): void {
    const snap: FormSnapshot = {
      name: customer.name ?? '',
      customer_type: customer.customer_type ?? 'AUTRE',
      contact_name: customer.contact_name ?? '',
      phone: customer.phone ?? '',
      phone_secondary: customer.phone_secondary ?? '',
      city: customer.city ?? '',
      district: customer.district ?? '',
      address: customer.address ?? '',
      notes: customer.notes ?? '',
      credit_limit: customer.credit_limit ?? null,
    };

    this.name.set(snap.name);
    this.customerType.set(snap.customer_type);
    this.contactName.set(snap.contact_name);
    this.phone.set(snap.phone);
    this.phoneSecondary.set(snap.phone_secondary);
    this.city.set(snap.city);
    this.district.set(snap.district);
    this.address.set(snap.address);
    this.notes.set(snap.notes);
    this.creditLimitInput.set(snap.credit_limit !== null ? String(snap.credit_limit) : '');
    this.initialSnapshot = snap;
  }

  protected onFieldInput(field: EditableField, event: Event): void {
    const target = event.target as HTMLInputElement | HTMLTextAreaElement;
    const value = target.value;

    switch (field) {
      case 'name':
        this.name.set(value);
        break;
      case 'contact_name':
        this.contactName.set(value);
        break;
      case 'phone':
        this.phone.set(value);
        break;
      case 'phone_secondary':
        this.phoneSecondary.set(value);
        break;
      case 'city':
        this.city.set(value);
        break;
      case 'district':
        this.district.set(value);
        break;
      case 'address':
        this.address.set(value);
        break;
      case 'notes':
        this.notes.set(value);
        break;
      default:
        break;
    }

    this.clearFieldError(field);
  }

  protected onCreditLimitInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.creditLimitInput.set(target.value);
    this.clearFieldError('credit_limit');
  }

  protected onTypeChange(event: Event): void {
    const target = event.target as HTMLSelectElement;
    this.customerType.set((target.value || 'AUTRE') as CustomerType);
    this.clearFieldError('customer_type');
  }

  protected fieldErrors(field: EditableField): string[] {
    const clientErrs = this.clientFieldErrors()[field] ?? [];
    const srvErrs = this.serverFieldErrors()[field] ?? [];
    return [...clientErrs, ...srvErrs];
  }

  protected hasError(field: EditableField): boolean {
    return this.fieldErrors(field).length > 0;
  }

  private clearFieldError(field: EditableField): void {
    if (this.clientFieldErrors()[field]) {
      this.clientFieldErrors.update((curr) => {
        const next = { ...curr };
        delete next[field];
        return next;
      });
    }
    if (this.serverFieldErrors()[field]) {
      this.serverFieldErrors.update((curr) => {
        const next = { ...curr };
        delete next[field];
        return next;
      });
    }
  }

  private parsedCreditLimit(): number | null | 'INVALID' {
    const raw = this.creditLimitInput().trim();
    if (raw === '') return null;
    if (!/^\d+$/.test(raw)) return 'INVALID';
    const num = Number(raw);
    if (!Number.isSafeInteger(num) || num < 0) return 'INVALID';
    return num;
  }

  private validateClientFields(): boolean {
    const errors: Record<string, string[]> = {};

    const trimmedName = this.name().trim();
    if (!trimmedName) {
      errors['name'] = ['Le nom du client ou de l\'établissement est obligatoire.'];
    } else if (trimmedName.length > 200) {
      errors['name'] = ['Le nom ne doit pas dépasser 200 caractères.'];
    }

    const trimmedPhone = this.phone().trim();
    if (!trimmedPhone) {
      errors['phone'] = ['Le numéro de téléphone est obligatoire.'];
    } else if (!PHONE_REGEX.test(trimmedPhone)) {
      errors['phone'] = ['Format de téléphone invalide. Ex. : +237 6XX XXX XXX.'];
    }

    const trimmedPhoneSec = this.phoneSecondary().trim();
    if (trimmedPhoneSec && !PHONE_REGEX.test(trimmedPhoneSec)) {
      errors['phone_secondary'] = ['Format de téléphone invalide.'];
    }

    const trimmedCity = this.city().trim();
    if (!trimmedCity) {
      errors['city'] = ['La ville est obligatoire.'];
    }

    const credit = this.parsedCreditLimit();
    if (credit === 'INVALID') {
      errors['credit_limit'] = ['La limite de crédit doit être un entier positif ou zéro.'];
    }

    this.clientFieldErrors.set(errors);
    return Object.keys(errors).length === 0;
  }

  private buildCreatePayload(): CustomerCreatePayload {
    const credit = this.parsedCreditLimit();
    const payload: CustomerCreatePayload = {
      name: this.name().trim(),
      customer_type: this.customerType(),
      contact_name: this.contactName().trim(),
      phone: this.phone().trim(),
      phone_secondary: this.phoneSecondary().trim(),
      city: this.city().trim(),
      district: this.district().trim(),
      address: this.address().trim(),
      notes: this.notes().trim(),
    };
    if (credit !== null && credit !== 'INVALID') {
      payload.credit_limit = credit;
    }
    return payload;
  }

  private buildPatchPayload(): CustomerPatchPayload {
    const credit = this.parsedCreditLimit();
    const currentCredit = credit === 'INVALID' ? null : credit;

    const current: FormSnapshot = {
      name: this.name().trim(),
      customer_type: this.customerType(),
      contact_name: this.contactName().trim(),
      phone: this.phone().trim(),
      phone_secondary: this.phoneSecondary().trim(),
      city: this.city().trim(),
      district: this.district().trim(),
      address: this.address().trim(),
      notes: this.notes().trim(),
      credit_limit: currentCredit,
    };

    if (!this.initialSnapshot) {
      const patch: CustomerPatchPayload = {
        name: current.name,
        customer_type: current.customer_type,
        contact_name: current.contact_name,
        phone: current.phone,
        phone_secondary: current.phone_secondary,
        city: current.city,
        district: current.district,
        address: current.address,
        notes: current.notes,
      };
      if (current.credit_limit !== null) {
        patch.credit_limit = current.credit_limit;
      }
      return patch;
    }

    const patch: CustomerPatchPayload = {};
    if (current.name !== this.initialSnapshot.name.trim()) {
      patch.name = current.name;
    }
    if (current.customer_type !== this.initialSnapshot.customer_type) {
      patch.customer_type = current.customer_type;
    }
    if (current.contact_name !== this.initialSnapshot.contact_name.trim()) {
      patch.contact_name = current.contact_name;
    }
    if (current.phone !== this.initialSnapshot.phone.trim()) {
      patch.phone = current.phone;
    }
    if (current.phone_secondary !== this.initialSnapshot.phone_secondary.trim()) {
      patch.phone_secondary = current.phone_secondary;
    }
    if (current.city !== this.initialSnapshot.city.trim()) {
      patch.city = current.city;
    }
    if (current.district !== this.initialSnapshot.district.trim()) {
      patch.district = current.district;
    }
    if (current.address !== this.initialSnapshot.address.trim()) {
      patch.address = current.address;
    }
    if (current.notes !== this.initialSnapshot.notes.trim()) {
      patch.notes = current.notes;
    }
    if (current.credit_limit !== this.initialSnapshot.credit_limit) {
      patch.credit_limit = current.credit_limit;
    }

    return patch;
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    if (!this.canManage() || this.submitting()) return;

    this.globalError.set(null);
    this.serverFieldErrors.set({});

    if (this.needsDepot()) {
      this.globalError.set('Veuillez sélectionner un dépôt avant de créer le client.');
      return;
    }

    if (!this.validateClientFields()) {
      this.globalError.set('Veuillez corriger les champs signalés avant d\'enregistrer.');
      return;
    }

    const editId = this.customerId();
    if (editId !== null) {
      const patchPayload = this.buildPatchPayload();
      if (Object.keys(patchPayload).length === 0) {
        this.toast.info('Aucune modification détectée.');
        void this.router.navigate(['/clients', editId]);
        return;
      }

      this.submitting.set(true);
      this.customersApi.patch(editId, patchPayload).subscribe({
        next: (updated) => {
          this.submitting.set(false);
          this.applyCustomerToForm(updated);
          this.toast.success('Les informations du client ont été mises à jour.');
          void this.router.navigate(['/clients', updated.id]);
        },
        error: (err: ApiError) => {
          this.submitting.set(false);
          this.handleSubmitError(err, 'Erreur lors de la modification du client.');
        },
      });
    } else {
      const createPayload = this.buildCreatePayload();
      this.submitting.set(true);
      this.customersApi.create(createPayload, this.depotId()).subscribe({
        next: (created) => {
          this.submitting.set(false);
          this.toast.success('Le client a bien été créé.');
          void this.router.navigate(['/clients', created.id]);
        },
        error: (err: ApiError) => {
          this.submitting.set(false);
          if (isDepotMissing(err)) {
            this.globalError.set('Veuillez sélectionner un dépôt pour créer le client.');
            return;
          }
          this.handleSubmitError(err, 'Erreur lors de la création du client.');
        },
      });
    }
  }

  private handleSubmitError(err: ApiError, fallbackMessage: string): void {
    if (err?.errors && typeof err.errors === 'object') {
      this.serverFieldErrors.set(err.errors);
    }
    const message = err?.message || fallbackMessage;
    this.globalError.set(message);
    this.toast.error(message);
  }
}