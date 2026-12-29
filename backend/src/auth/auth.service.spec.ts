import { HttpError } from '../common/errors/api-exception.js';
import type { DemoMode } from '../common/demo/demo-mode.js';
import { AuthService } from './auth.service.js';
import { createCaller } from './caller.js';
import {
  FakeAudit,
  FakePrisma,
  FakeSystem,
  FakeUsers,
  PASSWORD,
  fakeRequest,
  makeUser,
  tokenService,
} from './testing/auth-fakes.js';

function setupWith(demoMode: boolean, ...users: ReturnType<typeof makeUser>[]) {
  const deps = {
    users: new FakeUsers(...(users.length ? users : [makeUser()])),
    system: new FakeSystem(),
    tokens: tokenService(),
    audit: new FakeAudit(),
    prisma: new FakePrisma(),
  };
  const service = new AuthService(
    deps.users as never,
    deps.system as never,
    deps.tokens,
    deps.audit as never,
    deps.prisma as never,
    { enabled: demoMode } as DemoMode,
  );
  return { service, ...deps };
}

function setup(...users: ReturnType<typeof makeUser>[]) {
  return setupWith(false, ...users);
}

async function expectApiError(promise: Promise<unknown>, status: number, message?: string) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(HttpError);
  expect((error as HttpError).status).toBe(status);
  if (message) expect((error as HttpError).message).toBe(message);
  return error as HttpError;
}

describe('AuthService.login', () => {
  it('eksik alanlarda alan bazlı doğrulama hatası döner', async () => {
    const { service } = setup();
    const error = await expectApiError(service.login({}, fakeRequest()), 400, 'E-posta ve parola zorunludur.');
    expect(error.fieldErrors.map((field) => field.field)).toEqual(['email', 'password']);
  });

  it('doğru bilgilerle oturum döner; parola özeti sızmaz', async () => {
    const { service, tokens, users, audit } = setup(makeUser({ failedLoginCount: 2 }));

    const { session } = await service.login({ email: 'AYSE@adaptif.dev', password: PASSWORD }, fakeRequest());

    expect(session.activeRole).toBe('INSTRUCTOR');
    expect(session.scope).toBe('course');
    expect(session.permissions).toContain('question:write');
    expect(session.permissions).not.toContain('question:publish');
    expect(JSON.stringify(session)).not.toContain('passwordHash');
    expect(tokens.verify(session.token)).toEqual({ sub: 'usr_001', role: 'INSTRUCTOR' });
    expect(new Date(session.expiresAt).getTime() - new Date(session.issuedAt).getTime()).toBe(12 * 3_600_000);
    expect(users.users.get('usr_001')!.failedLoginCount).toBe(0);
    expect(audit.entries.at(-1)).toMatchObject({ action: 'auth.login', success: true });
  });

  it('kullanıcı adıyla da giriş yapılabilir', async () => {
    const { service } = setup();
    const { session } = await service.login({ email: 'ayse', password: PASSWORD }, fakeRequest());
    expect(session.user.id).toBe('usr_001');
  });

  it('yanlış parolada sayacı artırır ve kaydı başarısız yazar', async () => {
    const { service, users, prisma, audit } = setup();

    await expectApiError(
      service.login({ email: 'ayse@adaptif.dev', password: 'yanlis' }, fakeRequest()),
      401,
      'E-posta veya parola hatalı.',
    );

    expect(users.users.get('usr_001')!.failedLoginCount).toBe(1);
    expect(prisma.loginEvents).toEqual([expect.objectContaining({ success: false })]);
    expect(audit.entries.at(-1)).toMatchObject({ action: 'auth.login_failed', success: false });
  });

  it('olmayan kullanıcıda aynı mesajı verir ve kayıt yazmaz', async () => {
    const { service, prisma } = setup();
    await expectApiError(
      service.login({ email: 'yok@adaptif.dev', password: PASSWORD }, fakeRequest()),
      401,
      'E-posta veya parola hatalı.',
    );
    expect(prisma.loginEvents).toHaveLength(0);
  });

  it('kilitli hesap doğru parolayla da giremez', async () => {
    const { service } = setup(makeUser({ failedLoginCount: 5 }));
    await expectApiError(
      service.login({ email: 'ayse@adaptif.dev', password: PASSWORD }, fakeRequest()),
      401,
      'Hesabınız arka arkaya başarısız giriş nedeniyle kilitlendi. Yöneticinizle iletişime geçin.',
    );
  });

  it('askıya alınmış hesap giremez', async () => {
    const { service } = setup(makeUser({ state: 'SUSPENDED' }));
    await expectApiError(
      service.login({ email: 'ayse@adaptif.dev', password: PASSWORD }, fakeRequest()),
      401,
      'Hesabınız etkin değil. Yöneticinizle iletişime geçin.',
    );
  });

  it('izinleri rol TANIMINDAN okur (yöneticinin düzenlemesi geçerli olur)', async () => {
    const { service, system } = setup();
    system.definitions = system.definitions.map((definition) =>
      definition.key === 'INSTRUCTOR' ? { ...definition, permissions: ['course:read'] } : definition,
    );

    const { session } = await service.login({ email: 'ayse@adaptif.dev', password: PASSWORD }, fakeRequest());
    expect(session.permissions).toEqual(['course:read']);
  });
});

