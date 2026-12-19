import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Subject, Subscription, debounceTime, switchMap } from 'rxjs';

import { StockApiService, StockLevelItem } from '../../core/stock/stock.api';

@Component({
  selector: 'app-product-picker',
  template: `
    <div class="picker-root">
      @if (selected(); as current) {
        <div class="selected-card">
          <div class="selected-info">
            <div class="selected-name">{{ current.product.name }}</div>
            <div class="selected-meta">{{ itemMeta(current) }}</div>
            <div class="selected-stock">
              Stock actuel : <strong>{{ current.stock.label || '—' }}</strong>
            </div>
          </div>
          <button
            type="button"
            class="btn-change"
            [disabled]="disabled()"
            (click)="changeProduct()"
          >
            Changer
          </button>
        </div>
      } @else {
        <div class="search-box">
          <input
            #searchInput
            [id]="inputId()"
            type="text"
            class="picker-input"
            role="combobox"
            [attr.aria-expanded]="dropdownOpen()"
            [attr.aria-autocomplete]="'list'"
            [attr.aria-activedescendant]="activeOptionId()"
            [placeholder]="placeholder()"
            [disabled]="disabled()"
            [value]="queryText()"
            (focus)="onInputFocus()"
            (input)="onQueryInput($event)"
            (keydown)="onKeyDown($event)"
          />

          @if (dropdownOpen()) {
            <div class="dropdown-panel" role="listbox">
              @if (searching()) {
                <div class="dropdown-status">Recherche en cours...</div>
              } @else if (options().length === 0) {
                <div class="dropdown-status">Aucun produit trouvé.</div>
              } @else {
                @for (item of options(); track item.product.id; let idx = $index) {
                  <button
                    type="button"
                    role="option"
                    [id]="optionDomId(idx)"
                    class="option-item"
                    [class.active]="idx === activeIndex()"
                    [attr.aria-selected]="idx === activeIndex()"
                    (mousedown)="selectOption(item, $event)"
                  >
                    <div class="option-main">
                      <span class="option-name">{{ item.product.name }}</span>
                      <span class="option-meta">{{ itemMeta(item) }}</span>
                    </div>
                    <span class="option-stock">{{ item.stock.label || '—' }}</span>
                  </button>
                }
              }
            </div>
          }
        </div>
      }
    </div>
  `,
  styles: [`
    .picker-root {
      position: relative;
      width: 100%;
    }

    .picker-input {
      width: 100%;
      box-sizing: border-box;
      padding: 0.55rem 0.7rem;
      border: 1px solid var(--jd-border, #cbd5e1);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text, #1f2a44);
      font-size: 0.88rem;
    }

    .dropdown-panel {
      position: absolute;
      z-index: 30;
      top: calc(100% + 4px);
      left: 0;
      right: 0;
      max-height: 260px;
      overflow-y: auto;
      background: #ffffff;
      border: 1px solid var(--jd-border, #cbd5e1);
      border-radius: 10px;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
    }

    .dropdown-status {
      padding: 0.7rem 0.85rem;
      font-size: 0.84rem;
      color: var(--jd-muted, #5b6b82);
    }

    .option-item {
      width: 100%;
      border: none;
      border-bottom: 1px solid var(--jd-border, #eef2f7);
      background: #ffffff;
      padding: 0.65rem 0.85rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      text-align: left;
      cursor: pointer;
    }

    .option-item:last-child {
      border-bottom: none;
    }

    .option-item:hover,
    .option-item.active {
      background: var(--jd-bg, #f4f7fc);
    }

    .option-main {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
    }

    .option-name {
      font-weight: 700;
      font-size: 0.88rem;
      color: var(--jd-text, #1f2a44);
    }

    .option-meta {
      font-size: 0.78rem;
      color: var(--jd-muted, #5b6b82);
    }

    .option-stock {
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
      white-space: nowrap;
    }

    .selected-card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.65rem 0.85rem;
      border: 1px solid var(--jd-border, #cbd5e1);
      border-radius: 10px;
      background: var(--jd-bg, #f4f7fc);
    }

    .selected-info {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
    }

    .selected-name {
      font-weight: 700;
      font-size: 0.9rem;
      color: var(--jd-text, #1f2a44);
    }

    .selected-meta {
      font-size: 0.78rem;
      color: var(--jd-muted, #5b6b82);
    }

    .selected-stock {
      font-size: 0.82rem;
      color: var(--jd-text, #1f2a44);
    }

    .btn-change {
      padding: 0.4rem 0.75rem;
      border-radius: 7px;
      border: 1px solid var(--jd-border, #cbd5e1);
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
    }
  `],
})
export class ProductPickerComponent implements OnInit, OnDestroy {
  private readonly stockApi = inject(StockApiService);
  private readonly searchInputEl = viewChild<ElementRef<HTMLInputElement>>('searchInput');

