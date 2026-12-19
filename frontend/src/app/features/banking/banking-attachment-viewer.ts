import { Component, OnDestroy, OnInit, inject, input, output, signal } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

import { BankTransaction, BankingApiService } from '../../core/banking/banking.api';
import { ApiError } from '../../core/orders/orders.api';

@Component({
  selector: 'app-banking-attachment-viewer',
  template: `
    <div
      class="jd-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bank-att-modal-title"
      (click)="onBackdropClick($event)"
    >
      <div class="jd-modal-card jd-modal-card--wide">
        <div class="jd-modal-head">
          <div>
            <span class="jd-eyebrow">Justificatif sécurisé</span>
            <h2 id="bank-att-modal-title" class="jd-modal-title">
              Opération {{ transaction().reference }}
            </h2>
          </div>
          <button type="button" class="jd-btn-close" (click)="closeViewer()">
            Fermer
          </button>
        </div>

        @if (loading()) {
          <div class="jd-state-box" role="status" aria-live="polite">
            <div class="jd-spinner" aria-hidden="true"></div>
            <p class="jd-state-title">Chargement du justificatif…</p>
          </div>
        } @else if (errorMsg(); as err) {
          <div class="jd-alert-error" role="alert">{{ err }}</div>
        } @else {
          <div class="jd-att-toolbar">
            <span class="jd-att-mime">
              Type détecté : <strong>{{ mimeType() || 'fichier' }}</strong>
            </span>
            <div class="jd-att-actions">
              @if (blobUrl(); as url) {
                <a
                  [href]="url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="jd-btn-secondary jd-btn-sm"
                >
                  Ouvrir dans un onglet
                </a>
                <a
                  [href]="url"
                  [download]="downloadFileName()"
                  class="jd-btn-primary jd-btn-sm"
                >
                  Télécharger
                </a>
              }
            </div>
          </div>

          @if (kind() === 'image' && blobUrl(); as imgUrl) {
            <div class="jd-preview-frame jd-preview-frame--img">
              <img
                [src]="imgUrl"
                [alt]="'Justificatif de ' + transaction().reference"
                class="jd-preview-img"
              />
            </div>
          } @else if (kind() === 'pdf' && safePdfUrl(); as pdfUrl) {
            <div class="jd-preview-frame jd-preview-frame--pdf">
              <iframe
                [src]="pdfUrl"
                title="Aperçu du justificatif PDF"
                class="jd-preview-pdf"
              ></iframe>
            </div>
          } @else {
            <div class="jd-preview-fallback">
              <p class="jd-state-title">Aperçu non disponible pour ce format</p>
              <p class="jd-state-desc">
                Utilisez les boutons « Ouvrir dans un onglet » ou « Télécharger » ci-dessus.
              </p>
            </div>
          }
        }
      </div>
    </div>
  `,
  styles: [`
    .jd-modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(10, 42, 102, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      z-index: 60;
    }

    .jd-modal-card {
      width: 100%;
      max-width: 560px;
      max-height: 90vh;
      overflow-y: auto;
      background: #ffffff;
      border-radius: 12px;
      border: 1px solid #cbd5e1;
      border-top: 3px solid #0a2a66;
      padding: 1.2rem 1.35rem;
      display: flex;
      flex-direction: column;
      gap: 0.95rem;
      box-shadow: 0 12px 32px rgba(10, 42, 102, 0.18);
    }

    .jd-modal-card--wide {
      max-width: 820px;
    }

    .jd-modal-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.75rem;
    }

    .jd-eyebrow {
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #1d4ed8;
    }

    .jd-modal-title {
      margin: 0.15rem 0 0;
      font-size: 1.08rem;
      font-weight: 700;
      color: #0a2a66;
    }

    .jd-btn-close {
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #0a2a66;
      border-radius: 8px;
      padding: 0.35rem 0.7rem;
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
    }

    .jd-att-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      padding: 0.6rem 0.8rem;
      border-radius: 8px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
    }

    .jd-att-mime {
      font-size: 0.82rem;
      color: #334155;
    }

    .jd-att-actions {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      flex-wrap: wrap;
    }

    .jd-btn-primary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.5rem 0.9rem;
      border-radius: 8px;
      border: 1px solid #ea580c;
      background: #ea580c;
      color: #ffffff;
      font-weight: 700;
      font-size: 0.82rem;
      text-decoration: none;
      cursor: pointer;
    }

    .jd-btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.5rem 0.85rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #0a2a66;
      font-weight: 600;
      font-size: 0.82rem;
      text-decoration: none;
      cursor: pointer;
    }

    .jd-btn-sm {
      padding: 0.38rem 0.75rem;
      font-size: 0.8rem;
    }

    .jd-preview-frame {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      background: #f8fafc;
      overflow: hidden;
    }

    .jd-preview-frame--img {
      padding: 0.75rem;
      display: flex;
      justify-content: center;
      align-items: center;
      max-height: 62vh;
      overflow: auto;
    }

    .jd-preview-img {
      max-width: 100%;
      max-height: 58vh;
      object-fit: contain;
      border-radius: 6px;
    }

    .jd-preview-frame--pdf {
      height: 62vh;
    }

    .jd-preview-pdf {
      width: 100%;
      height: 100%;
      border: 0;
    }

    .jd-preview-fallback,
    .jd-state-box {
      padding: 1.8rem 1rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.5rem;
    }

    .jd-state-title {
      margin: 0;
      font-weight: 700;
      color: #0a2a66;
      font-size: 0.95rem;
    }

    .jd-state-desc {
      margin: 0;
      color: #64748b;
      font-size: 0.85rem;
    }

    .jd-alert-error {
      padding: 0.75rem 0.9rem;
      border-radius: 8px;
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #991b1b;
      font-size: 0.85rem;
      font-weight: 600;
    }

    .jd-spinner {
      width: 24px;
      height: 24px;
      border: 3px solid #e2e8f0;
      border-top-color: #ea580c;
      border-radius: 999px;
      animation: jd-spin 0.75s linear infinite;
    }

    @keyframes jd-spin {
      to {
        transform: rotate(360deg);
      }
    }
  `],
})
export class BankingAttachmentViewerComponent implements OnInit, OnDestroy {
  private readonly bankingApi = inject(BankingApiService);
  private readonly sanitizer = inject(DomSanitizer);

