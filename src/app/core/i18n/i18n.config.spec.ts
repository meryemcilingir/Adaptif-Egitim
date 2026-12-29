import { detectInitialLang, isAppLang } from './i18n.config';
import { formatDateIn, formatNumberIn, formatPercentIn } from '../../shared/utils/locale-format';

describe('detectInitialLang', () => {
  it('kayıtlı geçerli seçimi tarayıcı dilinin önüne koyar', () => {
    expect(detectInitialLang('en', ['tr-TR'])).toBe('en');
    expect(detectInitialLang('tr', ['en-US'])).toBe('tr');
  });

  it('kayıt yoksa tercih edilen tarayıcı dili Türkçe ise tr seçer', () => {
    expect(detectInitialLang(null, ['tr-TR', 'en-US'])).toBe('tr');
    expect(detectInitialLang(null, ['tr'])).toBe('tr');
    expect(detectInitialLang(null, ['TR-tr'])).toBe('tr');
  });

  it('diğer her durumda en seçer', () => {
    expect(detectInitialLang(null, ['en-US', 'tr-TR'])).toBe('en');
    expect(detectInitialLang(null, ['de-DE'])).toBe('en');
    expect(detectInitialLang(null, [])).toBe('en');
    // "tr" ile başlayan ama Türkçe olmayan bir etiket Türkçe sayılmaz.
    expect(detectInitialLang(null, ['tru'])).toBe('en');
  });

  it('bozuk kayıtlı değeri yok sayar', () => {
    expect(detectInitialLang('fr', ['tr-TR'])).toBe('tr');
    expect(detectInitialLang(42, ['en-GB'])).toBe('en');
    expect(isAppLang('fr')).toBe(false);
  });
});

describe('locale-format', () => {
  it('yüzde işaretini dile göre yerleştirir', () => {
    expect(formatPercentIn(85, 'en-US')).toBe('85%');
    expect(formatPercentIn(85, 'tr-TR')).toBe('%85');
    expect(formatPercentIn(12.34, 'en-US', 1)).toBe('12.3%');
    expect(formatPercentIn(12.34, 'tr-TR', 1)).toBe('%12,3');
  });

  it('sayıları dile göre gruplar', () => {
    expect(formatNumberIn(1234.5, 'en-US', '1.0-1')).toBe('1,234.5');
    expect(formatNumberIn(1234.5, 'tr-TR', '1.0-1')).toBe('1.234,5');
    expect(formatNumberIn(null, 'en-US')).toBe('');
  });

  it('tarihi dile göre biçimlendirir, geçersiz girdide boş döner', () => {
    const date = new Date(2026, 2, 5, 14, 30);
    expect(formatDateIn(date, 'dd MMM yyyy', 'en-US')).toBe('05 Mar 2026');
    expect(formatDateIn(date, 'dd MMM yyyy', 'tr-TR')).toBe('05 Mar 2026');
    expect(formatDateIn(date, 'dd MMMM yyyy', 'tr-TR')).toBe('05 Mart 2026');
    expect(formatDateIn('not-a-date', 'dd MMM', 'en-US')).toBe('');
    expect(formatDateIn(null, 'dd MMM', 'en-US')).toBe('');
  });
});
