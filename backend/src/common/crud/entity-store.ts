/**
 * Prisma tablosu ile frontend modeli arasındaki ince köprü.
 *
 * Frontend modelleri tarihleri ISO metni olarak taşır (`createdAt: string`);
 * veritabanı `timestamp` tutar. Çeviri yalnızca burada yapılır — servisler
 * her zaman frontend'in gördüğü şekille (`Program`, `Course`…) çalışır.
 *
 * İyimser kilitleme veritabanı seviyesindedir: `replace` yalnızca satırın sürümü
 * beklenen sürümse yazar. Okuma ile yazma arasında başkası kaydı değiştirdiyse
 * hiçbir satır güncellenmez ve çağıran 409 döner — değişiklik sessizce ezilmez.
 */

/** Prisma model delegesinin burada kullanılan kısmı (`prisma.program` gibi). */
export interface ModelDelegate {
  findMany(args?: object): Promise<object[]>;
  findUnique(args: { where: { id: string } }): Promise<object | null>;
  create(args: { data: object }): Promise<object>;
  updateMany(args: { where: object; data: object }): Promise<{ count: number }>;
  delete(args: { where: { id: string } }): Promise<object>;
}

export interface VersionedEntity {
  readonly id: string;
  readonly version: number;
}

export class EntityStore<T extends VersionedEntity> {
  constructor(
    private readonly delegate: ModelDelegate,
    /** Modelde ISO metni, veritabanında `timestamp` olan alanlar. */
    private readonly dateFields: readonly (keyof T & string)[],
  ) {}

  /**
   * Tüm kayıtlar, kimliğe göre artan sırada.
   *
   * Bu "temel sıra" önemlidir: liste sıralaması kararlıdır (stable), yani eşit
   * sıralama anahtarına sahip kayıtlar bu sırada kalır; kazanım grafiği de
   * düğümleri bu sırayla dizer. Seed kimlikleri sıralı olduğu için (`out_001`…)
   * kimlik sırası mock'un seed sırasıyla birebir aynıdır (eşdeğerlik testi:
   * `scripts/parity.ts`). Ayrıca belirleyicidir: sayfalar arası tutarlıdır.
   */
  async all(where: object = {}): Promise<T[]> {
    const rows = await this.delegate.findMany({ where, orderBy: { id: 'asc' } });
    return rows.map((row) => this.toEntity(row));
  }

  async findById(id: string): Promise<T | null> {
    const row = await this.delegate.findUnique({ where: { id } });
    return row ? this.toEntity(row) : null;
  }

  async insert(item: T): Promise<void> {
    await this.delegate.create({ data: this.toRow(item) });
  }

  /** `false`: kayıt bu arada değişmiş (ya da silinmiş); hiçbir şey yazılmadı. */
  async replace(item: T, expectedVersion: number): Promise<boolean> {
    const { id: _id, ...data } = this.toRow(item);
    const { count } = await this.delegate.updateMany({
      where: { id: item.id, version: expectedVersion },
      data,
    });
    return count === 1;
  }

  async remove(id: string): Promise<void> {
    await this.delegate.delete({ where: { id } });
  }

  toEntity(row: object): T {
    const entity: Record<string, unknown> = { ...row };
    for (const field of this.dateFields) {
      const value = entity[field];
      entity[field] = value instanceof Date ? value.toISOString() : (value ?? null);
    }
    return entity as T;
  }

  private toRow(item: T): Record<string, unknown> & { id: string } {
    const row: Record<string, unknown> = { ...(item as object) };
    for (const field of this.dateFields) {
      const value = row[field];
      row[field] = typeof value === 'string' ? new Date(value) : (value ?? null);
    }
    return row as Record<string, unknown> & { id: string };
  }
}

/** Katalog varlıklarının ortak tarih alanları. */
export const PUBLISHABLE_DATE_FIELDS = ['createdAt', 'updatedAt', 'publishedAt', 'archivedAt'] as const;
