import { tx } from '../../../core/api/server-text'; /**
 * Sistem ayarları doğrulaması (Sprint 9 §6, §17).
 *
 * Ayarlar "serbest metin kutusu" değildir: her biri uygulamanın davranışını
 * değiştirir. Oturum zaman aşımını 0 yapmak herkesi anında dışarı atar,
 * autosave aralığını 1 saniye yapmak sunucuyu gereksiz yere döver. Sınırlar
 * bu yüzden tek yerde ve saf fonksiyonlarda durur.
 */

export const SETTING_LIMITS = {
  platformName: { min: 3, max: 100 },
  /* Kabuktaki logo rozetine sığan harf sayısı; sunucu da bu değere kırpar. */
  logoInitials: { min: 1, max: 3 },
  examDurationMinutes: { min: 5, max: 480 },
  autosaveSeconds: { min: 5, max: 300 },
  sessionTimeoutMinutes: { min: 5, max: 480 },
  passwordMinLength: { min: 6, max: 64 },
  loginAttempts: { min: 3, max: 10 },
  dataRetentionMonths: { min: 3, max: 120 },
  exportRowLimit: { min: 100, max: 100_000 },
} as const;

export const TIME_ZONES = ['Europe/Istanbul', 'Europe/London', 'Europe/Berlin', 'UTC'] as const;
export type TimeZoneOption = (typeof TIME_ZONES)[number];

export const LANGUAGES = ['tr', 'en'] as const;
export type LanguageOption = (typeof LANGUAGES)[number];

export const LANGUAGE_LABELS: Readonly<Record<LanguageOption, string>> = {
  tr: 'Türkçe',
  en: 'İngilizce',
};

export interface SettingsViolation {
  readonly field: string;
  readonly message: string;
}

/** Doğrulanacak ayar kümesi — modelin kendisiyle aynı şekle sahiptir. */
export interface SettingsInput {
  readonly platformName: string;
  readonly timeZone: string;
  readonly language: string;
  readonly examDurationMinutes: number;
  readonly autosaveSeconds: number;
  readonly sessionTimeoutMinutes: number;
  readonly passwordMinLength: number;
  readonly loginAttempts: number;
  readonly dataRetentionMonths: number;
  readonly exportRowLimit: number;
}

export function validateSettings(input: SettingsInput): readonly SettingsViolation[] {
  const violations: SettingsViolation[] = [];
  const name = input.platformName.trim();

  if (name.length < SETTING_LIMITS.platformName.min) {
    violations.push({
      field: 'platformName',
      message: tx(
        'server.errors.settings.platformNameMin',
        `Platform adı en az ${SETTING_LIMITS.platformName.min} karakter olmalıdır.`,
        { min: SETTING_LIMITS.platformName.min },
      ),
    });
  }
  if (name.length > SETTING_LIMITS.platformName.max) {
    violations.push({
      field: 'platformName',
      message: tx(
        'server.errors.settings.platformNameMax',
        `Platform adı en fazla ${SETTING_LIMITS.platformName.max} karakter olabilir.`,
        { max: SETTING_LIMITS.platformName.max },
      ),
    });
  }

  if (!TIME_ZONES.includes(input.timeZone as TimeZoneOption)) {
    violations.push({
      field: 'timeZone',
      message: tx('server.errors.settings.timezone', 'Geçersiz saat dilimi.'),
    });
  }
  if (!LANGUAGES.includes(input.language as LanguageOption)) {
    violations.push({
      field: 'language',
      message: tx('server.errors.settings.language', 'Geçersiz dil.'),
    });
  }

  pushRange(
    violations,
    'examDurationMinutes',
    input.examDurationMinutes,
    tx('server.settings.fields.examDuration', 'Varsayılan sınav süresi'),
    tx('server.units.minutes', 'dakika'),
  );
  pushRange(
    violations,
    'autosaveSeconds',
    input.autosaveSeconds,
    tx('server.settings.fields.autosave', 'Otomatik kayıt aralığı'),
    tx('server.units.seconds', 'saniye'),
  );
  pushRange(
    violations,
    'sessionTimeoutMinutes',
    input.sessionTimeoutMinutes,
    tx('server.settings.fields.sessionTimeout', 'Oturum zaman aşımı'),
    tx('server.units.minutes', 'dakika'),
  );
  pushRange(
    violations,
    'passwordMinLength',
    input.passwordMinLength,
    tx('server.settings.fields.passwordLength', 'Parola uzunluğu'),
    tx('server.units.characters', 'karakter'),
  );
  pushRange(
    violations,
    'loginAttempts',
    input.loginAttempts,
    tx('server.settings.fields.loginAttempts', 'Giriş denemesi'),
    tx('server.units.attempts', 'deneme'),
  );
  pushRange(
    violations,
    'dataRetentionMonths',
    input.dataRetentionMonths,
    tx('server.settings.fields.dataRetention', 'Veri saklama süresi'),
    tx('server.units.months', 'ay'),
  );
  pushRange(
    violations,
    'exportRowLimit',
    input.exportRowLimit,
    tx('server.settings.fields.exportRowLimit', 'Dışa aktarım satır sınırı'),
    tx('server.units.rows', 'satır'),
  );

  /*
   * Oturum zaman aşımı, otomatik kayıt aralığından kısa olamaz.
   *
   * Olsaydı öğrenci daha ilk kaydını gönderemeden oturumu düşerdi: iki ayar tek
   * tek geçerli, birlikte tutarsız olurdu.
   */
  if (input.sessionTimeoutMinutes * 60 <= input.autosaveSeconds) {
    violations.push({
      field: 'sessionTimeoutMinutes',
      message: tx(
        'server.errors.settings.timeoutVsAutosave',
        'Oturum zaman aşımı, otomatik kayıt aralığından uzun olmalıdır.',
      ),
    });
  }

  return violations;
}

