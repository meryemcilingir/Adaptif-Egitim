import { Injectable } from '@nestjs/common';
import type { Request } from 'express';

import type { AuditAction, AuditChange } from '../shared/core/observability/audit.model.js';
import type { Term } from '../shared/features/adaptive-learning/models/common.model.js';
import type { SystemSettings } from '../shared/features/administration/models/admin.model.js';
import {
  SEMESTERS,
  isEditable,
  termName,
  validateTerm,
  type Semester,
  type TermRecord,
} from '../shared/features/adaptive-learning/domain/academic-term.rules.js';
import {
  SETTING_LIMITS,
  validateSettings,
} from '../shared/features/adaptive-learning/domain/system-settings.rules.js';
import { AuditService } from '../audit/audit.service.js';
import type { Caller } from '../auth/caller.js';
import { businessRule, conflict, notFound, validation } from '../common/errors/api-exception.js';
import { newId } from '../catalog/field-validation.js';
import type { SystemSettings as SettingsRow, Term as TermRow } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { tx } from '../shared/core/api/server-text.js';

interface TermDraft {
  readonly academicYear: string;
  readonly semester: Semester;
  readonly startDate: string;
  readonly endDate: string;
}

const SETTING_LABELS: Readonly<Record<string, string>> = {
  platformName: 'Platform adı',
  logoInitials: 'Logo baş harfleri',
  timeZone: 'Saat dilimi',
  language: 'Dil',
  examDurationMinutes: 'Varsayılan sınav süresi',
  autosaveSeconds: 'Otomatik kayıt aralığı',
  regradeEnabled: 'Yeniden değerlendirme',
  emailEnabled: 'E-posta gönderimi',
  systemNotificationsEnabled: 'Sistem bildirimleri',
  sessionTimeoutMinutes: 'Oturum zaman aşımı',
  passwordMinLength: 'Parola uzunluğu',
  passwordRequireNumber: 'Rakam zorunluluğu',
  passwordRequireUppercase: 'Büyük harf zorunluluğu',
  passwordRequireSymbol: 'Sembol zorunluluğu',
  loginAttempts: 'Giriş denemesi sınırı',
  dataRetentionMonths: 'Veri saklama süresi',
  exportRowLimit: 'Dışa aktarım satır sınırı',
};

/**
 * Akademik dönem ve sistem ayarları yönetimi — mock `term-admin.handlers.ts`,
 * `settings.handlers.ts`. Dönem ve ayar kuralları frontend'le ortaktır.
 */
