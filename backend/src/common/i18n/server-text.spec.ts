import { lastValueFrom, of } from 'rxjs';

import { businessRule, notFound, validation } from '../errors/api-exception.js';
import { localizeTree, tx, txEnum, txList, txLower } from '../../shared/core/api/server-text.js';
import { ServerTextInterceptor } from './server-text.interceptor.js';

describe('localizeTree', () => {
  it('tx metnini düz Türkçe metne çevirir ve kodunu nesnenin text haritasına yazar', () => {
    const out = localizeTree({
      key: 'users',
      label: tx('server.dashboard.admin.kpi.users', 'Toplam kullanıcı'),
      caption: tx('server.dashboard.admin.kpi.usersCaption', '3 aktif hesap', { count: 3 }),
      value: 12,
    });

    expect(out).toEqual({
      key: 'users',
      label: 'Toplam kullanıcı',
      caption: '3 aktif hesap',
      value: 12,
      text: {
        label: { code: 'server.dashboard.admin.kpi.users' },
        caption: { code: 'server.dashboard.admin.kpi.usersCaption', params: { count: 3 } },
      },
    });
    expect(typeof out.label).toBe('string');
  });

  it('iç içe nesnelerde, dizilerde ve metin dizilerinde çalışır', () => {
    const out = localizeTree({
      kpis: [{ label: tx('server.a', 'A') }, { label: 'veri' }],
      rules: ['düz', tx('server.b', 'B')],
    });

    expect(out.kpis[0]).toEqual({ label: 'A', text: { label: { code: 'server.a' } } });
    expect(out.kpis[1]).toEqual({ label: 'veri' });
    expect(out.rules).toEqual(['düz', 'B']);
    expect((out as { text?: unknown }).text).toEqual({ 'rules.1': { code: 'server.b' } });
  });

  it('parametre olarak verilen metin de kod olarak taşınır (enum, küçük harf)', () => {
    const state = txLower(txEnum('enums.userState', 'SUSPENDED', 'Askıya alındı'));
    const out = localizeTree({ message: tx('server.x', `zaten "${state}"`, { state }) });

    expect(out.message).toBe('zaten "askıya alındı"');
    expect(out).toMatchObject({
      text: {
        message: {
          code: 'server.x',
          params: { state: { code: 'enums.userState.SUSPENDED', lower: true } },
        },
      },
    });
  });

  it('liste parametresi öğe kodlarını taşır; Türkçe yedek öğelerin birleşimidir', () => {
    const list = txList([
      txEnum('enums.publishState', 'PUBLISHED', 'Yayında'),
      tx('server.users.linked.courses', '2 ders', { count: 2 }),
      'düz',
    ]);
    const out = localizeTree({ message: tx('server.x', `İzin verilenler: ${list}`, { list }) });

    expect(out.message).toBe('İzin verilenler: Yayında, 2 ders, düz');
    expect(out).toMatchObject({
      text: {
        message: {
          code: 'server.x',
          params: {
            list: {
              code: 'list',
              items: [
                { code: 'enums.publishState.PUBLISHED' },
                { code: 'server.users.linked.courses', params: { count: 2 } },
                'düz',
              ],
            },
          },
        },
      },
    });
  });

  it('tx içermeyen dallar aynı nesne olarak döner', () => {
    const input = { a: { b: [1, 2] }, c: 'metin' };
    expect(localizeTree(input)).toBe(input);
  });

  it('interceptor her yanıtı dönüştürür', async () => {
    const interceptor = new ServerTextInterceptor();
    const body = await lastValueFrom(
      interceptor.intercept({} as never, {
        handle: () => of({ title: tx('server.t', 'Başlık') }),
      }) as never,
    );
    expect(body).toEqual({ title: 'Başlık', text: { title: { code: 'server.t' } } });
  });
});

describe('hata gövdesi', () => {
  it('mesaj kodunu messageKey/messageParams olarak taşır, Türkçe mesaj yedek kalır', () => {
    const body = businessRule(
      tx('server.errors.roles.inUse', '2 kullanıcıya atanmış.', { inUse: 2 }),
    ).toBody();

    expect(body).toMatchObject({
      code: 'BUSINESS_RULE',
      message: '2 kullanıcıya atanmış.',
      messageKey: 'server.errors.roles.inUse',
      messageParams: { inUse: 2 },
    });
    expect(typeof body['message']).toBe('string');
  });

  it('notFound varlık adını iç içe kod olarak gönderir', () => {
    expect(notFound(tx('server.entities.user', 'Kullanıcı')).toBody()).toMatchObject({
      message: 'Kullanıcı bulunamadı.',
      messageKey: 'server.errors.notFound',
      messageParams: { entity: { code: 'server.entities.user' } },
    });
  });

  it('alan hataları da kodlarını taşır; kodsuz mesajlar olduğu gibi kalır', () => {
    const body = validation(tx('server.errors.users.invalid', 'Geçersiz.'), [
      {
        field: 'email',
        message: tx('server.errors.users.emailInvalid', 'Geçerli bir e-posta girin.'),
      },
      { field: 'name', message: 'Eski mesaj' },
    ]).toBody();

    expect(body['fieldErrors']).toEqual([
      {
        field: 'email',
        message: 'Geçerli bir e-posta girin.',
        messageKey: 'server.errors.users.emailInvalid',
      },
      { field: 'name', message: 'Eski mesaj' },
    ]);
  });

  it('düz metin mesajında anahtar yoktur', () => {
    expect(businessRule('Düz metin').toBody()).not.toHaveProperty('messageKey');
  });
});
