import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { TranslocoPipe } from '@jsverse/transloco';
import { filter, map, startWith } from 'rxjs';

import { NetworkSimulation } from '../../core/api/network-simulation';
import { AuthFacade } from '../../core/auth/auth.facade';
import { Role } from '../../core/auth/permission.model';
import { PermissionService } from '../../core/auth/permission.service';
import { I18n } from '../../core/i18n/i18n.service';
import { ThemeStore } from '../../core/state/theme.store';
import { UiStore } from '../../core/state/ui.store';
import { NotificationFacade } from '../../features/adaptive-learning/data-access/notification.facade';
import { NotificationListComponent } from '../../features/adaptive-learning/components/dashboard/notification-list.component';
import { Notification } from '../../features/adaptive-learning/models/notification.model';
import { AppAvatarComponent } from '../../shared/components/app-avatar/app-avatar.component';
import {
  AppBreadcrumbComponent,
  BreadcrumbItem,
} from '../../shared/components/app-breadcrumb/app-breadcrumb.component';
import { AppButtonComponent } from '../../shared/components/app-button/app-button.component';
import {
  AppDropdownComponent,
  DropdownItem,
} from '../../shared/components/app-dropdown/app-dropdown.component';
import { AppIconComponent } from '../../shared/components/app-icon/app-icon.component';
import { AppLanguageSwitchComponent } from '../../shared/components/app-language-switch/app-language-switch.component';
import { AppStatusBadgeComponent } from '../../shared/components/app-status-badge/app-status-badge.component';
import { AdminFacade } from '../../features/administration/data-access/admin.facade';
import { GlobalSearchPanelComponent } from '../../features/administration/components/global-search-panel.component';
import { ALL_NAV_ITEMS, NAV_GROUPS_BY_ROLE, NavItem, resolveNavLink } from '../nav.config';
import { PanelPlacement, placePanel } from '../../shared/utils/panel-position';

/**
 * Üst çubuk: kırılım, arama, rol değiştirici, bildirim merkezi ve kullanıcı menüsü.
 *
 * Mimari notu: uygulama kabuğu, domain bildirimlerini yüzeye çıkardığı için
 * `features/adaptive-learning` bildirim bileşenini kullanır. Kabuk, arayüzün
 * kompozisyon köküdür; bu bağımlılık bilinçlidir (ARCHITECTURE.md §2).
 */
