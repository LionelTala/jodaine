import { Component, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { Depot } from '../../core/models/depot.model';
import { DepotOperationError, DepotService } from '../../core/services/depot.service';
import { ToastService } from '../../core/toast/toast';

@Component({
  selector: 'app-depot-form',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div [class.form-page]="!modalMode">
      @if (!modalMode) {
        <div class="form-header">
          <h1>{{ isEditMode() ? 'Modifier le dépôt' : 'Nouveau dépôt' }}</h1>
          <a routerLink="/depots" class="back-link">Retour à la liste</a>
        </div>
      }

      @if (loadingDepot()) {
        <div class="form-card" role="status">Chargement du dépôt…</div>
      } @else if (loadError(); as lerr) {
        <div class="form-card form-card--error" role="alert">{{ lerr }}</div>
      } @else {
        <form class="form-card" [formGroup]="form" (ngSubmit)="onSubmit()" novalidate>
          <div class="field-group">
            <label for="depot_code">Code (2–20 caractères, unique)</label>
            <input
              id="depot_code"
              type="text"
              formControlName="code"
              placeholder="Ex: DLA-AKWA"
              maxlength="20"
            />
            @if (fieldError('code'); as err) {
              <p class="field-error" role="alert">{{ err }}</p>
            }
          </div>

          <div class="field-group">
            <label for="depot_name">Nom</label>
            <input
              id="depot_name"
              type="text"
              formControlName="name"
              placeholder="Ex: Dépôt Akwa Principal"
            />
            @if (fieldError('name'); as err) {
              <p class="field-error" role="alert">{{ err }}</p>
            }
          </div>

          <div class="field-group">
            <label for="depot_address">Adresse (optionnel)</label>
            <textarea
              id="depot_address"
              rows="3"
              formControlName="address"
              placeholder="Quartier, rue, repère…"
            ></textarea>
            @if (fieldError('address'); as err) {
              <p class="field-error" role="alert">{{ err }}</p>
            }
          </div>

          <div class="form-actions">
            <button type="submit" class="btn-primary" [disabled]="submitting()">
              {{ submitting() ? 'Enregistrement…' : 'Enregistrer' }}
            </button>
            @if (modalMode) {
              <button type="button" class="btn-secondary" [disabled]="submitting()" (click)="cancel.emit()">
                Annuler
              </button>
            } @else {
              <a routerLink="/depots" class="btn-cancel">Annuler</a>
            }
          </div>
        </form>
      }
    </div>
  `,
  styles: [`
    .form-page {
      max-width: 38rem;
      margin: 0 auto;
    }

    .form-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      margin-bottom: 1.25rem;
      flex-wrap: wrap;
    }

    .form-header h1 {
      margin: 0;
      font-size: 1.45rem;
      font-weight: 800;
      color: var(--jd-navy);
    }

    .back-link {
      color: var(--jd-blue-light);
      text-decoration: none;
      font-size: 0.88rem;
      font-weight: 600;
    }

    .form-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1.5rem;
      box-shadow: 0 10px 26px -12px rgba(10, 42, 102, 0.12);
    }

    .form-card--error {
      color: var(--jd-danger);
    }

    .field-group {
      margin-bottom: 1.05rem;
    }

    .field-group label {
      display: block;
      font-size: 0.85rem;
      font-weight: 600;
      margin-bottom: 0.35rem;
      color: var(--jd-text);
    }

    .field-group input,
    .field-group textarea {
      width: 100%;
      box-sizing: border-box;
      border: 1px solid var(--jd-border);
      border-radius: 0.55rem;
      background: #f8fafd;
      color: var(--jd-text);
      padding: 0.6rem 0.75rem;
      font-size: 0.9rem;
      font-family: inherit;
    }

    .field-error {
      margin: 0.3rem 0 0;
      font-size: 0.8rem;
      color: var(--jd-danger);
    }

    .form-actions {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      margin-top: 1.2rem;
    }

    .btn-primary {
      border: 0;
      border-radius: 0.55rem;
      background: var(--jd-blue);
      color: #ffffff;
      font-weight: 700;
      padding: 0.6rem 1.05rem;
      cursor: pointer;
    }

    .btn-primary:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    .btn-secondary {
      border: 1px solid var(--jd-border);
      border-radius: 0.55rem;
      background: var(--jd-card);
      color: var(--jd-text);
      font-weight: 600;
      padding: 0.58rem 0.95rem;
      cursor: pointer;
    }

    .btn-cancel {
      color: var(--jd-muted);
      text-decoration: none;
      font-size: 0.88rem;
      font-weight: 600;
    }
  `],
})
export class DepotFormComponent implements OnInit, OnChanges {
  @Input() depot: Depot | null = null;
  @Input() modalMode = false;

  @Output() readonly saved = new EventEmitter<Depot>();
  @Output() readonly cancel = new EventEmitter<void>();

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly depotService = inject(DepotService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  protected readonly isEditMode = signal(false);
  protected readonly loadingDepot = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly submitting = signal(false);
  protected readonly serverErrors = signal<Record<string, string>>({});

  private routeDepotId: number | null = null;

  protected readonly form = this.fb.group({
    code: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(20)]],
    name: ['', [Validators.required]],
    address: [''],
  });

  ngOnInit(): void {
    if (this.modalMode) {
      this.syncFromInputDepot();
      return;
    }

    const idParam = this.route.snapshot.paramMap.get('id');
    if (idParam) {
      const parsed = Number.parseInt(idParam, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        this.isEditMode.set(true);
        this.routeDepotId = parsed;
        this.loadDepotForEdit(parsed);
      } else {
        this.loadError.set('Identifiant de dépôt invalide.');
      }
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (this.modalMode && changes['depot']) {
      this.syncFromInputDepot();
    }
  }

  private syncFromInputDepot(): void {
    this.serverErrors.set({});
    this.loadError.set(null);
    if (this.depot) {
      this.isEditMode.set(true);
      this.form.reset({
        code: this.depot.code,
        name: this.depot.name,
        address: this.depot.address ?? '',
      });
    } else {
      this.isEditMode.set(false);
      this.form.reset({
        code: '',
        name: '',
        address: '',
      });
    }
  }

  private loadDepotForEdit(id: number): void {
    this.loadingDepot.set(true);
    this.loadError.set(null);
    this.depotService.get(id).subscribe({
      next: (d) => {
        this.depot = d;
        this.form.reset({
          code: d.code,
          name: d.name,
          address: d.address ?? '',
        });
        this.loadingDepot.set(false);
      },
      error: (err: DepotOperationError) => {
        this.loadingDepot.set(false);
        this.loadError.set(err.message);
      },
    });
  }

  protected fieldError(field: 'code' | 'name' | 'address'): string | null {
    const srv = this.serverErrors()[field];
    if (srv) {
      return srv;
    }
    const ctrl = this.form.controls[field];
    if (ctrl.touched && ctrl.hasError('required')) {
      if (field === 'code') {
        return 'Le code est obligatoire.';
      }
      if (field === 'name') {
        return 'Le nom est obligatoire.';
      }
    }
    if (field === 'code' && ctrl.touched && (ctrl.hasError('minlength') || ctrl.hasError('maxlength'))) {
      return 'Le code doit contenir entre 2 et 20 caractères.';
    }
    return null;
  }

  protected onSubmit(): void {
    if (this.submitting()) {
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.serverErrors.set({});
    this.submitting.set(true);
    const raw = this.form.getRawValue();
    const editingId = this.depot?.id ?? this.routeDepotId;

    const req$ =
      this.isEditMode() && editingId !== null
        ? this.depotService.update(editingId, raw)
        : this.depotService.create(raw);

    req$.subscribe({
      next: (res) => {
        this.submitting.set(false);
        this.toast.success(this.isEditMode() ? 'Dépôt mis à jour.' : 'Dépôt créé.');
        if (this.modalMode) {
          this.saved.emit(res);
        } else {
          void this.router.navigateByUrl('/depots');
        }
      },
      error: (err: DepotOperationError) => {
        this.submitting.set(false);
        if (err.errors) {
          const map: Record<string, string> = {};
          for (const [k, list] of Object.entries(err.errors)) {
            if (list.length > 0) {
              map[k] = list[0];
            }
          }
          this.serverErrors.set(map);
        }
        this.toast.error(err.message);
      },
    });
  }
}