  readonly transaction = input.required<BankTransaction>();
  readonly depotId = input<number | null>(null);
  readonly closed = output<void>();

  protected readonly loading = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);
  protected readonly blobUrl = signal<string | null>(null);
  protected readonly safePdfUrl = signal<SafeResourceUrl | null>(null);
  protected readonly mimeType = signal<string>('');
  protected readonly kind = signal<'image' | 'pdf' | 'other'>('other');
  protected readonly downloadFileName = signal<string>('justificatif');

  private activeObjectUrl: string | null = null;

  ngOnInit(): void {
    this.loadAttachment();
  }

  ngOnDestroy(): void {
    this.revokeObjectUrl();
  }

  private revokeObjectUrl(): void {
    if (this.activeObjectUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) {
      URL.revokeObjectURL(this.activeObjectUrl);
    }
    this.activeObjectUrl = null;
    this.blobUrl.set(null);
    this.safePdfUrl.set(null);
  }

  private loadAttachment(): void {
    this.revokeObjectUrl();
    this.loading.set(true);
    this.errorMsg.set(null);

    const tx = this.transaction();
    this.bankingApi.fetchAttachmentBlob(tx.id, this.depotId()).subscribe({
      next: (blob) => {
        this.loading.set(false);
        if (!blob || blob.size === 0) {
          this.errorMsg.set('Le justificatif reçu est vide.');
          return;
        }

        const detectedMime = (blob.type || '').toLowerCase();
        this.mimeType.set(blob.type || 'application/octet-stream');

        let ext = 'bin';
        if (detectedMime === 'application/pdf') {
          this.kind.set('pdf');
          ext = 'pdf';
        } else if (detectedMime === 'image/png') {
          this.kind.set('image');
          ext = 'png';
        } else if (detectedMime === 'image/jpeg' || detectedMime === 'image/jpg') {
          this.kind.set('image');
          ext = 'jpg';
        } else {
          this.kind.set('other');
        }

        this.downloadFileName.set(`${tx.reference || 'justificatif'}.${ext}`);

        if (typeof URL !== 'undefined' && URL.createObjectURL) {
          const url = URL.createObjectURL(blob);
          this.activeObjectUrl = url;
          this.blobUrl.set(url);
          if (this.kind() === 'pdf') {
            this.safePdfUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(url));
          }
        }
      },
      error: (err: ApiError) => {
        this.loading.set(false);
        const errs = err?.errors ?? {};
        if (errs['depot']?.length || errs['depot_id']?.length) {
          this.errorMsg.set(
            'Veuillez sélectionner un dépôt pour accéder à ce justificatif.',
          );
          return;
        }
        this.errorMsg.set(
          err?.message || 'Impossible de charger le justificatif.',
        );
      },
    });
  }

  protected onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.closeViewer();
    }
  }

  protected closeViewer(): void {
    this.revokeObjectUrl();
    this.closed.emit();
  }
}
