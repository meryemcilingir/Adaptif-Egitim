import { Collection } from '../shared/core/api/mock/db/collection.js';
import type { CollectionName, DbSchema } from '../shared/core/api/mock/db/db-schema.js';
import type { FakeDb } from '../shared/core/api/mock/db/fake-db.js';

export type RequestDbData = Partial<{ [K in CollectionName]: readonly DbSchema[K][number][] }>;

/**
 * İstek başına küçük, salt okunur bellek-içi veritabanı.
 *
 * Mock'un bazı derleyicileri (doğru cevap ayıklama, cevabı metne çevirme,
 * çakışma tespiti) `FakeDb` alır. Bunları yeniden yazmak yerine ortak koddan
 * kullanırız; onlara yalnızca BU İSTEĞİN gerektirdiği satırları — örneğin
 * sınavın bağlı olduğu soru sürümlerini — içeren bir veritabanı veririz.
 * Tüm tablo hiçbir zaman belleğe yüklenmez.
 *
 * Yazma YAPILMAZ: derleyiciler yalnızca okur; kalıcı değişiklik Prisma ile yapılır.
 */
export function requestDb(data: RequestDbData): FakeDb {
  const collections = new Map<CollectionName, Collection<never>>();

  return {
    collection(name) {
      let collection = collections.get(name);
      if (!collection) {
        collection = new Collection(name, (data[name] ?? []) as never[], () => {
          throw new Error(`requestDb salt okunurdur ('${name}' koleksiyonuna yazılmaya çalışıldı).`);
        });
        collections.set(name, collection);
      }
      return collection as never;
    },
  };
}