@Injectable()
export class TermsSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /* ── Dönemler ────────────────────────────────────────────────────────── */

  /** Yeni dönem önce. Program yöneticisi `term:read` ile salt okunur görür. */
  async terms(): Promise<Term[]> {
    const rows = await this.prisma.term.findMany({
      orderBy: [{ startDate: 'desc' }, { id: 'asc' }],
    });
    return rows.map(toTerm);
  }

  async createTerm(caller: Caller, body: unknown, request: Request): Promise<Term> {
    const draft = readTermDraft(body);
    await this.assertValidTerm(draft, null);

    const row = await this.prisma.term.create({
      data: {
        id: newId('trm'),
        name: termName(draft),
        academicYear: draft.academicYear,
        semester: draft.semester,
        startDate: new Date(draft.startDate),
        endDate: new Date(draft.endDate),
      },
    });
    const term = toTerm(row);
    await this.writeAudit(caller, request, 'term.created', 'Term', term.id, term.name, [
      { field: 'startDate', label: 'Başlangıç', oldValue: null, newValue: term.startDate },
      { field: 'endDate', label: 'Bitiş', oldValue: null, newValue: term.endDate },
    ]);
    return term;
  }

  async updateTerm(caller: Caller, id: string, body: unknown, request: Request): Promise<Term> {
    const existing = await this.findTerm(id);
    const draft = readTermDraft(body);

    const expected = (body as { expectedVersion?: unknown } | null)?.expectedVersion;
    if (typeof expected === 'number' && expected !== existing.version) {
      throw conflict(
        tx(
          'server.errors.terms.conflict',
          'Bu dönem siz düzenlerken başkası tarafından değiştirildi.',
        ),
      );
    }
    if (!isEditable(toRecord(toTerm(existing)), Date.now())) {
      throw businessRule(
        tx('server.errors.terms.locked', 'Tamamlanmış veya arşivlenmiş dönem düzenlenemez.'),
      );
    }
    await this.assertValidTerm(draft, existing.id);

    const updated = await this.saveTerm(existing, {
      name: termName(draft),
      academicYear: draft.academicYear,
      semester: draft.semester,
      startDate: new Date(draft.startDate),
      endDate: new Date(draft.endDate),
    });
    const before = toTerm(existing);
    await this.writeAudit(caller, request, 'term.updated', 'Term', updated.id, updated.name, [
      {
        field: 'startDate',
        label: 'Başlangıç',
        oldValue: before.startDate,
        newValue: updated.startDate,
      },
      { field: 'endDate', label: 'Bitiş', oldValue: before.endDate, newValue: updated.endDate },
    ]);
    return updated;
  }

  /** Arşivle / arşivden çıkar. Derse bağlı dönem arşivlenemez. */
  async toggleTermArchive(caller: Caller, id: string, request: Request): Promise<Term> {
    const term = await this.findTerm(id);
    const restoring = term.archivedAt !== null;

    if (!restoring) {
      const inUse = await this.prisma.course.count({ where: { termId: term.id } });
      if (inUse > 0)
        throw businessRule(
          tx(
            'server.errors.terms.inUse',
            `Bu döneme bağlı ${inUse} ders var. Önce derslerin dönemini değiştirin.`,
            { inUse },
          ),
        );
    }

    const updated = await this.saveTerm(term, { archivedAt: restoring ? null : new Date() });
    await this.writeAudit(caller, request, 'term.archived', 'Term', updated.id, updated.name, [
      {
        field: 'archivedAt',
        label: 'Arşiv',
        oldValue: term.archivedAt?.toISOString() ?? null,
        newValue: updated.archivedAt,
      },
    ]);
    return updated;
  }

  /* ── Sistem ayarları ─────────────────────────────────────────────────── */

  async settings(): Promise<SystemSettings & { id: string }> {
    return toSettings(await this.findSettings());
  }

  /**
   * Ayarlar güncellemesi. Mock'tan fark: alanlar TİP denetiminden geçer
   * (açık/kapalı alana `"true"` metni gelirse eski değer korunur); mock gövdeyi
   * olduğu gibi saklıyordu.
   */
  async updateSettings(
    caller: Caller,
    body: unknown,
    request: Request,
  ): Promise<SystemSettings & { id: string }> {
    const row = await this.findSettings();
    const current = toSettings(row);
    const raw = (body ?? {}) as Record<string, unknown>;

    if (typeof raw['expectedVersion'] === 'number' && raw['expectedVersion'] !== current.version) {
      throw conflict(
        tx(
          'server.errors.settings.conflict',
          'Ayarlar siz düzenlerken başkası tarafından değiştirildi.',
        ),
      );
    }

    const text = (key: keyof SystemSettings) =>
      typeof raw[key] === 'string' ? (raw[key] as string) : (current[key] as string);
    const num = (key: keyof SystemSettings) =>
      typeof raw[key] === 'number' && Number.isFinite(raw[key])
        ? (raw[key] as number)
        : (current[key] as number);
    const bool = (key: keyof SystemSettings) =>
      typeof raw[key] === 'boolean' ? (raw[key] as boolean) : (current[key] as boolean);

    const next = {
      platformName: text('platformName').trim(),
      logoInitials: text('logoInitials')
        .trim()
        .slice(0, SETTING_LIMITS.logoInitials.max)
        .toUpperCase(),
      timeZone: text('timeZone'),
      language: text('language'),
      examDurationMinutes: num('examDurationMinutes'),
      autosaveSeconds: num('autosaveSeconds'),
      regradeEnabled: bool('regradeEnabled'),
      emailEnabled: bool('emailEnabled'),
      systemNotificationsEnabled: bool('systemNotificationsEnabled'),
      sessionTimeoutMinutes: num('sessionTimeoutMinutes'),
      passwordMinLength: num('passwordMinLength'),
      passwordRequireNumber: bool('passwordRequireNumber'),
      passwordRequireUppercase: bool('passwordRequireUppercase'),
      passwordRequireSymbol: bool('passwordRequireSymbol'),
      loginAttempts: num('loginAttempts'),
      dataRetentionMonths: num('dataRetentionMonths'),
      exportRowLimit: num('exportRowLimit'),
    };

    const violations = validateSettings(next);
    if (violations.length > 0) {
      throw validation(
        tx('server.errors.settings.invalid', 'Sistem ayarları geçersiz.'),
        violations.map((violation) => ({ field: violation.field, message: violation.message })),
      );
    }

    const { count } = await this.prisma.systemSettings.updateMany({
      where: { id: row.id, version: row.version },
      data: { ...next, updatedAt: new Date(), updatedBy: caller.userId, version: row.version + 1 },
    });
    if (count === 0)
      throw conflict(
        tx(
          'server.errors.settings.conflict',
          'Ayarlar siz düzenlerken başkası tarafından değiştirildi.',
        ),
      );

    const saved = toSettings(await this.findSettings());
    const changes: AuditChange[] = Object.entries(SETTING_LABELS)
      .filter(
        ([field]) =>
          current[field as keyof SystemSettings] !== saved[field as keyof SystemSettings],
      )
      .map(([field, label]) => ({
        field,
        label,
        oldValue: String(current[field as keyof SystemSettings]),
        newValue: String(saved[field as keyof SystemSettings]),
      }));
    await this.writeAudit(
      caller,
      request,
      'settings.updated',
      'SystemSettings',
      'settings',
      saved.platformName,
      changes,
    );
    return saved;
  }

  /* ── Yardımcılar ─────────────────────────────────────────────────────── */

  private async findTerm(id: string): Promise<TermRow> {
    const term = await this.prisma.term.findUnique({ where: { id } });
    if (!term) throw notFound(tx('server.entities.term', 'Dönem'));
    return term;
  }

  private async saveTerm(term: TermRow, data: Record<string, unknown>): Promise<Term> {
    const { count } = await this.prisma.term.updateMany({
      where: { id: term.id, version: term.version },
      data: { ...data, updatedAt: new Date(), version: term.version + 1 },
    });
    if (count === 0)
      throw conflict(
        tx(
          'server.errors.terms.conflict',
          'Bu dönem siz düzenlerken başkası tarafından değiştirildi.',
        ),
      );
    return toTerm(await this.findTerm(term.id));
  }

  private async assertValidTerm(draft: TermDraft, id: string | null): Promise<void> {
    const terms = (await this.terms()).map(toRecord);
    const violations = validateTerm({ ...draft, id }, terms, Date.now());
    if (violations.length > 0) {
      throw validation(
        tx('server.errors.terms.invalid', 'Dönem bilgileri geçersiz.'),
        violations.map((violation) => ({ field: violation.field, message: violation.message })),
      );
    }
  }

  private async findSettings(): Promise<SettingsRow> {
    const settings = await this.prisma.systemSettings.findUnique({ where: { id: 'settings' } });
    if (!settings) throw notFound(tx('server.entities.systemSettings', 'Sistem ayarları'));
    return settings;
  }

  private writeAudit(
    caller: Caller,
    request: Request,
    action: AuditAction,
    type: string,
    id: string,
    label: string,
    changes: readonly AuditChange[],
  ): Promise<void> {
    return this.audit.write({
      actor: { userId: caller.userId, role: caller.role },
      action,
      target: { type, id, label },
      reason: null,
      changes,
      request,
    });
  }
}

function readTermDraft(body: unknown): TermDraft {
  const raw = (body ?? {}) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  const semester = text(raw['semester']) as Semester;
  return {
    academicYear: text(raw['academicYear']).trim(),
    semester: SEMESTERS.includes(semester) ? semester : 'FALL',
    startDate: text(raw['startDate']).slice(0, 10),
    endDate: text(raw['endDate']).slice(0, 10),
  };
}

function toTerm(row: TermRow): Term {
  return {
    ...row,
    semester: row.semester as Semester,
    startDate: row.startDate.toISOString(),
    endDate: row.endDate.toISOString(),
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toRecord(term: Term): TermRecord {
  return {
    id: term.id,
    academicYear: term.academicYear,
    semester: term.semester,
    startDate: term.startDate,
    endDate: term.endDate,
    archivedAt: term.archivedAt,
  };
}

function toSettings(row: SettingsRow): SystemSettings & { id: string } {
  return { ...row, updatedAt: row.updatedAt.toISOString() };
}
