// modrinth.mjs — Modrinth API ve CDN istemcisi (Node 20 fetch). Testlerde fetch sahte verilir.
// API sınırı IP başına dakikada 300 istek: sürümler 100'lük gruplarla tek istekte sorulur, jar'lar sırayla iner.
import { createHash } from 'node:crypto';
import { MAX_FILE, safeUrl } from './manifest.mjs';

const API = 'https://api.modrinth.com/v2/';
const UA = 'omer-faruk-g/PPL-Catalog (GitHub Actions dogrulayici)';

export function modrinth(fetchImpl = globalThis.fetch) {
  async function getJson(url) {
    const r = await fetchImpl(url, { headers: { 'User-Agent': UA }, redirect: 'error' });
    if (!r.ok) throw new Error(`Modrinth API HTTP ${r.status}`);
    return r.json();
  }
  return {
    // id -> sürüm nesnesi (bulunamayan kimlik haritada olmaz)
    async versions(ids) {
      const out = new Map();
      for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100);
        const list = await getJson(`${API}versions?ids=${encodeURIComponent(JSON.stringify(chunk))}`);
        for (const v of list) out.set(v.id, v);
      }
      return out;
    },
    // id -> proje başlığı
    async titles(ids) {
      const out = new Map();
      for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100);
        const list = await getJson(`${API}projects?ids=${encodeURIComponent(JSON.stringify(chunk))}`);
        for (const p of list) out.set(p.id, p.title);
      }
      return out;
    },
    // Jar'ı belleğe indirir (diske ya da depoya yazılmaz) ve özetlerini döndürür. Yönlendirme kabul edilmez.
    async hashFile(mod) {
      const bad = safeUrl(mod);
      if (bad) throw new Error(bad);
      const r = await fetchImpl(mod.url, { headers: { 'User-Agent': UA }, redirect: 'error' });
      if (!r.ok) throw new Error(`${mod.file}: indirilemedi (HTTP ${r.status})`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > MAX_FILE) throw new Error(`${mod.file}: dosya çok büyük`);
      const h = (a) => createHash(a).update(buf).digest('hex');
      return { size: buf.length, sha1: h('sha1'), sha512: h('sha512'), sha256: h('sha256') };
    },
  };
}

export const loaderOk = (loaders, loader) => loaders.includes(loader) || (loader === 'quilt' && loaders.includes('fabric'));
