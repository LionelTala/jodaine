import {
  ChangeDetectionStrategy,
  Component,
  Injectable,
  OnDestroy,
  computed,
  inject,
  signal,
} from '@angular/core';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: number;
  type: ToastType;
  message: string;
  durationMs: number;
  paused: boolean;
}

const TOAST_DURATIONS: Record<ToastType, number> = {
  success: 4000,
  error: 8000,
  warning: 6000,
  info: 5000,
};

const MAX_VISIBLE_TOASTS = 4;

@Injectable({ providedIn: 'root' })
export class ToastService implements OnDestroy {
  private readonly _toasts = signal<ToastItem[]>([]);
  private nextId = 1;
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly remainingMs = new Map<number, number>();
  private readonly startedAt = new Map<number, number>();

  readonly toasts = computed(() => this._toasts().slice(0, MAX_VISIBLE_TOASTS));

  show(type: ToastType, message: string): void {
    const trimmed = message.trim();
    if (!trimmed) {
      return;
    }

    const duplicate = this._toasts().some((t) => t.message === trimmed);
    if (duplicate) {
      return;
    }

    const id = this.nextId++;
    const durationMs = TOAST_DURATIONS[type];
    const item: ToastItem = {
      id,
      type,
      message: trimmed,
      durationMs,
      paused: false,
    };

    this._toasts.update((current) => [item, ...current]);
    this.scheduleDismiss(id, durationMs);
  }

  success(message: string): void {
    this.show('success', message);
  }

  error(message: string): void {
    this.show('error', message);
  }

  warning(message: string): void {
    this.show('warning', message);
  }

  info(message: string): void {
    this.show('info', message);
  }

  dismiss(id: number): void {
    this.clearTimer(id);
    this.remainingMs.delete(id);
    this.startedAt.delete(id);
    this._toasts.update((current) => current.filter((item) => item.id !== id));
  }

  clear(): void {
    for (const id of [...this.timers.keys()]) {
      this.clearTimer(id);
    }
    this.remainingMs.clear();
    this.startedAt.clear();
    this._toasts.set([]);
  }

  pause(id: number): void {
    const item = this._toasts().find((t) => t.id === id);
    if (!item || item.paused) {
      return;
    }

    const start = this.startedAt.get(id);
    const prevRem = this.remainingMs.get(id) ?? item.durationMs;
    const elapsed = start !== undefined ? Math.max(0, Date.now() - start) : 0;
    const nextRem = Math.max(0, prevRem - elapsed);

    this.clearTimer(id);
    this.remainingMs.set(id, nextRem);
    this.startedAt.delete(id);

    this._toasts.update((current) =>
      current.map((t) => (t.id === id ? { ...t, paused: true } : t)),
    );
  }

  resume(id: number): void {
    const item = this._toasts().find((t) => t.id === id);
    if (!item || !item.paused) {
      return;
    }

    const rem = this.remainingMs.get(id) ?? item.durationMs;
    this._toasts.update((current) =>
      current.map((t) => (t.id === id ? { ...t, paused: false } : t)),
    );
    this.scheduleDismiss(id, rem);
  }

  ngOnDestroy(): void {
    this.clear();
  }

  private scheduleDismiss(id: number, delayMs: number): void {
    this.clearTimer(id);
    this.remainingMs.set(id, delayMs);
    this.startedAt.set(id, Date.now());

    const timer = setTimeout(() => {
      this.dismiss(id);
    }, delayMs);

    this.timers.set(id, timer);
  }

  private clearTimer(id: number): void {
    const timer = this.timers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
  }
}

