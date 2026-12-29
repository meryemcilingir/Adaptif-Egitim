import { inject } from '@angular/core';
import { CanDeactivateFn } from '@angular/router';

import { DialogService } from '../../../shared/components/app-dialog/dialog.service';
import { I18n } from '../../i18n/i18n.service';

/** Kirli form içeren sayfalar bu arayüzü uygular. */
export interface HasUnsavedChanges {
  hasUnsavedChanges(): boolean;
}

/**
 * Kaydedilmemiş değişiklik varken sayfadan ayrılmayı onaya bağlar.
 * Interface Segregation: sayfa yalnızca tek bir metot sözleşmesini karşılar.
 */
export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = async (component) => {
  if (!component.hasUnsavedChanges()) return true;

  const i18n = inject(I18n);
  return inject(DialogService).confirm({
    title: i18n.t('unsaved.title'),
    message: i18n.t('unsaved.message'),
    confirmLabel: i18n.t('unsaved.leave'),
    cancelLabel: i18n.t('unsaved.stay'),
    tone: 'warning',
  });
};
