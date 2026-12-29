/**
 * Sunucu tarafı zengin metin temizleyicisi.
 *
 * Kural frontend'le ortaktır (`shared/utils/rich-text.util.ts`) ve tarayıcının
 * `DOMParser`'ına dayanır. Node'da `DOMParser` yoktur; o durumda ortak kod tüm
 * etiketleri söker (güvenli ama biçimlendirme kaybolur). Bu modül jsdom'un
 * standart HTML ayrıştırıcısını sağlar: sunucu, tarayıcıyla AYNI ağacı kurar ve
 * aynı izin listesini uygular.
 *
 * Neden basit bir ayrıştırıcı değil? Temizleyici ile tarayıcının HTML'i farklı
 * yorumlaması (parser differential) temizleyiciyi atlatmanın klasik yoludur.
 *
 * Temizleyiciyi kullanan her modül bu dosyadan import eder; böylece polyfill
 * hiçbir giriş noktasında unutulamaz.
 */
import { JSDOM } from 'jsdom';

const globals = globalThis as { DOMParser?: unknown };
globals.DOMParser ??= new JSDOM('').window.DOMParser;

export { richTextLength, sanitizeRichText, toPlainText } from '../../shared/shared/utils/rich-text.util.js';
