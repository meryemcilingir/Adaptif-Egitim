import { TestBed } from '@angular/core/testing';
import { TranslocoService, provideTransloco } from '@jsverse/transloco';

import { activeLang, translationsVersion } from './active-lang';
import { installServerText, resolveParams } from './server-text-i18n';

describe('installServerText', () => {
  let transloco: TranslocoService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideTransloco({ config: { availableLangs: ['en', 'tr'], defaultLang: 'en' } }),
      ],
    });
    transloco = TestBed.inject(TranslocoService);
    transloco.setTranslation(
      {
        server: {
          users: 'Total users',
          caption: '{{count}} active accounts',
          notFound: '{{entity}} not found.',
          entity: 'Course',
          lower: 'The selected {{label}} was not found.',
        },
      },
      'en',
    );
    transloco.setTranslation(
      { server: { users: 'Toplam kullanıcı', caption: '{{count}} aktif hesap' } },
      'tr',
    );
    transloco.setActiveLang('en');
    activeLang.set('en');
    translationsVersion.update((value) => value + 1);
  });

  it('text haritasındaki alanları etkin dilde okur, dil değişince değişir', () => {
    const body = {
      kpis: [
        {
          label: 'Toplam kullanıcı',
          caption: '3 aktif hesap',
          text: {
            label: { code: 'server.users' },
            caption: { code: 'server.caption', params: { count: 3 } },
          },
        },
      ],
    };
    installServerText(body);

    expect(body.kpis[0]!.label).toBe('Total users');
    expect(body.kpis[0]!.caption).toBe('3 active accounts');

    transloco.setActiveLang('tr');
    activeLang.set('tr');
    expect(body.kpis[0]!.label).toBe('Toplam kullanıcı');
  });

  it('çevirisi olmayan kodda sunucunun Türkçe yedeğini gösterir', () => {
    const body = { title: 'Türkçe yedek', text: { title: { code: 'server.missing' } } };
    installServerText(body);
    expect(body.title).toBe('Türkçe yedek');
  });

  it('metin dizisi öğelerini (alan.sıra) çevirir', () => {
    const body = {
      rules: ['düz', 'Toplam kullanıcı'],
      text: { 'rules.1': { code: 'server.users' } },
    };
    installServerText(body);
    expect(body.rules).toEqual(['düz', 'Total users']);
  });

  it('alana yeni değer yazılabilir', () => {
    const body = { title: 'x', text: { title: { code: 'server.users' } } };
    installServerText(body);
    body.title = 'yerel değişiklik';
    expect(body.title).toBe('yerel değişiklik');
  });

  it('iç içe kod parametrelerini çevirir, gerekirse küçük harfe çevirir', () => {
    expect(resolveParams({ entity: { code: 'server.entity' }, n: 2 })).toEqual({
      entity: 'Course',
      n: 2,
    });
    expect(resolveParams({ label: { code: 'server.entity', lower: true } })).toEqual({
      label: 'course',
    });
  });

  it('bir liste parametresinin öğelerini etkin dilde çevirip birleştirir', () => {
    const list = { code: 'list', items: [{ code: 'server.entity' }, 'BLM', { code: 'server.users' }] };
    expect(resolveParams({ list })).toEqual({ list: 'Course, BLM, Total users' });

    transloco.setActiveLang('tr');
    activeLang.set('tr');
    expect(resolveParams({ list: { code: 'list', items: [{ code: 'server.users' }] } })).toEqual({
      list: 'Toplam kullanıcı',
    });
  });
});
