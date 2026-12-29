import { applyPlurals } from './plural-transpiler';

describe('applyPlurals', () => {
  const text = '{count, plural, =0 {No courses} one {# course} other {# courses}} linked';

  it('İngilizcede tekil/çoğul dalını seçer', () => {
    expect(applyPlurals(text, { count: 1 }, 'en-US')).toBe('1 course linked');
    expect(applyPlurals(text, { count: 3 }, 'en-US')).toBe('3 courses linked');
    expect(applyPlurals(text, { count: 1200 }, 'en-US')).toBe('1,200 courses linked');
  });

  it('tam sayı eşleşmesi (=0) önceliklidir', () => {
    expect(applyPlurals(text, { count: 0 }, 'en-US')).toBe('No courses linked');
  });

  it('çoğul bloğu olmayan metne ve sayı olmayan değere dokunmaz', () => {
    expect(applyPlurals('{{count}} ders', { count: 2 }, 'tr-TR')).toBe('{{count}} ders');
    expect(applyPlurals(text, { count: 'x' }, 'en-US')).toBe(text);
  });
});
