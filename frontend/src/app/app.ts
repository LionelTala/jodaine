import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { ToastContainerComponent } from './core/toast/toast';
import { AuthService } from './core/auth/auth.service';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, ToastContainerComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
  styles: [`
    .boot-overlay {
      position: fixed;
      inset: 0;
      z-index: 9998;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1.5rem;
      background: #F4F7FC;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #1F2A44;
    }

    .boot-card {
      max-width: 28rem;
      width: 100%;
      background: #FFFFFF;
      border: 1px solid #E3E8F0;
      border-radius: 14px;
      padding: 2rem 1.75rem;
      box-shadow: 0 20px 44px -14px rgba(10, 42, 102, 0.18);
      text-align: center;
    }

    .boot-title {
      margin: 0 0 0.5rem;
      font-size: 1.15rem;
      font-weight: 700;
      color: #0A2A66;
    }

    .boot-message {
      margin: 0;
      font-size: 0.95rem;
      line-height: 1.5;
      color: #5B6B82;
    }

    .boot-actions {
      margin-top: 1.25rem;
      display: flex;
      justify-content: center;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .boot-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 8px;
      font-weight: 600;
      font-size: 0.9rem;
      padding: 0.55rem 1.1rem;
      cursor: pointer;
      border: 1px solid transparent;
    }

    .boot-btn--primary {
      background: #0B4A94;
      color: #FFFFFF;
    }

    .boot-btn--primary:hover {
      background: #0A2A66;
    }

    .boot-spinner {
      display: inline-block;
      width: 1.5rem;
      height: 1.5rem;
      border: 3px solid #E3E8F0;
      border-top-color: #0B4A94;
      border-radius: 50%;
      animation: bootSpin 0.8s linear infinite;
      margin-bottom: 0.85rem;
    }

    @keyframes bootSpin {
      to { transform: rotate(360deg); }
    }

    @media (prefers-reduced-motion: reduce) {
      .boot-spinner { animation: none; }
    }
  `],
})
export class App {
  private readonly auth = inject(AuthService);

  protected readonly status = this.auth.status;
  protected readonly isUnknown = this.auth.isUnknown;
  protected readonly isUnreachable = this.auth.isUnreachable;

  protected readonly showOverlay = computed(() => {
    const s = this.status();
    return s === 'unknown' || s === 'unreachable';
  });

  protected readonly title = computed(() =>
    this.isUnreachable()
      ? 'Le serveur met du temps à répondre'
      : 'Connexion au serveur…',
  );

  protected readonly message = computed(() =>
    this.isUnreachable()
      ? 'Nous réessayons automatiquement. Vous pouvez aussi relancer manuellement.'
      : 'Vérification de votre session en cours.',
  );

  protected retry(): void {
    this.auth.retryBootstrap();
  }
}