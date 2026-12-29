import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import type { Request } from 'express';

import type { RoleDefinition, SystemSettings, User } from '../../generated/prisma/client.js';
import { ROLES, ROLE_PERMISSIONS } from '../permissions.js';
import { TokenService } from '../token.service.js';

/** Testlerde veritabanı yerine kullanılan bellek içi sahteler. */

export const PASSWORD = 'demo1234';
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 4);

export function makeUser(overrides: Partial<User> = {}): User {
  const now = new Date('2026-01-01T00:00:00Z');
  return {
    id: 'usr_001',
    fullName: 'Ayşe Yılmaz',
    email: 'ayse@adaptif.dev',
    username: 'ayse',
    department: 'Bilgisayar',
    passwordHash: PASSWORD_HASH,
    avatarUrl: null,
    roles: ['INSTRUCTOR', 'ASSESSMENT_SPECIALIST'],
    primaryRole: 'INSTRUCTOR',
    title: 'Dr.',
    programId: 'prg_001',
    courseIds: ['crs_001'],
    cohortIds: [],
    state: 'ACTIVE',
    lastLoginAt: null,
    failedLoginCount: 0,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    version: 1,
    ...overrides,
  };
}

export function roleDefinitions(): RoleDefinition[] {
  const now = new Date();
  return ROLES.map((role, index) => ({
    id: `rol_${index}`,
    key: role,
    name: role,
    description: '',
    permissions: [...ROLE_PERMISSIONS[role]],
    system: true,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    version: 1,
  }));
}

export class FakeUsers {
  readonly users = new Map<string, User>();

  constructor(...users: User[]) {
    for (const user of users) this.users.set(user.id, user);
  }

  async findById(id: string) {
    return this.users.get(id) ?? null;
  }

  async findByLogin(identifier: string) {
    const lower = identifier.toLowerCase();
    return (
      [...this.users.values()].find(
        (user) => user.email.toLowerCase() === lower || user.username.toLowerCase() === lower,
      ) ?? null
    );
  }

  async recordLoginResult(user: User, success: boolean, at: Date) {
    const current = this.users.get(user.id)!;
    this.users.set(user.id, {
      ...current,
      failedLoginCount: success ? 0 : current.failedLoginCount + 1,
      lastLoginAt: success ? at : current.lastLoginAt,
    });
  }
}

export class FakeSystem {
  definitions = roleDefinitions();
  loginAttempts = 5;

  async settings() {
    return { id: 'settings', loginAttempts: this.loginAttempts } as SystemSettings;
  }

  async roleDefinitions() {
    return this.definitions;
  }
}

export class FakeAudit {
  readonly entries: { action: string; success?: boolean }[] = [];

  async write(entry: { action: string; success?: boolean }) {
    this.entries.push(entry);
  }
}

export class FakePrisma {
  readonly loginEvents: { userId: string; success: boolean }[] = [];

  loginEvent = {
    create: async ({ data }: { data: { userId: string; success: boolean } }) => {
      this.loginEvents.push(data);
    },
  };
}

export function tokenService(): TokenService {
  const config = { get: () => '12' } as unknown as ConfigService;
  return new TokenService(new JwtService({ secret: 'test-secret' }), config);
}

export function fakeRequest(headers: Record<string, string> = {}): Request {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' },
    header: (name: string) => lower[name.toLowerCase()],
  } as unknown as Request;
}