describe('AuthService.switchRole', () => {
  const caller = createCaller({
    userId: 'usr_001',
    role: 'INSTRUCTOR',
    permissions: [],
    courseIds: [],
    cohortIds: [],
    programId: null,
  });

  it('kullanıcının sahip olduğu role geçer', async () => {
    const { service, tokens } = setup();
    const { session } = await service.switchRole(caller, { role: 'ASSESSMENT_SPECIALIST' });
    expect(session.activeRole).toBe('ASSESSMENT_SPECIALIST');
    expect(session.permissions).toContain('question:publish');
    expect(tokens.verify(session.token)?.role).toBe('ASSESSMENT_SPECIALIST');
  });

  it('sahip olmadığı role geçişi reddeder', async () => {
    const { service } = setup();
    await expectApiError(service.switchRole(caller, { role: 'PLATFORM_ADMIN' }), 400, 'Bu role geçiş yetkiniz yok.');
  });
});

describe('AuthService.login — demo modu', () => {
  const demoAdmin = () => makeUser({ id: 'usr_demo', email: 'admin@adaptif.dev', username: 'admin' });

  it('demo hesabında yanlış parola sayacı artırmaz (kilitlenme yok)', async () => {
    const { service, users, prisma } = setupWith(true, demoAdmin());

    for (let i = 0; i < 8; i++) {
      await expectApiError(service.login({ email: 'admin@adaptif.dev', password: 'yanlis' }, fakeRequest()), 401);
    }

    expect(users.users.get('usr_demo')!.failedLoginCount).toBe(0);
    // Denetim izi korunur: başarısız denemeler yine kaydedilir.
    expect(prisma.loginEvents.filter((event) => !event.success)).toHaveLength(8);
    const { session } = await service.login({ email: 'admin@adaptif.dev', password: PASSWORD }, fakeRequest());
    expect(session.user.id).toBe('usr_demo');
  });

  it('daha önce kilitlenmiş demo hesabı demo modunda yine giriş yapabilir', async () => {
    const { service } = setupWith(true, { ...demoAdmin(), failedLoginCount: 99 });
    const { session } = await service.login({ email: 'admin@adaptif.dev', password: PASSWORD }, fakeRequest());
    expect(session.user.id).toBe('usr_demo');
  });

  it('demo modunda demo olmayan hesap kilitlenmeye devam eder', async () => {
    const { service, users } = setupWith(true);
    await expectApiError(service.login({ email: 'ayse@adaptif.dev', password: 'yanlis' }, fakeRequest()), 401);
    expect(users.users.get('usr_001')!.failedLoginCount).toBe(1);

    const locked = setupWith(true, makeUser({ failedLoginCount: 5 }));
    await expectApiError(locked.service.login({ email: 'ayse@adaptif.dev', password: PASSWORD }, fakeRequest()), 401);
  });

  it('demo modu kapalıyken demo hesabı da sayılır ve kilitlenir', async () => {
    const { service, users } = setupWith(false, demoAdmin());
    await expectApiError(service.login({ email: 'admin@adaptif.dev', password: 'yanlis' }, fakeRequest()), 401);
    expect(users.users.get('usr_demo')!.failedLoginCount).toBe(1);

    const locked = setupWith(false, { ...demoAdmin(), failedLoginCount: 5 });
    await expectApiError(locked.service.login({ email: 'admin@adaptif.dev', password: PASSWORD }, fakeRequest()), 401);
  });
});