@Component({
  selector: 'app-toast-container',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ja-toast-viewport" aria-label="Notifications">
      @for (toast of toastService.toasts(); track toast.id) {
        <div
          class="ja-toast"
          [class]="'ja-toast ja-toast--' + toast.type"
          [attr.role]="toast.type === 'error' ? 'alert' : 'status'"
          [attr.aria-live]="toast.type === 'error' ? 'assertive' : 'polite'"
          (mouseenter)="toastService.pause(toast.id)"
          (mouseleave)="toastService.resume(toast.id)"
        >
          <span class="ja-toast__icon" aria-hidden="true">
            @switch (toast.type) {
              @case ('success') {
                <svg viewBox="0 0 20 20" fill="none">
                  <path d="M16.5 5.5L7.75 14.25L3.5 10" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              }
              @case ('error') {
                <svg viewBox="0 0 20 20" fill="none">
                  <circle cx="10" cy="10" r="7.5" stroke="currentColor" stroke-width="2" />
                  <path d="M10 6.2V10.5M10 13.8H10.01" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
                </svg>
              }
              @case ('warning') {
                <svg viewBox="0 0 20 20" fill="none">
                  <path d="M10 3.2L17.8 16.5H2.2L10 3.2Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
                  <path d="M10 7.8V11.2M10 14H10.01" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
                </svg>
              }
              @default {
                <svg viewBox="0 0 20 20" fill="none">
                  <circle cx="10" cy="10" r="7.5" stroke="currentColor" stroke-width="2" />
                  <path d="M10 9.2V14M10 6.3H10.01" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
                </svg>
              }
            }
          </span>
          <p class="ja-toast__message">{{ toast.message }}</p>
          <button
            type="button"
            class="ja-toast__close"
            aria-label="Fermer la notification"
            (click)="toastService.dismiss(toast.id)"
          >
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4 4L12 12M12 4L4 12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
            </svg>
          </button>
        </div>
      }
    </div>
  `,
  styles: [`
    .ja-toast-viewport {
      position: fixed;
      top: 1rem;
      left: 50%;
      transform: translateX(-50%);
      z-index: 9999;
      display: flex;
      flex-direction: column;
      gap: 0.625rem;
      width: min(calc(100vw - 2rem), 26rem);
      pointer-events: none;
    }

    @media (min-width: 900px) {
      .ja-toast-viewport {
        left: auto;
        right: 1.5rem;
        transform: none;
        width: 25rem;
      }
    }

    .ja-toast {
      pointer-events: auto;
      display: flex;
      align-items: flex-start;
      gap: 0.75rem;
      padding: 0.875rem 1rem;
      border-radius: 0.75rem;
      background: #ffffff;
      color: #0f172a;
      box-shadow: 0 10px 25px -5px rgba(10, 42, 102, 0.16), 0 4px 10px -2px rgba(15, 23, 42, 0.08);
      border-left: 4px solid #0b4a94;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 0.875rem;
      line-height: 1.4;
      animation: jaToastIn 0.2s ease-out;
    }

    .ja-toast--success {
      border-left-color: #15803d;
    }

    .ja-toast--success .ja-toast__icon {
      color: #15803d;
    }

    .ja-toast--error {
      border-left-color: #b91c1c;
    }

    .ja-toast--error .ja-toast__icon {
      color: #b91c1c;
    }

    .ja-toast--warning {
      border-left-color: #f7941d;
    }

    .ja-toast--warning .ja-toast__icon {
      color: #d97706;
    }

    .ja-toast--info {
      border-left-color: #0b4a94;
    }

    .ja-toast--info .ja-toast__icon {
      color: #0b4a94;
    }

    .ja-toast__icon {
      flex-shrink: 0;
      width: 1.25rem;
      height: 1.25rem;
      margin-top: 0.05rem;
    }

    .ja-toast__icon svg {
      width: 100%;
      height: 100%;
      display: block;
    }

    .ja-toast__message {
      flex: 1;
      margin: 0;
      word-break: break-word;
    }

    .ja-toast__close {
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 1.5rem;
      height: 1.5rem;
      margin: -0.125rem -0.25rem -0.125rem 0;
      padding: 0;
      border: 0;
      border-radius: 0.375rem;
      background: transparent;
      color: #64748b;
      cursor: pointer;
    }

    .ja-toast__close:hover,
    .ja-toast__close:focus-visible {
      background: #f1f5f9;
      color: #0f172a;
      outline: 2px solid #0b4a94;
      outline-offset: 1px;
    }

    .ja-toast__close svg {
      width: 0.9rem;
      height: 0.9rem;
    }

    @keyframes jaToastIn {
      from {
        opacity: 0;
        transform: translateY(-0.5rem);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .ja-toast {
        animation: none;
      }
    }
  `],
})
export class ToastContainerComponent {
  protected readonly toastService = inject(ToastService);
}