function pushRange(
  violations: SettingsViolation[],
  field: keyof typeof SETTING_LIMITS,
  value: number,
  label: string,
  unit: string,
): void {
  const limit = SETTING_LIMITS[field];

  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    violations.push({
      field,
      message: tx('server.errors.settings.integer', `${label} tam sayı olmalıdır.`, { label }),
    });
    return;
  }

  if (value < limit.min || value > limit.max) {
    violations.push({
      field,
      message: tx(
        'server.errors.settings.range',
        `${label} ${limit.min}–${limit.max} ${unit} aralığında olmalıdır.`,
        { label, min: limit.min, max: limit.max, unit },
      ),
    });
  }
}

/* ── Parola politikası ───────────────────────────────────────────────────── */

export interface PasswordPolicy {
  readonly minLength: number;
  readonly requireNumber: boolean;
  readonly requireUppercase: boolean;
  readonly requireSymbol: boolean;
}

/**
 * Parola politikası kontrolü.
 *
 * Tüm ihlaller birlikte döner ve olumlu biçimde yazılır ("en az bir rakam
 * içermelidir"), çünkü kullanıcı parolayı düzeltirken NE eksik olduğunu
 * bilmelidir — "parola yeterince güçlü değil" hiçbir şey söylemez.
 */
export function checkPassword(password: string, policy: PasswordPolicy): readonly string[] {
  const problems: string[] = [];

  if (password.length < policy.minLength) {
    problems.push(
      tx('server.password.minLength', `En az ${policy.minLength} karakter olmalıdır.`, {
        minLength: policy.minLength,
      }),
    );
  }
  if (policy.requireNumber && !/\d/.test(password)) {
    problems.push(tx('server.password.number', 'En az bir rakam içermelidir.'));
  }
  if (policy.requireUppercase && !/\p{Lu}/u.test(password)) {
    problems.push(tx('server.password.uppercase', 'En az bir büyük harf içermelidir.'));
  }
  if (policy.requireSymbol && !/[^\p{L}\p{N}]/u.test(password)) {
    problems.push(tx('server.password.symbol', 'En az bir sembol içermelidir.'));
  }

  return problems;
}

/** Politikayı bir cümlede özetler — form altında ipucu olarak gösterilir. */
export function describePolicy(policy: PasswordPolicy): string {
  const parts = [
    tx('server.password.partMinLength', `en az ${policy.minLength} karakter`, {
      minLength: policy.minLength,
    }),
  ];

  if (policy.requireUppercase) parts.push(tx('server.password.partUppercase', 'bir büyük harf'));
  if (policy.requireNumber) parts.push(tx('server.password.partNumber', 'bir rakam'));
  if (policy.requireSymbol) parts.push(tx('server.password.partSymbol', 'bir sembol'));

  return tx('server.password.policy', `Parola ${parts.join(', ')} içermelidir.`, {
    parts: parts.join(', '),
  });
}
