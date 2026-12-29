import { richTextLength, sanitizeRichText } from './rich-text.js';

/** Sunucuda (jsdom) temizleyicinin tarayıcıyla aynı davrandığının kontrolü. */
describe('sanitizeRichText (sunucu)', () => {
  it('biçimlendirmeyi korur — DOMParser yokken olduğu gibi her şeyi sökmez', () => {
    const html = '<p>Merhaba <strong>dünya</strong></p><ul><li>bir</li></ul>';
    expect(sanitizeRichText(html)).toBe(html);
  });

  it('olay özniteliklerini ve tehlikeli şemaları temizler', () => {
    const result = sanitizeRichText('<p onclick="x()">A</p><a href="javascript:alert(1)">B</a>');
    expect(result).not.toContain('onclick');
    expect(result).not.toContain('javascript:');
  });

  it('sökülen etiketin içindeki etiketleri de temizler', () => {
    const result = sanitizeRichText('<div><img src="x" onerror="alert(1)"></div>');
    expect(result).not.toContain('onerror');
  });

  it('script içeriğini çalıştırılabilir bırakmaz', () => {
    expect(sanitizeRichText('<script>alert(1)</script><p>ok</p>')).not.toContain('<script');
  });

  it('uzunluğu düz metin üzerinden ölçer', () => {
    expect(richTextLength('<p><strong>Merhaba</strong></p>')).toBe(7);
  });
});