  readonly inputId = input<string>('product-picker-input');
  readonly placeholder = input<string>('Rechercher un produit par nom, référence ou marque...');
  readonly disabled = input<boolean>(false);
  readonly selected = input<StockLevelItem | null>(null);
  /**
   * Multi-depot : passe au backend via ?depot=<id>.
   *  - ADMIN : fourni par le parent (extrait de ?depot= de l'URL de l'ecran)
   *  - EMPLOYEE : undefined -> le backend force user.depot
   */
  readonly depotId = input<number | null | undefined>(undefined);

  readonly selectedChange = output<StockLevelItem | null>();

  protected readonly queryText = signal<string>('');
  protected readonly options = signal<StockLevelItem[]>([]);
  protected readonly searching = signal<boolean>(false);
  protected readonly dropdownOpen = signal<boolean>(false);
  protected readonly activeIndex = signal<number>(-1);

  protected readonly activeOptionId = computed<string | null>(() => {
    const idx = this.activeIndex();
    return idx >= 0 && idx < this.options().length ? this.optionDomId(idx) : null;
  });

  private readonly search$ = new Subject<string>();
  private sub?: Subscription;
  private prevSelected: StockLevelItem | null = null;

  constructor() {
    effect(() => {
      const sel = this.selected();
      if (this.prevSelected && !sel) {
        this.queryText.set('');
        queueMicrotask(() => {
          this.searchInputEl()?.nativeElement?.focus();
        });
      }
      this.prevSelected = sel;
    });
  }

  ngOnInit(): void {
    this.sub = this.search$
      .pipe(
        debounceTime(300),
        switchMap((term) => {
          this.searching.set(true);
          return this.stockApi.listLevels(
            {
              search: term,
              is_active: 'true',
              page_size: 20,
            },
            this.depotId(),
          );
        }),
      )
      .subscribe({
        next: (res) => {
          this.options.set(res?.results ?? []);
          this.activeIndex.set(res?.results?.length ? 0 : -1);
          this.searching.set(false);
        },
        error: () => {
          this.options.set([]);
          this.activeIndex.set(-1);
          this.searching.set(false);
        },
      });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  focusInput(): void {
    this.searchInputEl()?.nativeElement?.focus();
  }

  protected onInputFocus(): void {
    if (this.disabled()) return;
    this.dropdownOpen.set(true);
    if (this.options().length === 0 && !this.searching()) {
      this.triggerSearch(this.queryText());
    }
  }

  protected onQueryInput(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.queryText.set(val);
    this.dropdownOpen.set(true);
    this.triggerSearch(val);
  }

  protected onKeyDown(event: KeyboardEvent): void {
    const opts = this.options();
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.dropdownOpen.set(true);
      if (opts.length > 0) {
        this.activeIndex.set((this.activeIndex() + 1) % opts.length);
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.dropdownOpen.set(true);
      if (opts.length > 0) {
        const cur = this.activeIndex();
        this.activeIndex.set(cur <= 0 ? opts.length - 1 : cur - 1);
      }
    } else if (event.key === 'Enter') {
      if (this.dropdownOpen() && this.activeIndex() >= 0 && opts[this.activeIndex()]) {
        event.preventDefault();
        this.selectOption(opts[this.activeIndex()]);
      }
    } else if (event.key === 'Escape') {
      this.dropdownOpen.set(false);
    }
  }

  protected selectOption(item: StockLevelItem, event?: Event): void {
    event?.preventDefault();
    this.dropdownOpen.set(false);
    this.queryText.set(item.product.name);
    this.selectedChange.emit(item);
  }

  protected changeProduct(): void {
    this.selectedChange.emit(null);
    this.queryText.set('');
    this.dropdownOpen.set(false);
  }

  protected itemMeta(item: StockLevelItem): string {
    const parts = [
      item.product.reference,
      item.product.brand_name,
      item.product.volume_label,
    ].filter(Boolean);
    return parts.join(' · ');
  }

  protected optionDomId(idx: number): string {
    return `${this.inputId()}-opt-${idx}`;
  }

  private triggerSearch(term: string): void {
    this.searching.set(true);
    this.search$.next(term);
  }
}
