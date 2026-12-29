import type { Request } from 'express';

import { inList } from '../../shared/core/api/mock/db/query-engine.js';
import { createCaller } from '../../auth/caller.js';
import { HttpError, businessRule } from '../errors/api-exception.js';
import { CrudService, StatefulEntity } from './crud.service.js';
import type { EntityStore } from './entity-store.js';

interface Item extends StatefulEntity {
  readonly name: string;
}

function item(overrides: Partial<Item> = {}): Item {
  return {
    id: 'itm_1',
    name: 'Çalışma',
    state: 'DRAFT',
    version: 1,
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedBy: 'usr_x',
    publishedAt: null,
    archivedAt: null,
    ...overrides,
  };
}

/** Bellek içi store: veritabanındaki sürüm kontrolünü de taklit eder. */
class MemoryStore {
  readonly rows = new Map<string, Item>();
  async all() {
    return [...this.rows.values()];
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async insert(value: Item) {
    this.rows.set(value.id, value);
  }
  async replace(value: Item, expectedVersion: number) {
    if (this.rows.get(value.id)?.version !== expectedVersion) return false;
    this.rows.set(value.id, value);
    return true;
  }
  async remove(id: string) {
    this.rows.delete(id);
  }
}

const caller = createCaller({
  userId: 'usr_1',
  role: 'PROGRAM_MANAGER',
  permissions: [],
  courseIds: [],
  cohortIds: [],
  programId: null,
});
const request = { header: () => undefined, ip: '::1', socket: {} } as unknown as Request;

function setup(options: { publishable?: boolean; visible?: (item: Item) => boolean } = {}) {
  const store = new MemoryStore();
  const audits: { action: string; changes?: unknown; reason?: unknown }[] = [];
  let recalculations = 0;

  const service = new CrudService<Item>(
    {
      store: store as unknown as EntityStore<Item>,
      entityLabel: 'Kayıt',
      auditType: 'Item',
      query: () => ({
        searchable: (row) => [row.name],
        filters: { state: inList<Item>((row) => row.state) },
        defaultSort: { field: 'name', direction: 'asc' },
      }),
      scope: (_, row) => options.visible?.(row) ?? true,
      labelOf: (row) => row.name,
      create: async (body, who, now) =>
        item({ id: 'itm_new', name: (body as { name: string }).name, updatedBy: who.userId, updatedAt: now.toISOString() }),
      update: async (existing, body, who) => ({
        ...existing,
        name: (body as { name: string }).name,
        version: existing.version + 1,
        updatedBy: who.userId,
      }),
      changesOf: (before, after) =>
        before.name === after.name ? [] : [{ field: 'name', label: 'Ad', oldValue: before.name, newValue: after.name }],
      assertPublishable: async () => {
        if (options.publishable === false) throw businessRule('Yayınlanamaz.');
      },
      auditActions: {
        created: 'program.created',
        updated: 'program.updated',
        deleted: 'program.deleted',
        transition: () => 'program.published',
      },
      afterChange: async () => {
        recalculations++;
      },
    },
    { write: async (entry: { action: string }) => void audits.push(entry) } as never,
  );

  return { service, store, audits, recalculations: () => recalculations };
}

async function failure(promise: Promise<unknown>): Promise<HttpError> {
  const error = await promise.then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(HttpError);
  return error as HttpError;
}

describe('CrudService', () => {
  it('liste: Türkçe karakter duyarsız arar ve kapsam dışını hiç döndürmez', async () => {
    const { service, store } = setup({ visible: (row) => row.id !== 'itm_hidden' });
    await store.insert(item({ id: 'itm_1', name: 'Öğrenci İşleri' }));
    await store.insert(item({ id: 'itm_hidden', name: 'Ogrenci gizli' }));

    const page = await service.list(caller, { page: 1, size: 10, search: 'ogrenci', sort: null, filters: {} });
    expect(page.items.map((row) => row.id)).toEqual(['itm_1']);
    expect(page.total).toBe(1);
  });

  it('oluşturma: kaydeder, sayaçları yeniler, denetime yazar', async () => {
    const { service, store, audits, recalculations } = setup();
    const created = await service.create(caller, { name: 'Yeni' }, request);

    expect(store.rows.get(created.id)?.name).toBe('Yeni');
    expect(recalculations()).toBe(1);
    expect(audits.map((entry) => entry.action)).toEqual(['program.created']);
  });

  it('kapsam dışındaki kayda erişim 403', async () => {
    const { service, store } = setup({ visible: () => false });
    await store.insert(item());
    expect((await failure(service.get(caller, 'itm_1'))).status).toBe(403);
  });

  it('olmayan kayıt 404', async () => {
    const { service } = setup();
    const error = await failure(service.get(caller, 'yok'));
    expect(error.status).toBe(404);
    expect(error.message).toBe('Kayıt bulunamadı.');
  });

  it('yayındaki kayıt düzenlenemez (BR-21)', async () => {
    const { service, store } = setup();
    await store.insert(item({ state: 'PUBLISHED' }));

    const error = await failure(service.update(caller, 'itm_1', { name: 'x' }, request));
    expect(error.status).toBe(422);
    expect(error.message).toContain('Önce taslağa geri alın');
  });

  it('istemcinin sürümü eskiyse 409 (BR-09)', async () => {
    const { service, store } = setup();
    await store.insert(item({ version: 3 }));

    const error = await failure(service.update(caller, 'itm_1', { name: 'x', expectedVersion: 2 }, request));
    expect(error.status).toBe(409);
    expect(error.details).toEqual({ expectedVersion: 2, actualVersion: 3 });
  });

  it('okuma ile yazma arasında kayıt değişirse 409 ve hiçbir şey yazılmaz', async () => {
    const { service, store } = setup();
    await store.insert(item());
    const original = store.replace.bind(store);
    store.replace = async (value, expected) => {
      store.rows.set('itm_1', item({ version: 9 })); // başka biri araya girdi
      return original(value, expected);
    };

    expect((await failure(service.update(caller, 'itm_1', { name: 'x' }, request))).status).toBe(409);
    expect(store.rows.get('itm_1')?.name).toBe('Çalışma');
  });

  it('güncelleme yalnızca değişiklik varsa denetime yazar', async () => {
    const { service, store, audits } = setup();
    await store.insert(item());

    await service.update(caller, 'itm_1', { name: 'Çalışma' }, request);
    expect(audits).toHaveLength(0);

    await service.update(caller, 'itm_1', { name: 'Yeni ad' }, request);
    expect(audits).toEqual([expect.objectContaining({ action: 'program.updated' })]);
  });

  it('yalnızca taslak silinebilir', async () => {
    const { service, store } = setup();
    await store.insert(item({ state: 'REVIEW' }));
    expect((await failure(service.remove(caller, 'itm_1', request))).status).toBe(422);

    await store.insert(item({ id: 'itm_2' }));
    await service.remove(caller, 'itm_2', request);
    expect(store.rows.has('itm_2')).toBe(false);
  });

  it('geçersiz durum geçişini reddeder', async () => {
    const { service, store } = setup();
    await store.insert(item({ state: 'ARCHIVED' }));
    expect((await failure(service.transition(caller, 'itm_1', { state: 'PUBLISHED' }, request))).status).toBe(422);
  });

  it('hedef durum yoksa 400', async () => {
    const { service, store } = setup();
    await store.insert(item());
    expect((await failure(service.transition(caller, 'itm_1', {}, request))).status).toBe(400);
  });

  it('yayın öncesi iş kuralı çalışır', async () => {
    const { service, store } = setup({ publishable: false });
    await store.insert(item({ state: 'REVIEW' }));
    const error = await failure(service.transition(caller, 'itm_1', { state: 'PUBLISHED' }, request));
    expect(error.message).toBe('Yayınlanamaz.');
  });

  it('yayına alma: sürüm artar, tarih ve gerekçe kaydedilir', async () => {
    const { service, store, audits } = setup();
    await store.insert(item({ state: 'REVIEW' }));

    const published = await service.transition(caller, 'itm_1', { state: 'PUBLISHED', reason: '  onaylandı ' }, request);

    expect(published).toMatchObject({ state: 'PUBLISHED', version: 2, updatedBy: 'usr_1' });
    expect(published.publishedAt).not.toBeNull();
    expect(audits[0]).toMatchObject({
      reason: 'onaylandı',
      changes: [{ field: 'state', label: 'Durum', oldValue: 'İncelemede', newValue: 'Yayında' }],
    });
  });
});
