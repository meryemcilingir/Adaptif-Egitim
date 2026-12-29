import type { Request } from 'express';

import type { AuditAction, AuditChange } from '../../shared/core/observability/audit.model.js';
import type { PageRequest, PageResponse } from '../../shared/core/api/page-request.js';
import { runQuery, type QueryConfig } from '../../shared/core/api/mock/db/query-engine.js';
import {
  canTransition,
  isDeletable,
  isEditable,
  label as stateLabel,
  transitionError,
} from '../../shared/features/adaptive-learning/domain/publish-workflow.js';
import type { PublishState } from '../../shared/features/adaptive-learning/models/common.model.js';
import { AuditService } from '../../audit/audit.service.js';
import { Caller } from '../../auth/caller.js';
import {
  businessRule,
  conflict,
  forbidden,
  notFound,
  validation,
} from '../errors/api-exception.js';
import { EntityStore } from './entity-store.js';
import { tx, txEnum, txLower } from '../../shared/core/api/server-text.js';

/**
 * Durum alanı taşıyan varlıklar için ortak CRUD + yayın iş akışı.
 *
 * Mock'taki `createCrudHandlers` fabrikasının sunucu karşılığı: aynı adımlar,
 * aynı sıra, aynı hata mesajları. Varlığa özgü her şey `CrudConfig` ile verilir;
 * burada `if (varlık === 'ders')` gibi dallanma yoktur.
 *
 * İzin kontrolü controller'daki `@RequirePermissions` ile guard'da yapılır;
 * bu servis kapsam, durum, sürüm ve iş kurallarından sorumludur.
 */

export interface StatefulEntity {
  readonly id: string;
  readonly state: PublishState;
  readonly version: number;
  readonly updatedAt: string;
  readonly updatedBy: string;
  readonly publishedAt: string | null;
  readonly archivedAt: string | null;
}

export interface CrudConfig<T extends StatefulEntity> {
  readonly store: EntityStore<T>;
  /** Hata mesajlarındaki tekil ad ("Program", "Ders"…). */
  readonly entityLabel: string;
  /** Denetim kaydındaki hedef tipi. */
  readonly auditType: string;
  /** Liste sorgusu yapılandırması; çağırana özgü filtreler (favorilerim) için kullanıcıyı alır. */
  readonly query: (caller: Caller) => QueryConfig<T> | Promise<QueryConfig<T>>;
  /** Veri kapsamı — kullanıcının göremeyeceği kayıt listeye hiç girmez. */
  readonly scope: (caller: Caller, item: T) => boolean;
  readonly labelOf: (item: T) => string;
  /** Gövdeyi doğrular, yeni kaydı üretir. Doğrulama hatasında fırlatır. */
  readonly create: (body: unknown, caller: Caller, now: Date) => Promise<T>;
  readonly update: (existing: T, body: unknown, caller: Caller, now: Date) => Promise<T>;
  readonly changesOf?: (before: T, after: T) => readonly AuditChange[];
  /** Silmeden önce bütünlük kontrolü (bağlı kayıt varsa engelle). */
  readonly assertDeletable?: (item: T) => Promise<void>;
  /** Yayına almadan önceki iş kuralı kontrolü. */
  readonly assertPublishable?: (item: T) => Promise<void>;
  readonly auditActions: {
    readonly created: AuditAction;
    readonly updated: AuditAction;
    readonly deleted: AuditAction;
    readonly transition: (target: PublishState) => AuditAction;
  };
  /** Türetilmiş verileri (sayaçlar) yeniden hesaplar. */
  readonly afterChange?: () => Promise<void>;
  /**
   * Güncellemede varsayılan "kapsam + yalnızca taslak/inceleme düzenlenebilir"
   * kontrolünün YERİNE çalışır. Yayın kilidi farklı olan varlıklar içindir
   * (blueprint: yayındaki düzenlenebilir, yalnızca arşiv kilitli).
   */
  readonly updateGuard?: (caller: Caller, existing: T) => void;
}

export class CrudService<T extends StatefulEntity> {
  constructor(
    private readonly config: CrudConfig<T>,
    private readonly audit: AuditService,
  ) {}

  async list(caller: Caller, page: PageRequest): Promise<PageResponse<T>> {
    const [items, query] = await Promise.all([this.config.store.all(), this.config.query(caller)]);
    return runQuery(
      items.filter((item) => this.config.scope(caller, item)),
      page,
      query,
    );
  }

  async get(caller: Caller, id: string): Promise<T> {
    const item = await this.find(id);
    this.assertScope(caller, item);
    return item;
  }

  async create(caller: Caller, body: unknown, request: Request): Promise<T> {
    const item = await this.config.create(body, caller, new Date());

    await this.config.store.insert(item);
    await this.config.afterChange?.();
    await this.writeAudit(caller, request, this.config.auditActions.created, item, []);

    return (await this.config.store.findById(item.id)) ?? item;
  }

  async update(caller: Caller, id: string, body: unknown, request: Request): Promise<T> {
    const existing = await this.find(id);

    if (this.config.updateGuard) {
      this.config.updateGuard(caller, existing);
    } else {
      this.assertScope(caller, existing);

      // Yayındaki/arşivlenmiş kayıt doğrudan düzenlenemez (BR-21).
      if (!isEditable(existing.state)) {
        throw businessRule(
          tx(
            'server.errors.crud.lockedState',
            `"${stateLabel(existing.state)}" durumundaki bir ${this.lowerLabel} düzenlenemez. Önce taslağa geri alın.`,
            {
              stateLabel: txEnum('enums.publishState', existing.state, stateLabel(existing.state)),
              lowerLabel: this.lowerLabel,
            },
          ),
          { state: existing.state },
        );
      }
    }

    assertExpectedVersion(body, existing);

    const updated = await this.config.update(existing, body, caller, new Date());
    if (!(await this.config.store.replace(updated, existing.version))) {
      throw versionConflict(existing.version);
    }
    await this.config.afterChange?.();

    const changes = this.config.changesOf?.(existing, updated) ?? [];
    if (changes.length > 0) {
      await this.writeAudit(caller, request, this.config.auditActions.updated, updated, changes);
    }

    return (await this.config.store.findById(id)) ?? updated;
  }

