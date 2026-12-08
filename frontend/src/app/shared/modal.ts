import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  effect,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';

let modalSequence = 0;

@Component({
  selector: 'app-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (open()) {
      <div
        class="modal-backdrop"
        (click)="onBackdropClick($event)"
      >
        <div
          #dialogEl
          class="modal-dialog"
          role="dialog"
          aria-modal="true"
          [attr.aria-labelledby]="titleId"
          tabindex="-1"
          (click)="$event.stopPropagation()"
        >
          <div class="modal-header">
            <h2 [id]="titleId" class="modal-title">{{ title() }}</h2>
            <button
              type="button"
              class="modal-close"
              aria-label="Fermer la fenêtre"
              (click)="requestClose()"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M18 6L6 18" />
                <path d="M6 6L18 18" />
              </svg>
            </button>
          </div>

          <div class="modal-body">
            <ng-content />
          </div>

          <div class="modal-footer">
            <ng-content select="[footer]" />
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 600;
      background: rgba(10, 42, 102, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
    }

    .modal-dialog {
      width: 100%;
      max-width: 30rem;
      max-height: calc(100dvh - 2rem);
      overflow-y: auto;
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      box-shadow: 0 20px 44px -14px rgba(10, 42, 102, 0.25);
      padding: 1.35rem 1.5rem;
      color: var(--jd-text, #1f2a44);
    }

    .modal-dialog:focus {
      outline: none;
    }

    .modal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      margin-bottom: 1rem;
    }

    .modal-title {
      margin: 0;
      font-size: 1.15rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .modal-close {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 2rem;
      height: 2rem;
      border: 1px solid transparent;
      border-radius: 8px;
      background: transparent;
      color: var(--jd-muted, #5b6b82);
      cursor: pointer;
      flex-shrink: 0;
    }

    .modal-close svg {
      width: 20px;
      height: 20px;
    }

    .modal-close:hover,
    .modal-close:focus-visible {
      background: var(--jd-bg, #f4f7fc);
      color: var(--jd-navy, #0a2a66);
      outline: 2px solid var(--jd-orange, #f7941d);
      outline-offset: 1px;
    }

    .modal-body {
      font-size: 0.925rem;
      line-height: 1.5;
    }

    .modal-footer {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 0.65rem;
      margin-top: 1.35rem;
      flex-wrap: wrap;
    }

    .modal-footer:empty {
      display: none;
    }

    @media (max-width: 639px) {
      .modal-backdrop {
        align-items: flex-end;
        padding: 0;
      }

      .modal-dialog {
        max-width: 100%;
        border-radius: 16px 16px 0 0;
        max-height: 90dvh;
        padding: 1.25rem 1.15rem;
      }

      .modal-footer {
        flex-direction: column-reverse;
        align-items: stretch;
      }
    }
  `],
})
export class ModalComponent implements AfterViewInit, OnDestroy {
  private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly dialogRef = viewChild<ElementRef<HTMLElement>>('dialogEl');

  readonly open = input<boolean>(false);
  readonly title = input.required<string>();
  readonly closeOnBackdrop = input<boolean>(true);
  readonly closed = output<void>();

  protected readonly titleId = `jd-modal-title-${++modalSequence}`;
  private previouslyFocused: HTMLElement | null = null;
  private wasOpen = false;

  constructor() {
    effect(() => {
      const isOpen = this.open();
      if (isOpen && !this.wasOpen) {
        this.wasOpen = true;
        this.capturePreviousFocus();
        queueMicrotask(() => this.focusInitialElement());
      } else if (!isOpen && this.wasOpen) {
        this.wasOpen = false;
        this.restoreFocus();
      }
    });
  }

  ngAfterViewInit(): void {
    if (this.open()) {
      this.capturePreviousFocus();
      queueMicrotask(() => this.focusInitialElement());
    }
  }

  ngOnDestroy(): void {
    this.restoreFocus();
  }

  @HostListener('document:keydown', ['$event'])
  protected onDocumentKeydown(event: KeyboardEvent): void {
    if (!this.open()) {
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      this.requestClose();
      return;
    }

    if (event.key === 'Tab') {
      const focusables = this.getFocusableElements();
      if (focusables.length === 0) {
        event.preventDefault();
        this.dialogRef()?.nativeElement.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (event.shiftKey) {
        if (!active || active === first || !this.dialogRef()?.nativeElement.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !this.dialogRef()?.nativeElement.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  protected onBackdropClick(_event: MouseEvent): void {
    if (this.closeOnBackdrop()) {
      this.requestClose();
    }
  }

  protected requestClose(): void {
    this.closed.emit();
  }

  private capturePreviousFocus(): void {
    if (typeof document === 'undefined') {
      return;
    }
    const active = document.activeElement as HTMLElement | null;
    if (active && !this.hostRef.nativeElement.contains(active)) {
      this.previouslyFocused = active;
    }
  }

  private focusInitialElement(): void {
    const focusables = this.getFocusableElements();
    if (focusables.length > 0) {
      focusables[0].focus();
    } else {
      this.dialogRef()?.nativeElement.focus();
    }
  }

  private restoreFocus(): void {
    const target = this.previouslyFocused;
    this.previouslyFocused = null;
    if (target && typeof target.focus === 'function' && document.contains(target)) {
      queueMicrotask(() => target.focus());
    }
  }

  private getFocusableElements(): HTMLElement[] {
    const container = this.dialogRef()?.nativeElement;
    if (!container) {
      return [];
    }
    const selector =
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
      (el) => el.offsetParent !== null || el === document.activeElement,
    );
  }
}