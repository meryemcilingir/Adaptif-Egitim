/**
 * Mock'un alan doğrulayıcısı ve gövde okuyucuları (frontend'den aktarılır).
 *
 * `FieldValidator` senkron çalışır: benzersizlik ve referans kontrolleri için
 * gereken veriler servislerde ÖNCEDEN veritabanından okunur, sonra doğrulayıcıya
 * verilir. Kurallar ve mesajlar böylece mock ile birebir aynı kalır.
 */
import { randomUUID } from 'node:crypto';

export {
  FieldValidator,
  readNumber,
  readStringArray,
  readText,
} from '../shared/core/api/mock/handlers/crud/field-validator.js';

/** Türkçe büyük/küçük harf duyarsız kod karşılaştırması (`i/İ`, `ı/I`). */
export function sameCode(a: string, b: string): boolean {
  return a.toLocaleLowerCase('tr-TR') === b.toLocaleLowerCase('tr-TR');
}

/**
 * Yeni kayıt kimliği. Mock zaman damgasını kullanıyordu (`prg_<ms36>`) — aynı
 * milisaniyede iki kayıt çakışabilirdi; burada rastgele bir son ek eklenir.
 */
export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${randomUUID().slice(0, 8)}`;
}
