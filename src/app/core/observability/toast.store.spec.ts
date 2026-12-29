import { TestBed } from '@angular/core/testing';

import { ApiError, ApiErrorCode } from '../api/api-error';
import { I18n } from '../i18n/i18n.service';
import { ID_GENERATOR } from '../platform/platform.tokens';
import { ToastStore, apiErrorTone } from './toast.store';

function apiError(code: ApiErrorCode, message = 'mesaj'): ApiError {
  return { code, message, status: 400, retryable: false } as unknown as ApiError;
}

describe('ToastStore — API hatalarının tonu', () => {
  let store: ToastStore;

  beforeEach(() => {
    let counter = 0;
    TestBed.configureTestingModule({
      providers: [
        { provide: ID_GENERATOR, useValue: { next: () => `tst_${++counter}` } },
        { provide: I18n, useValue: { t: (key: string) => key } },
      ],
    });
    store = TestBed.inject(ToastStore);
  });

  it('DEMO_DISABLED ve FORBIDDEN uyarı (amber), diğer kodlar hata (kırmızı)', () => {
    expect(apiErrorTone(apiError('DEMO_DISABLED'))).toBe('warning');
    expect(apiErrorTone(apiError('FORBIDDEN'))).toBe('warning');
    for (const code of [
      'VERSION_CONFLICT',
      'BUSINESS_RULE',
      'NOT_FOUND',
      'NETWORK',
      'UNKNOWN',
    ] as const) {
      expect(apiErrorTone(apiError(code))).toBe('error');
    }
  });

  it('apiError() mesajı başlık yapar ve tonu koddan alır', () => {
    store.apiError(apiError('DEMO_DISABLED', 'Disabled in the demo.'));
    store.apiError(apiError('VERSION_CONFLICT', 'Başkası değiştirdi.'));

    // En yeni bildirim en üsttedir.
    const [conflict, demo] = store.toasts();
    expect(demo).toMatchObject({ tone: 'warning', title: 'Disabled in the demo.' });
    expect(conflict).toMatchObject({ tone: 'error', title: 'Başkası değiştirdi.' });
  });

  it('fromApiError() da aynı kuralı izler', () => {
    store.fromApiError(apiError('DEMO_DISABLED'), 'İşlem başarısız');
    store.fromApiError(apiError('BUSINESS_RULE'), 'İşlem başarısız');
    expect(store.toasts().map((toast) => toast.tone)).toEqual(['error', 'warning']);
  });
});