@Component({
  selector: 'app-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AppAvatarComponent,
    AppBreadcrumbComponent,
    AppButtonComponent,
    AppDropdownComponent,
    AppIconComponent,
    AppLanguageSwitchComponent,
    AppStatusBadgeComponent,
    GlobalSearchPanelComponent,
    NotificationListComponent,
    TranslocoPipe,
  ],
  templateUrl: './header.component.html',
  styleUrl: './header.component.scss',
  host: {
    /*
     * Paneller `fixed` konumlandığı için sayfa kaydıkça/pencere boyutu
     * değişince yeniden hesaplanır (ADR-074 ile aynı ilke, app-dropdown'da
     * kurulan desen).
     */
    '(window:scroll)': 'repositionOpenPanels()',
    '(window:resize)': 'repositionOpenPanels()',
  },
})
export class HeaderComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly adminSearch = inject(AdminFacade);
  private readonly network = inject(NetworkSimulation);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly i18n = inject(I18n);

  /*
   * Dışarı tıklamada panel/arama kapanır — CAPTURE aşamasında dinlenir.
   *
   * `(document:click)` host binding'i BUBBLE aşamasında çalışıyordu: sayfanın
   * herhangi bir yerinde `event.stopPropagation()` çağıran bir bileşene
   * (tablo satır aksiyonu, onay kutusu, devre dışı buton, çip kaldırma vb.)
   * tıklandığında olay `document`'a hiç ulaşmıyor, panel kapanmıyordu — "bazen
   * kapanıyor bazen kapanmıyor" hatasının kaynağı buydu. Capture aşaması,
   * olay hedefine ulaşmadan ve herhangi bir `stopPropagation()` çağrılmadan
   * ÖNCE çalışır; bu sınıf hatayı tamamen ortadan kaldırır.
   */
  constructor() {
    const listener = (event: MouseEvent) => this.onOutsideClick(event);
    document.addEventListener('click', listener, true);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('click', listener, true));
  }

  protected readonly ui = inject(UiStore);
  protected readonly theme = inject(ThemeStore);
  protected readonly auth = inject(AuthFacade);
  protected readonly notifications = inject(NotificationFacade);

  private readonly url = toSignal(
    this.router.events.pipe(
      takeUntilDestroyed(),
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );

  readonly isOffline = this.network.isOffline;
  readonly isLoading = this.ui.isLoading;
  readonly user = this.auth.user;

  private readonly panelOpen = signal(false);
  readonly isPanelOpen = this.panelOpen.asReadonly();

  /*
   * Bildirim ve arama panelleri `position: fixed` ile açılır (ADR-074).
   *
   * Kabuğun kendisi `position: sticky` + `z-index` taşıdığı için KENDİ
   * yığılma bağlamını (stacking context) kurar. Paneller `absolute` olarak
   * bu bağlamın İÇİNDE kalsaydı, sayfa gövdesinde `fixed` konumlanan başka
   * bir panel (ör. filtre menüsü, tablo aksiyon menüsü — ikisi de aynı
   * `--z-dropdown` değerini kullanıyor ama kabuğun yığılma bağlamına hiç
   * girmiyor) her zaman ÜSTTE görünürdü: sayısal z-index'in yüksek olması
   * yetmiyor, üst bağlamın kendisi zaten daha alçakta boyanıyordu. Konum
   * burada elle hesaplanıp `fixed` uygulanınca panel de kabuğun dışına
   * çıkıp aynı düzlemde yarışıyor.
   */
  private readonly notificationPlacementState = signal<PanelPlacement | null>(null);
  private readonly searchPlacementState = signal<PanelPlacement | null>(null);
  private readonly searchPanelWidthState = signal(0);

  readonly notificationPlacement = this.notificationPlacementState.asReadonly();
  readonly searchPlacement = this.searchPlacementState.asReadonly();
  readonly searchPanelWidth = this.searchPanelWidthState.asReadonly();

  /**
   * Menü tanımından türetilen kırılım — ayrı bir eşleme tablosu tutulmaz.
   *
   * Önce ETKİN ROLÜN menüsünde aranır: aynı bağlantı farklı rollerde farklı
   * grupta durur (`/learning/dashboard` öğrencide "Öğrenmem", program
   * yöneticisinde "Panel" altında). Rolün menüsünde olmayan sayfalar için
   * tüm menülerin birleşimine düşülür.
   */
  readonly breadcrumb = computed<readonly BreadcrumbItem[]>(() => {
    const path = this.url().split('?')[0] ?? '';
    const role = this.permissions.role();
    const userId = this.auth.user()?.id ?? null;

    const roleEntries = (role ? NAV_GROUPS_BY_ROLE[role] : []).flatMap((group) =>
      group.items.map((item) => ({ group: group.title, item })),
    );

    const own = findNavMatch(roleEntries, path, userId);
    // Rolün menüsünde olmayan sayfada başka bir rolün grup adı yanıltıcı olur;
    // grup yerine ürün adı gösterilir.
    const match =
      own ??
      findNavMatch(
        ALL_NAV_ITEMS.filter((entry) => this.permissions.canAny(entry.item.permissions)),
        path,
        userId,
      );

    if (!match) return [{ label: this.i18n.t('app.brand') }];
    return [
      { label: own ? this.i18n.t(match.group) : this.i18n.t('app.brand') },
      { label: this.i18n.t(match.item.label), link: resolveNavLink(match.item.link, userId) },
    ];
  });

  readonly roleItems = computed<readonly DropdownItem[]>(() =>
    this.auth.availableRoles().map((role) => ({
      id: role,
      label: this.i18n.t(`roles.${role}`),
      icon: 'shield-check' as const,
      disabled: role === this.auth.activeRole(),
    })),
  );

  /* Geliştirici paneli `admin:manage` ister; yetkisi olmayana hiç sunulmaz. */
  readonly userItems = computed<readonly DropdownItem[]>(() => [
    ...(this.permissions.can('admin:manage')
      ? [{ id: 'dev-tools', label: this.i18n.t('nav.items.devTools'), icon: 'database' as const }]
      : []),
    {
      id: 'logout',
      label: this.i18n.t('header.logout'),
      icon: 'log-out',
      tone: 'danger',
      separatorBefore: true,
    },
  ]);

  private readonly searchState = signal('');
  private readonly searchOpenState = signal(false);

  readonly search = this.searchState.asReadonly();
  readonly isSearchOpen = this.searchOpenState.asReadonly();

  readonly searchResult = this.adminSearch.searchResult;
  readonly isSearching = this.adminSearch.searching;

  togglePanel(): void {
    const next = !this.panelOpen();
    this.panelOpen.set(next);

    if (next) {
      this.notifications.load();
      // Konum, panel DOM'a girdikten SONRA hesaplanır (bkz. app-dropdown).
      afterNextRender(() => this.repositionNotifications(), { injector: this.injector });
    } else {
      this.notificationPlacementState.set(null);
    }
  }

  closePanel(): void {
    this.panelOpen.set(false);
    this.notificationPlacementState.set(null);
  }

  private repositionNotifications(): void {
    if (!this.panelOpen()) return;

    const panel = this.host.nativeElement.querySelector<HTMLElement>('.header__panel');
    const trigger = this.host.nativeElement.querySelector<HTMLElement>('.header__bell');
    if (!panel || !trigger) return;

    const rect = trigger.getBoundingClientRect();
    const width = panel.offsetWidth;
    // Panel her zaman sağa yaslanır: zil, üst çubuğun sağ tarafındadır.
    const left = rect.right - width;

    this.notificationPlacementState.set(
      placePanel({
        trigger: { top: rect.top, bottom: rect.bottom, left, right: rect.right },
        viewport: { width: window.innerWidth, height: window.innerHeight },
        panelWidth: width,
        panelHeight: panel.scrollHeight,
      }),
    );
  }

  private repositionSearch(): void {
    if (!this.searchOpenState()) return;

    const panel = this.host.nativeElement.querySelector<HTMLElement>('.header__search-panel');
    const trigger = this.host.nativeElement.querySelector<HTMLElement>('.header__search-wrap');
    if (!panel || !trigger) return;

    const rect = trigger.getBoundingClientRect();
    // Panel arama kutusuyla aynı genişlikte açılır (önceki `inset-inline: 0` ile aynı davranış).
    this.searchPanelWidthState.set(rect.width);

    this.searchPlacementState.set(
      placePanel({
        trigger: { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right },
        viewport: { width: window.innerWidth, height: window.innerHeight },
        panelWidth: rect.width,
        panelHeight: panel.scrollHeight,
      }),
    );
  }

  /** Açık panel varsa konumunu tazeler; kapalıysa dokunmaz. */
  protected repositionOpenPanels(): void {
    if (this.panelOpen()) this.repositionNotifications();
    if (this.searchOpenState()) this.repositionSearch();
  }

  onNotificationRead(notification: Notification): void {
    this.notifications.markRead(notification);
    this.closePanel();
  }

  onMarkAllRead(): void {
    this.notifications.markAllRead();
  }

  private onOutsideClick(event: MouseEvent): void {
    // Dışarı tıklamada hem bildirim paneli hem arama paneli kapanır.
    if (this.host.nativeElement.contains(event.target as Node)) return;

    if (this.panelOpen()) this.closePanel();
    if (this.searchOpenState()) this.closeSearch();
  }

  onRoleSelect(item: DropdownItem): void {
    this.auth.switchRole(item.id as Role);
  }

  onUserAction(item: DropdownItem): void {
    if (item.id === 'logout') this.auth.logout('user');
    if (item.id === 'dev-tools') void this.router.navigate(['/dev-tools']);
  }

  /**
   * Arama sonuçları YAZARKEN gelir (§13).
   *
   * Enter beklemek, kullanıcıyı bir sonuç sayfasına götürür ve geri dönmesini
   * gerektirirdi; panel ise aradığı kaydı bulunca doğrudan tıklamasını sağlar.
   * Yetki süzmesi sunucuda yapılır: panel gördüğü her sonucu göstermeye yetkilidir.
   */
  onSearchInput(event: Event): void {
    const term = (event.target as HTMLInputElement).value;
    this.searchState.set(term);
    this.openOrCloseSearch(term.trim().length > 0);
    this.adminSearch.search(term);
  }

  onSearchFocus(): void {
    if (this.searchState().trim().length > 0) this.openOrCloseSearch(true);
  }

  closeSearch(): void {
    this.searchOpenState.set(false);
    this.searchPlacementState.set(null);
  }

  /** Kapalıdan açığa geçişte konum hesaplanır; her tuş vuruşunda değil. */
  private openOrCloseSearch(shouldOpen: boolean): void {
    const wasOpen = this.searchOpenState();
    this.searchOpenState.set(shouldOpen);

    if (shouldOpen && !wasOpen) {
      afterNextRender(() => this.repositionSearch(), { injector: this.injector });
    } else if (!shouldOpen) {
      this.searchPlacementState.set(null);
    }
  }

  /** Sonuca gidilince panel kapanır ve kutu temizlenir; arama tamamlanmıştır. */
  onSearchNavigate(): void {
    this.searchOpenState.set(false);
    this.searchState.set('');
    this.adminSearch.clearSearch();
  }

  onSearchSubmit(event: Event): void {
    event.preventDefault();
    // Panel zaten sonuçları gösteriyor; gönderim yalnızca formun varsayılanını engeller.
  }
}

/** En uzun eşleşen bağlantı kazanır: `/outcomes/map`, `/outcomes`tan önce gelmelidir. */
function findNavMatch(
  entries: readonly { readonly group: string; readonly item: NavItem }[],
  path: string,
  userId: string | null,
): { readonly group: string; readonly item: NavItem } | undefined {
  return [...entries]
    .sort((a, b) => b.item.link.length - a.item.link.length)
    .find((entry) => {
      const link = resolveNavLink(entry.item.link, userId);
      const base = link.split('/:')[0] ?? link;
      return path === base || path.startsWith(base + '/');
    });
}
