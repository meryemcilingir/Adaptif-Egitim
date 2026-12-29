import { Controller, Get, Query } from '@nestjs/common';

import { RequirePermissions } from '../auth/decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';

const byName = (a: string, b: string) => a.localeCompare(b, 'tr-TR');

/**
 * Form ve filtre açılır listeleri için referans uçları — mock `catalog.handlers.ts`.
 * Yalnızca seçim için gereken alanlar döner; öğrenci listesi, parola gibi alanlar taşınmaz.
 */
@Controller()
@RequirePermissions('course:read')
export class ReferenceController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('terms')
  async terms() {
    const terms = await this.prisma.term.findMany({ orderBy: { id: 'asc' } });
    return terms.map((term) => ({
      ...term,
      startDate: term.startDate.toISOString(),
      endDate: term.endDate.toISOString(),
      archivedAt: term.archivedAt?.toISOString() ?? null,
      createdAt: term.createdAt.toISOString(),
      updatedAt: term.updatedAt.toISOString(),
    }));
  }

  @Get('cohorts')
  async cohorts(@Query('programId') programId?: string) {
    const cohorts = await this.prisma.cohort.findMany({
      where: programId ? { programId } : {},
      orderBy: { id: 'asc' },
    });
    return cohorts
      .map((cohort) => ({
        id: cohort.id,
        name: cohort.name,
        programId: cohort.programId,
        termId: cohort.termId,
        studentCount: cohort.studentIds.length,
      }))
      .sort((a, b) => byName(a.name, b.name));
  }

  @Get('staff')
  async staff(@Query('role') role?: string) {
    const users = await this.prisma.user.findMany({ where: { state: 'ACTIVE' }, orderBy: { id: 'asc' } });
    return users
      .filter((user) => !role || (user.roles as string[]).includes(role))
      .map((user) => ({
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        primaryRole: user.primaryRole,
        title: user.title,
      }))
      .sort((a, b) => byName(a.fullName, b.fullName));
  }
}
