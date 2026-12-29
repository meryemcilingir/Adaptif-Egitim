import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

import { I18n } from '../../../core/i18n/i18n.service';
import { ToastStore } from '../../../core/observability/toast.store';
import { AppDropdownComponent, DropdownItem } from '../app-dropdown/app-dropdown.component';

export const EXPORT_FORMATS = ['csv', 'excel', 'pdf'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** Dışa aktarılacak tablo: başlıklar + satırlar. */
export interface ExportTable {
  readonly fileName: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly (string | number)[])[];
}

/**
 * Dışa aktarım (Sprint 8 §16, Sprint 9 §12).
 *
 * CSV GERÇEKTEN üretilir ve indirilir — tarayıcıda ek kütüphane gerektirmeyen,
 * her yerde açılan biçim budur. Excel ve PDF bu sprintte ÖRNEKTİR: kullanıcıya
 * açıkça söylenir ve CSV'ye yönlendirilir. Çalışmayan bir düğmeyi çalışıyormuş
 * gibi göstermek, raporun kendisine duyulan güveni zedeler.
 */
@Component({
  selector: 'app-export-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AppDropdownComponent, TranslocoPipe],
  template: `
    <app-dropdown
      [items]="items()"
      [triggerLabel]="'export.label' | transloco"
      triggerIcon="download"
      [triggerText]="'export.label' | transloco"
      triggerVariant="secondary"
      (itemSelect)="onSelect($event)"
    />
  `,
})
export class ExportMenuComponent {
  private readonly toast = inject(ToastStore);
  private readonly i18n = inject(I18n);

  readonly table = input.required<ExportTable>();

  readonly items = computed<readonly DropdownItem[]>(() => [
    { id: 'csv', label: this.formatLabel('csv'), icon: 'file-text' },
    { id: 'excel', label: this.formatLabel('excel'), icon: 'chart-column' },
    { id: 'pdf', label: this.formatLabel('pdf'), icon: 'file-check' },
  ]);

  onSelect(item: DropdownItem): void {
    const format = item.id as ExportFormat;
    const table = this.table();

    if (table.rows.length === 0) {
      this.toast.warning(this.i18n.t('export.empty'), this.i18n.t('export.emptyHint'));
      return;
    }

    if (format !== 'csv') {
      this.toast.info(
        this.i18n.t('export.sampleOnly', { format: this.formatLabel(format) }),
        this.i18n.t('export.useCsv'),
      );
      return;
    }

    downloadCsv(table);
    this.toast.success(
      this.i18n.t('export.done'),
      this.i18n.t('export.doneMessage', { count: table.rows.length }),
    );
  }

  private formatLabel(format: ExportFormat): string {
    return this.i18n.t(`export.formats.${format}`);
  }
}

/**
 * CSV üretir ve indirir.
 *
 * Ayırıcı olarak NOKTALI VİRGÜL kullanılır: Türkçe yerel ayarında Excel virgülü
 * ondalık ayırıcı sayar ve virgülle ayrılmış dosyayı tek sütuna yığar. BOM
 * eklenir, aksi hâlde Türkçe karakterler Excel'de bozuk görünür.
 */
export function downloadCsv(table: ExportTable): void {
  const lines = [table.columns, ...table.rows].map((row) =>
    row.map((cell) => escapeCell(cell)).join(';'),
  );

  const content = `﻿${lines.join('\r\n')}`;
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = `${table.fileName}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();

  URL.revokeObjectURL(url);
}

/** Ayırıcı, tırnak veya satır sonu içeren hücreler tırnaklanır. */
function escapeCell(value: string | number): string {
  const text = String(value ?? '');
  if (!/[;"\r\n]/.test(text)) return text;

  return `"${text.replace(/"/g, '""')}"`;
}
