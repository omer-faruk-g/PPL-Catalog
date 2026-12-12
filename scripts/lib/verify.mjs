// verify.mjs — çevrimiçi doğrulama: gönderim kodunu tam manifeste çevirir (resolveSubmission) ve var olan bir
// manifesti Modrinth'e karşı yeniden denetler (verifyManifest). Her jar indirilir; boyut, SHA-1 ve SHA-512 Modrinth'in
// değerleriyle, SHA-256 manifestle karşılaştırılır. Jar'lar yalnızca bellekte tutulur, hiçbir yere yazılmaz.
import { checkManifest, packId, safeUrl, validFile } from './manifest.mjs';
import { loaderOk } from './modrinth.mjs';

function pickFile(v, prefix) {
  const files = (v.files ?? []).filter((f) => String(f.hashes?.sha512 ?? '').toLowerCase().startsWith(prefix));
  return files.length === 1 ? files[0] : null;
}

// sub: parseSubmitCode çıktısı, author: Issue'yu açan GitHub kullanıcısı (gönderenin beyanı değil).
export async function resolveSubmission(sub, author, mr) {
  const errors = [];
  const vers = await mr.versions(sub.versions.map((v) => v.version));
  const mods = [];
  for (const want of sub.versions) {
    const v = vers.get(want.version);
    if (!v) { errors.push(`Modrinth'te sürüm yok: ${want.version}`); continue; }
    if (v.project_id !== want.project) { errors.push(`sürüm ${want.version} başka bir projeye ait`); continue; }
    if (!(v.game_versions ?? []).includes(sub.mc)) { errors.push(`${v.name ?? want.version}: Minecraft ${sub.mc} ile uyumlu değil`); continue; }
    if (!loaderOk(v.loaders ?? [], sub.loader)) { errors.push(`${v.name ?? want.version}: ${sub.loader} ile uyumlu değil`); continue; }
    const f = pickFile(v, want.prefix);
    if (!f) { errors.push(`${want.version}: SHA-512 öneki hiçbir dosyayla eşleşmedi`); continue; }
    const m = {
      name: '', project: v.project_id, version: v.id, file: f.filename, url: f.url, size: f.size,
      sha1: String(f.hashes.sha1).toLowerCase(), sha512: String(f.hashes.sha512).toLowerCase(), sha256: '',
    };
    const bad = safeUrl(m) ?? (validFile(m.file) ? null : `geçersiz dosya adı: ${m.file}`);
    if (bad) { errors.push(bad); continue; }
    mods.push(m);
  }
  if (errors.length) return { errors };
  const titles = await mr.titles([...new Set(mods.map((m) => m.project))]);
  for (const m of mods) {
    m.name = String(titles.get(m.project) ?? m.file).slice(0, 64);
    const h = await mr.hashFile(m);
    if (h.size !== m.size || h.sha1 !== m.sha1 || h.sha512 !== m.sha512) errors.push(`${m.file}: CDN dosyası Modrinth kaydıyla uyuşmuyor`);
    m.sha256 = h.sha256;
  }
  const pack = {
    format: 'ppl-pack/1', id: packId(sub.name, author), name: sub.name, author: String(author), description: sub.description ?? '',
    tag: sub.tag, mc: sub.mc, loader: sub.loader, loaderVersion: sub.loaderVersion ?? '',
    settings: { xmxMb: sub.xmxMb, hud: sub.hud, quick: sub.quick }, bench: sub.bench, mods,
  };
  errors.push(...checkManifest(pack));
  return { pack, errors };
}

// broken: Modrinth sürümü sildiyse ya da dosya değiştiyse true (paket katalogda "bozuk" görünür). Ağ hatası fırlatır.
export async function verifyManifest(pack, mr, { download = true } = {}) {
  const errors = checkManifest(pack);
  if (errors.length) return { errors, broken: false };
  const vers = await mr.versions(pack.mods.map((m) => m.version));
  let broken = false;
  for (const m of pack.mods) {
    const v = vers.get(m.version);
    const f = v?.files?.find((x) => String(x.hashes?.sha512 ?? '').toLowerCase() === m.sha512);
    if (!v || !f) { errors.push(`${m.file}: Modrinth'te artık yok`); broken = true; continue; }
    if (v.project_id !== m.project || f.url !== m.url || f.size !== m.size || String(f.hashes.sha1).toLowerCase() !== m.sha1)
      errors.push(`${m.file}: manifest Modrinth kaydıyla uyuşmuyor`);
    if (!(v.game_versions ?? []).includes(pack.mc)) errors.push(`${m.file}: Minecraft ${pack.mc} ile uyumlu değil`);
    if (!download) continue;
    const h = await mr.hashFile(m);
    if (h.size !== m.size || h.sha1 !== m.sha1 || h.sha512 !== m.sha512 || h.sha256 !== m.sha256)
      errors.push(`${m.file}: indirilen dosyanın özeti tutmuyor`);
  }
  return { errors, broken };
}
