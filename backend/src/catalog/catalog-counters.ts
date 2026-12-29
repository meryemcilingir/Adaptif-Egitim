import { Injectable } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Türetilmiş sayaçlar (program/ders/kazanım) — mock'taki `recalculate*Counters`
 * fonksiyonlarının karşılığı.
 *
 * Sayaçlar her değişiklikten sonra GERÇEK veriden baştan hesaplanır (artırıp
 * azaltmak yerine). Böylece bir hata ya da yarım kalan işlem sayaçları kalıcı
 * olarak bozamaz; bir sonraki değişiklik hepsini düzeltir. Katalog küçük olduğu
 * için her seferinde tüm tabloyu güncellemek ucuzdur — tek SQL cümlesi.
 */
@Injectable()
export class CatalogCounters {
  constructor(private readonly prisma: PrismaService) {}

  /** İçerik değişti: kazanım → ders → program. */
  async afterContentChange(): Promise<void> {
    await this.outcomes();
    await this.afterCourseChange();
  }

  /** Ders ya da kazanım değişti: ders → program. */
  async afterCourseChange(): Promise<void> {
    await this.courses();
    await this.programs();
  }

  async programs(): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE programs p SET
        "courseCount"  = (SELECT count(*) FROM courses c WHERE c."programId" = p.id),
        "outcomeCount" = (SELECT count(*) FROM outcomes o JOIN courses c ON c.id = o."courseId"
                          WHERE c."programId" = p.id),
        "studentCount" = (SELECT COALESCE(sum(cardinality(h."studentIds")), 0) FROM cohorts h
                          WHERE h.id IN (SELECT unnest(c."cohortIds") FROM courses c
                                         WHERE c."programId" = p.id))`;
  }

  async courses(): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE courses c SET
        "outcomeCount"  = (SELECT count(*) FROM outcomes o WHERE o."courseId" = c.id),
        "contentCount"  = (SELECT count(*) FROM contents x WHERE x."courseId" = c.id),
        "enrolledCount" = (SELECT COALESCE(sum(cardinality(h."studentIds")), 0) FROM cohorts h
                           WHERE h.id = ANY (c."cohortIds"))`;
  }

  async outcomes(): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE outcomes o SET
        "contentCount" = (SELECT count(*) FROM contents x WHERE x."outcomeId" = o.id)`;
  }
}
