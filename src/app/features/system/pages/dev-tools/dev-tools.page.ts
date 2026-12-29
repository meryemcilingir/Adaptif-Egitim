import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { NetworkSimulation } from '../../../../core/api/network-simulation';
import { ToastStore } from '../../../../core/observability/toast.store';
import { OutboxQueue } from '../../../../core/storage/outbox-queue';
import { AppButtonComponent } from '../../../../shared/components/app-button/app-button.component';
import { AppCardComponent } from '../../../../shared/components/app-card/app-card.component';
import { AppStatusBadgeComponent } from '../../../../shared/components/app-status-badge/app-status-badge.component';
import { AppPercentPipe } from '../../../../shared/pipes/locale-format.pipes';

/**
 * Geliştirici / demo paneli.
 *
 * Şartnamedeki "yavaş servis, servis hatası, çevrimdışı, yeniden deneme"
 * senaryolarını canlı tetikler. Uygulama gerçek backend'e bağlıdır; simülasyon
 * istekler ağa çıkmadan önce BU TARAYICIDA uygulanır (`NetworkSimulation`),
 * sunucuyu ve diğer kullanıcıları etkilemez.
 *
 * Mock dönemindeki "demo veriyi sıfırla" düğmesi kaldırıldı: gerçek veritabanını
 * tarayıcıdan silmek tehlikelidir. Geliştirme ortamında `backend` klasöründe
 * `npm run db:seed` kullanılır.
 */
@Component({
  selector: 'app-dev-tools-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AppPercentPipe, AppButtonComponent, AppCardComponent, AppStatusBadgeComponent],
  templateUrl: './dev-tools.page.html',
  styleUrl: './dev-tools.page.scss',
})
export class DevToolsPage {
  private readonly toast = inject(ToastStore);

  protected readonly simulation = inject(NetworkSimulation);
  protected readonly outbox = inject(OutboxQueue);

  readonly settings = this.simulation.settings;

  toggleOffline(): void {
    const next = !this.settings().offline;
    this.simulation.patch({ offline: next });
    this.toast.info(
      next ? 'Çevrimdışı moda geçildi' : 'Bağlantı geri geldi',
      next
        ? 'Tüm istekler ağ hatası verecek; yazma işlemleri outbox kuyruğuna alınır.'
        : 'İstekler yeniden sunucuya ulaşıyor.',
    );
  }

  setLatency(event: Event): void {
    this.simulation.patch({ latencyMs: Number((event.target as HTMLInputElement).value) });
  }

  setErrorRate(event: Event): void {
    this.simulation.patch({ errorRate: Number((event.target as HTMLInputElement).value) / 100 });
  }

  resetSettings(): void {
    this.simulation.reset();
    this.toast.success('Simülasyon kapatıldı', 'İstekler doğrudan sunucuya gidiyor.');
  }
}
