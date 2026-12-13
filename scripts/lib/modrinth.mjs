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
    // Jar'ı akış halinde okuyup özetler (diske ya da depoya yazılmaz, bellekte tutulmaz). Yönlendirme kabul edilmez.
    // v6.2: beyan edilen boyutun (en çok MAX_FILE) ötesi okunmaz; dev ya da sonsuz yanıt botu tüketemez.
    async hashFile(mod) {
      const bad = safeUrl(mod);
      if (bad) throw new Error(bad);
      const limit = Math.min(Number(mod.size) > 0 ? Number(mod.size) : MAX_FILE, MAX_FILE);
      const r = await fetchImpl(mod.url, { headers: { 'User-Agent': UA }, redirect: 'error' });
      if (!r.ok) throw new Error(`${mod.file}: indirilemedi (HTTP ${r.status})`);
      // Sınırı aşan yanıt okunmaz; boyut tutmadığı için çağıran "uyuşmuyor" der (ağ hatası değil).
      const tooBig = (n) => ({ size: n, sha1: '', sha512: '', sha256: '', tooBig: true });
      const declared = Number(r.headers?.get?.('content-length') ?? 0);
      if (declared > limit) { await r.body?.cancel?.().catch(() => {}); return tooBig(declared); }
      const hs = ['sha1', 'sha512', 'sha256'].map((a) => createHash(a));
      let size = 0;
      const reader = r.body?.getReader?.();
      if (reader) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > limit) { await reader.cancel().catch(() => {}); return tooBig(size); }
          for (const x of hs) x.update(value);
        }
      }
      const [sha1, sha512, sha256] = hs.map((x) => x.digest('hex'));
      return { size, sha1, sha512, sha256 };
    },
  };
}

export const loaderOk = (loaders, loader) => loaders.includes(loader) || (loader === 'quilt' && loaders.includes('fabric'));
