// submit.mjs — Issue formundaki kısa "gönderim kodu"nu (PPLPACK1) okur. Kod launcher'ın catalog_submit_code çıktısıdır:
//   PPLPACK1 / name= / tag= / mc= / loader= / [loaderVersion=] / xmx= / hud=fps,cps,ping,zoom|- / zoom=<tuş> <kat>
//   q=<tuş|-> <komut> (0-9) / [desc=] / [bench=<ort> <%1> <gpu>] / v=<proje>/<sürüm>/<sha512 ilk 16> (1-150)
// Issue gövdesi güvenilmez veridir: yalnızca bu ayrıştırıcıdan geçer, hiçbir zaman kabuğa verilmez.
import { MAX_MODS, TAGS, modrinthId, oneLine, validCmd, validKey, validMc, validName } from './manifest.mjs';

// Issue formu "### Paket kodu" başlığı altında ```text bloğu üretir; PPLPACK1 satırından blok sonuna kadar alınır.
export function extractCode(body) {
  const lines = String(body ?? '').replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => l.trim() === 'PPLPACK1');
  if (start < 0) return null;
  const out = [];
  for (let i = start; i < lines.length && out.length < 400; i++) {
    const l = lines[i].trim();
    if (l.startsWith('```') || l.startsWith('###')) break;
    if (l) out.push(l);
  }
  return out.join('\n');
}

export function parseSubmitCode(code) {
  const errors = [];
  const sub = { hud: { fps: false, cps: false, ping: false, zoom: false, zoomKey: 'C', zoomFactor: 4 }, quick: [], versions: [] };
  const lines = String(code ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines[0] !== 'PPLPACK1') return { errors: ['gönderim kodu PPLPACK1 ile başlamıyor'] };
  const seen = new Set();
  for (const line of lines.slice(1)) {
    const eq = line.indexOf('=');
    if (eq <= 0) { errors.push(`anlaşılmayan satır: ${line.slice(0, 40)}`); continue; }
    const k = line.slice(0, eq), v = line.slice(eq + 1);
    if (!['q', 'v'].includes(k)) {
      if (seen.has(k)) { errors.push(`${k} iki kez`); continue; }
      seen.add(k);
    }
    switch (k) {
      case 'name': sub.name = v; break;
      case 'tag': sub.tag = v; break;
      case 'mc': sub.mc = v; break;
      case 'loader': sub.loader = v; break;
      case 'loaderVersion': sub.loaderVersion = v; break;
      case 'xmx': sub.xmxMb = /^\d{1,6}$/.test(v) ? Number(v) : NaN; break;
      case 'hud':
        if (v !== '-') for (const x of v.split(',')) {
          if (['fps', 'cps', 'ping', 'zoom'].includes(x)) sub.hud[x] = true;
          else errors.push(`bilinmeyen HUD kutucuğu: ${x}`);
        }
        break;
      case 'zoom': {
        const [key, f] = v.split(' ');
        sub.hud.zoomKey = key, sub.hud.zoomFactor = Number(f);
        break;
      }
      case 'q': {
        const sp = v.indexOf(' ');
        const key = sp < 0 ? v : v.slice(0, sp), cmd = sp < 0 ? '' : v.slice(sp + 1);
        sub.quick.push({ key: key === '-' ? '' : key, cmd });
        break;
      }
      case 'desc': sub.description = oneLine(v, 300); break;
      case 'bench': {
        const m = /^(\d+(?:\.\d+)?) (\d+(?:\.\d+)?) (.*)$/.exec(v);
        if (m) sub.bench = { avgFps: Number(m[1]), low1Fps: Number(m[2]), gpu: oneLine(m[3], 48) };
        else errors.push('benchmark satırı anlaşılmadı');
        break;
      }
      case 'v': {
        const m = /^([A-Za-z0-9]{8})\/([A-Za-z0-9]{8})\/([0-9a-f]{16})$/.exec(v);
        if (!m) errors.push(`geçersiz mod satırı: ${v.slice(0, 40)}`);
        else sub.versions.push({ project: m[1], version: m[2], prefix: m[3] });
        break;
      }
      default: errors.push(`bilinmeyen alan: ${k}`);
    }
  }
  sub.loader ??= 'fabric';
  sub.xmxMb ??= 4096;
  if (!validName(sub.name)) errors.push('geçersiz paket adı (1-40 karakter)');
  if (!TAGS.includes(sub.tag)) errors.push('etiket pvp, survival, smp, lowend ya da mobile olmalı');
  if (!validMc(sub.mc)) errors.push('geçersiz Minecraft sürümü');
  if (!['fabric', 'quilt'].includes(sub.loader)) errors.push('yükleyici fabric ya da quilt olmalı');
  if (sub.loaderVersion !== undefined && !validMc(sub.loaderVersion)) errors.push('geçersiz yükleyici sürümü');
  if (!Number.isInteger(sub.xmxMb) || sub.xmxMb < 1024 || sub.xmxMb > 16384) errors.push('RAM 1024-16384 MB olmalı');
  if (!validKey(sub.hud.zoomKey)) errors.push('geçersiz zoom tuşu');
  if (!(sub.hud.zoomFactor >= 1.5 && sub.hud.zoomFactor <= 50)) errors.push('zoom 1.5-50 olmalı');
  if (sub.quick.length > 9) errors.push('en çok 9 kısa komut');
  for (const c of sub.quick) if (!validCmd(c.cmd) || (c.key && !validKey(c.key))) errors.push(`geçersiz kısa komut: ${c.cmd.slice(0, 40)}`);
  if (sub.versions.length < 1 || sub.versions.length > MAX_MODS) errors.push('mod sayısı 1-150 olmalı');
  const ids = new Set();
  for (const v of sub.versions) {
    if (!modrinthId(v.project) || !modrinthId(v.version)) errors.push('geçersiz Modrinth kimliği');
    if (ids.has(v.version)) errors.push(`aynı sürüm iki kez: ${v.version}`);
    ids.add(v.version);
  }
  return { sub, errors };
}