  async remove(caller: Caller, id: string, request: Request): Promise<void> {
    const existing = await this.find(id);
    this.assertScope(caller, existing);

    // Yalnızca hiç yayınlanmamış taslaklar silinebilir; gerisi arşivlenir.
    if (!isDeletable(existing.state)) {
      throw businessRule(
        tx(
          'server.errors.crud.deleteDraftOnly',
          `Yalnızca taslak durumdaki kayıtlar silinebilir. "${stateLabel(existing.state)}" durumundaki bir ${this.lowerLabel} için arşivleme kullanın.`,
          {
            stateLabel: txEnum('enums.publishState', existing.state, stateLabel(existing.state)),
            lowerLabel: this.lowerLabel,
          },
        ),
        { state: existing.state },
      );
    }

    await this.config.assertDeletable?.(existing);

    await this.config.store.remove(existing.id);
    await this.config.afterChange?.();
    await this.writeAudit(caller, request, this.config.auditActions.deleted, existing, []);
  }

  async transition(caller: Caller, id: string, body: unknown, request: Request): Promise<T> {
    const existing = await this.find(id);
    this.assertScope(caller, existing);

    const { state: target, reason } = (body ?? {}) as { state?: unknown; reason?: unknown };
    if (!target)
      throw validation(tx('server.errors.crud.targetMissing', 'Hedef durum belirtilmedi.'));

    const to = target as PublishState;
    // Geçersiz geçiş: kullanıcıya hangi geçişlerin mümkün olduğu söylenir.
    if (!canTransition(existing.state, to)) {
      throw businessRule(transitionError(existing.state, to), { from: existing.state, to });
    }

    if (to === 'PUBLISHED') await this.config.assertPublishable?.(existing);

    const now = new Date().toISOString();
    const updated = {
      ...existing,
      state: to,
      version: existing.version + 1,
      updatedAt: now,
      updatedBy: caller.userId,
      publishedAt: to === 'PUBLISHED' ? now : existing.publishedAt,
      archivedAt: to === 'ARCHIVED' ? now : to === 'DRAFT' ? null : existing.archivedAt,
    } as T;

    if (!(await this.config.store.replace(updated, existing.version))) {
      throw versionConflict(existing.version);
    }
    await this.config.afterChange?.();

    await this.writeAudit(
      caller,
      request,
      this.config.auditActions.transition(to),
      updated,
      [
        {
          field: 'state',
          label: 'Durum',
          oldValue: stateLabel(existing.state),
          newValue: stateLabel(to),
        },
      ],
      typeof reason === 'string' && reason.trim() ? reason.trim() : null,
    );

    return (await this.config.store.findById(id)) ?? updated;
  }

  private get lowerLabel(): string {
    return txLower(this.config.entityLabel);
  }

  private async find(id: string): Promise<T> {
    const item = await this.config.store.findById(id);
    if (!item) throw notFound(this.config.entityLabel);
    return item;
  }

  private assertScope(caller: Caller, item: T): void {
    if (!this.config.scope(caller, item)) {
      throw forbidden(
        tx('server.errors.crud.outOfScope', `Bu ${this.lowerLabel} kapsamınız dışında.`, {
          lowerLabel: this.lowerLabel,
        }),
      );
    }
  }

  private writeAudit(
    caller: Caller,
    request: Request,
    action: AuditAction,
    item: T,
    changes: readonly AuditChange[],
    reason: string | null = null,
  ): Promise<void> {
    return this.audit.write({
      actor: { userId: caller.userId, role: caller.role },
      action,
      target: { type: this.config.auditType, id: item.id, label: this.config.labelOf(item) },
      reason,
      changes,
      request,
    });
  }
}

/**
 * İyimser kilitleme: istemci elindeki sürümü gönderir (`expectedVersion`),
 * sunucudaki sürümle uyuşmuyorsa 409 (BR-09).
 */
function assertExpectedVersion(body: unknown, existing: StatefulEntity): void {
  const expected = (body as { expectedVersion?: number } | null)?.expectedVersion;
  if (expected === undefined || expected === existing.version) return;
  throw versionConflict(existing.version, expected);
}

function versionConflict(actualVersion: number, expectedVersion?: number) {
  return conflict(
    tx(
      'server.errors.records.conflict',
      'Bu kayıt siz düzenlerken başka bir yerde değiştirildi. Sayfayı yenileyip değişikliklerinizi tekrar uygulayın.',
    ),
    { expectedVersion: expectedVersion ?? actualVersion, actualVersion },
  );
}

/** İki kayıt arasındaki alan farkları — mock `diffFields` ile aynı biçim. */
export function diffFields<T>(
  before: T,
  after: T,
  fields: readonly { readonly key: keyof T & string; readonly label: string }[],
): AuditChange[] {
  return fields
    .filter((field) => String(before[field.key] ?? '') !== String(after[field.key] ?? ''))
    .map((field) => ({
      field: field.key,
      label: field.label,
      oldValue: formatValue(before[field.key]),
      newValue: formatValue(after[field.key]),
    }));
}

function formatValue(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
}
