// pr.mjs — PR kuralları (ağ yok): ikili dosya yasağı, boyut sınırı, sahiplik. validate.mjs pr bunu git çıktısıyla çağırır.
import { parseManifest } from './manifest.mjs';

export const BINARY = /\.(jar|exe|dll|so|dylib|zip|mrpack|class|bin|7z|rar|msi)$/i;
export const MAINTAINERS = ['omer-faruk-g', 'github-actions[bot]'];

// v6.2: değişiklik listesi silme ve yeniden adlandırmayı da içerir. Bakımcı olmayanlar yalnızca packs/*.pplpack.json
// ekleyip değiştirebilir; betik, iş akışı, index ya da başka dosyaya dokunamaz ve paket silemez.
export function prRules(entries, prAuthor, readOld, readNow, sizeOf) {
  const errors = [];
  const maint = MAINTAINERS.includes(prAuthor);
  for (const { status, path: f, from } of entries) {
    if (BINARY.test(f)) errors.push(`ikili dosya eklenemez: ${f}`);
    const m = /^packs\/([a-z0-9-]+)\.pplpack\.json$/.exec(f);
    if (maint) {
      if (status !== 'D' && sizeOf(f) > 512 * 1024) errors.push(`dosya çok büyük: ${f}`);
      continue;
    }
    if (!m) { errors.push(`yalnızca packs/*.pplpack.json değiştirilebilir: ${f}`); continue; }
    if (status === 'D' || status.startsWith('R') || from) { errors.push(`${f}: paket silinemez ya da yeniden adlandırılamaz`); continue; }
    if (sizeOf(f) > 512 * 1024) { errors.push(`dosya çok büyük: ${f}`); continue; }
    let old = null;
    try { old = JSON.parse(readOld(f)); } catch { /* yeni paket */ }
    let now = null;
    try { now = parseManifest(readNow(f)).pack; } catch { /* check adımı ayrıca reddeder */ }
    if (old?.author && old.author.toLowerCase() !== prAuthor.toLowerCase()) errors.push(`${f}: başka bir yapımcının paketi değiştirilemez`);
    if (!now?.author || now.author.toLowerCase() !== prAuthor.toLowerCase()) errors.push(`${f}: author alanı PR yazarıyla aynı olmalı`);
  }
  return errors;
}

