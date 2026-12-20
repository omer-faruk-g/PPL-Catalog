// index.mjs — packs/*.pplpack.json'dan catalog-index.json üretir. Launcher index'teki SHA-256 ile manifestin
// değişmediğini doğrular; bu yüzden özet her zaman depodaki dosyanın baytlarından hesaplanır.
import { summarize } from './fps.mjs';
import { parseManifest, sha256 } from './manifest.mjs';

// files: [{ name: 'x.pplpack.json', text, updated: 'YYYY-MM-DD' }], status: id -> 'ok' | 'broken'
// fps (v7.7): id -> fps/<id>.json içeriği (topluluk ölçümleri); pakete ekran kartı başına medyan satırları yazılır.
export function buildIndex(files, status = new Map(), now = new Date(), fps = new Map()) {
  const packs = [], errors = [];
  for (const f of files) {
    const { pack, errors: e } = parseManifest(f.text);
    if (e.length) { errors.push(`${f.name}: ${e.join('; ')}`); continue; }
    if (f.name !== `${pack.id}.pplpack.json`) { errors.push(`${f.name}: dosya adı paket kimliğiyle aynı olmalı`); continue; }
    const entry = {
      id: pack.id, name: pack.name, author: pack.author ?? '', tag: pack.tag, mc: pack.mc, loader: pack.loader ?? 'fabric',
      mods: pack.mods.length, manifest: `packs/${f.name}`, sha256: sha256(Buffer.from(f.text, 'utf8')),
      bytes: Buffer.byteLength(f.text), updated: f.updated, status: status.get(pack.id) ?? 'ok',
    };
    if (pack.bench?.avgFps > 0) entry.bench = { avgFps: pack.bench.avgFps, low1Fps: pack.bench.low1Fps ?? 0, gpu: pack.bench.gpu ?? '' };
    const rows = fps.has(pack.id) ? summarize(fps.get(pack.id)) : [];
    if (rows.length) entry.fps = rows;
    packs.push(entry);
  }
  packs.sort((a, b) => (a.updated === b.updated ? a.id.localeCompare(b.id) : a.updated < b.updated ? 1 : -1));
  const index = { format: 'ppl-catalog/1', updated: now.toISOString().slice(0, 19) + 'Z', packs };
  return { index, errors };
}

// Yalnızca "updated" alanı farklıysa yeni dosya yazılmaz (gereksiz commit olmasın).
export function sameIndex(a, b) {
  return JSON.stringify({ ...a, updated: '' }) === JSON.stringify({ ...b, updated: '' });
}

export const indexText = (index) => JSON.stringify(index, null, 1) + '\n';
