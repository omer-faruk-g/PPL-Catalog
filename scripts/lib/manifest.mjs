// manifest.mjs — ppl-pack/1 manifest kuralları ve yazımı. Launcher'daki launcher/src/catalog.cpp ile aynı kurallar:
// biri değişirse öteki de değişmeli (testler iki tarafı aynı örneklerle dener).
import { createHash } from 'node:crypto';

export const TAGS = ['pvp', 'survival', 'smp', 'lowend', 'mobile'];
export const MAX_MODS = 150;
export const MAX_MANIFEST = 96 * 1024;
export const MAX_FILE = 256 * 1024 * 1024;
const NAMED_KEYS = ['LEFT_ALT', 'RIGHT_ALT', 'LEFT_CONTROL', 'RIGHT_CONTROL', 'LEFT_SHIFT', 'RIGHT_SHIFT', 'TAB', 'CAPS_LOCK',
  'GRAVE_ACCENT', 'MOUSE3', 'MOUSE4', 'MOUSE5'];

const CTRL = /[\u0000-\u001f\u007f]/;
export const validId = (s) => typeof s === 'string' && /^[a-z0-9-]{3,64}$/.test(s) && !s.startsWith('-') && !s.endsWith('-');
// v6.2: Windows aygıt adları (CON.jar, com1.jar ...) launcher'da dosya açınca aygıta yazar: reddedilir (secure.cpp ile aynı).
export const windowsDevice = (s) => {
  const base = String(s).split('.')[0].toLowerCase();
  return ['con', 'prn', 'aux', 'nul', 'conin$', 'conout$', 'clock$'].includes(base) || /^(com|lpt)[0-9]$/.test(base);
};
export const validFile = (s) => typeof s === 'string' && /^[A-Za-z0-9._+-]{1,128}$/.test(s) && !s.includes('..') &&
  !s.startsWith('.') && s.length > 4 && s.toLowerCase().endsWith('.jar') && !windowsDevice(s);
export const validMc = (s) => typeof s === 'string' && /^[0-9a-z.-]{1,32}$/.test(s);
export const validName = (s) => typeof s === 'string' && Buffer.byteLength(s) >= 1 && Buffer.byteLength(s) <= 40 && !CTRL.test(s) &&
  !s.startsWith(' ') && !s.endsWith(' ');
export const validAuthor = (s) => typeof s === 'string' && /^[A-Za-z0-9-]{0,39}$/.test(s);
export const validHex = (s, n) => typeof s === 'string' && s.length === n && /^[0-9a-f]+$/.test(s);
export const modrinthId = (s) => typeof s === 'string' && /^[A-Za-z0-9]{8}$/.test(s);

export function validKey(k) {
  if (typeof k !== 'string') return false;
  if (/^[A-Z0-9]$/.test(k)) return true;
  const f = /^F([1-9]|1[0-2])$/.exec(k);
  return Boolean(f) || NAMED_KEYS.includes(k);
}
export const validCmd = (c) => typeof c === 'string' && c.length >= 2 && Buffer.byteLength(c) <= 101 && c[0] === '/' && c[1] !== ' ' &&
  !CTRL.test(c);

// v6.2: paketten gelen kısa komutlar sunucuda oyuncunun yetkisiyle çalışır. Yönetici, ekonomi, mesaj ve yıkıcı komutlar
// pakette olamaz (launcher secure.cpp pack_quick_cmd_safe ve Android Security.unsafePackCommand ile aynı liste).
export const BANNED_CMDS = new Set([
  'op', 'deop', 'ban', 'ban-ip', 'banip', 'pardon', 'pardon-ip', 'kick', 'stop', 'restart', 'reload', 'rl', 'plugman',
  'whitelist', 'save-off', 'save-all', 'difficulty', 'gamerule', 'execute', 'function', 'datapack', 'data', 'fill',
  'clone', 'setblock', 'summon', 'kill', 'clear', 'give', 'item', 'enchant', 'effect', 'attribute', 'scoreboard',
  'tag', 'team', 'trigger', 'tellraw', 'title', 'worldborder', 'forceload', 'setworldspawn', 'spreadplayers',
  'pay', 'eco', 'economy', 'money', 'balance-set', 'sudo', 'lp', 'luckperms', 'perm', 'perms', 'pex', 'permissions',
  'manuadd', 'deluser', 'password', 'changepassword', 'changepass', 'unregister', 'delhome', 'delwarp', 'remove',
  'trust', 'untrust', 'abandonclaim', 'abandonallclaims', 'transferclaim', 'trade', 'sell', 'sellall', 'ah', 'auction',
  'transfer', 'ignore', 'mail', 'msg', 'tell', 'w', 'r', 'reply', 'me', 'say', 'broadcast', 'bc', 'pv', 'vault',
  'console', 'rcon', 'sk', 'skript', 'script', 'js', 'eval',
]);
export function unsafeCmd(c) {
  if (typeof c !== 'string' || c.length < 2 || c[0] !== '/') return 'komut / ile başlamalı';
  if (c.includes('\u00a7')) return '§ biçim kodu';
  let verb = c.slice(1).split(' ')[0].toLowerCase();
  verb = verb.includes(':') ? verb.slice(verb.indexOf(':') + 1) : verb;
  if (!/^[a-z0-9_-]*$/.test(verb)) return 'komut adı yalnızca harf/rakam olmalı';
  return BANNED_CMDS.has(verb) ? `pakette izin verilmeyen komut: /${verb}` : null;
}

// Tek satır, en çok max bayt (UTF-8 karakter ortasından kesilmez).
export function oneLine(s, max) {
  let o = String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  while (Buffer.byteLength(o) > max) o = o.slice(0, -1);
  return o;
}

// Yalnızca https://cdn.modrinth.com/data/<proje>/versions/<sürüm>/<dosya> (dosya adı yüzde kodlu olabilir).
export function safeUrl(m) {
  if (typeof m.url !== 'string') return 'adres yok';
  const re = /^https:\/\/cdn\.modrinth\.com\/data\/([A-Za-z0-9]{8})\/versions\/([A-Za-z0-9]{8})\/([A-Za-z0-9._+%-]+)$/;
  const r = re.exec(m.url);
  if (!r) return `yalnızca https://cdn.modrinth.com kabul edilir: ${m.file}`;
  if (r[1] !== m.project || r[2] !== m.version) return `adres proje/sürüm kimliğiyle uyuşmuyor: ${m.file}`;
  let seg;
  try { seg = decodeURIComponent(r[3]); } catch { return `adresteki dosya adı geçersiz: ${m.file}`; }
  if (seg !== m.file || !validFile(m.file)) return `adresteki dosya adı geçersiz: ${m.file}`;
  return null;
}

const bool = (v, def) => (typeof v === 'boolean' ? v : def);

// Ayrıştırılmış manifesti denetler; hata listesi döner (boş = geçerli).
export function checkManifest(p, bytes = 0) {
  const e = [];
  if (bytes > MAX_MANIFEST) e.push('manifest 96 KB sınırını aşıyor');
  if (!p || typeof p !== 'object') return ['manifest bir JSON nesnesi değil'];
  if (p.format !== 'ppl-pack/1') e.push('bilinmeyen manifest biçimi');
  if (!validId(p.id)) e.push('geçersiz paket kimliği');
  if (!validName(p.name)) e.push('geçersiz paket adı');
  if (!validAuthor(p.author ?? '')) e.push('geçersiz yapımcı adı');
  if (!TAGS.includes(p.tag)) e.push(`bilinmeyen etiket: ${p.tag}`);
  if (!validMc(p.mc)) e.push('geçersiz Minecraft sürümü');
  if (!['fabric', 'quilt'].includes(p.loader ?? 'fabric')) e.push(`desteklenmeyen yükleyici: ${p.loader}`);
  if (p.loaderVersion && !validMc(p.loaderVersion)) e.push('geçersiz yükleyici sürümü');
  const s = p.settings ?? {};
  const xmx = s.xmxMb ?? 4096;
  if (!Number.isInteger(xmx) || xmx < 1024 || xmx > 16384) e.push('RAM 1024-16384 MB olmalı');
  const h = s.hud ?? {};
  if (!validKey(h.zoomKey ?? 'C')) e.push('geçersiz zoom tuşu');
  const zf = h.zoomFactor ?? 4;
  if (!(zf >= 1.5 && zf <= 50)) e.push('zoom 1.5-50 olmalı');
  const quick = s.quick ?? [];
  if (!Array.isArray(quick) || quick.length > 9) e.push('en çok 9 kısa komut');
  else for (const q of quick) {
    if (!validCmd(q.cmd) || (q.key && !validKey(q.key))) e.push('geçersiz kısa komut');
    else { const bad = unsafeCmd(q.cmd); if (bad) e.push(`güvensiz kısa komut: ${bad}`); }
  }
  const mods = p.mods;
  if (!Array.isArray(mods) || mods.length < 1 || mods.length > MAX_MODS) return [...e, 'mod sayısı 1-150 olmalı'];
  const files = new Set(), hashes = new Set();
  for (const m of mods) {
    const u = safeUrl(m);
    if (u) { e.push(u); continue; }
    if (!Number.isInteger(m.size) || m.size <= 0 || m.size > MAX_FILE) e.push(`geçersiz dosya boyutu: ${m.file}`);
    if (!validHex(m.sha1, 40) || !validHex(m.sha512, 128) || !validHex(m.sha256, 64)) e.push(`eksik ya da geçersiz özet: ${m.file}`);
    if (files.has(m.file.toLowerCase()) || hashes.has(m.sha512)) e.push(`aynı mod iki kez: ${m.file}`);
    if (m.file.toLowerCase().startsWith('hybridengine')) e.push('HybridEngine jar\'ı manifeste konmaz');
    files.add(m.file.toLowerCase()); hashes.add(m.sha512);
  }
  return e;
}

export function parseManifest(text) {
  const bytes = Buffer.byteLength(text);
  let p;
  try { p = JSON.parse(text); } catch (err) { return { errors: [`manifest okunamadı: ${err.message}`] }; }
  return { pack: p, errors: checkManifest(p, bytes) };
}

const q = (s) => JSON.stringify(String(s ?? ''));
const b = (v) => (v ? 'true' : 'false');

// launcher catalog_pack_json ile aynı biçim (alan sırası, girinti).
export function writeManifest(p) {
  const s = p.settings ?? {}, h = s.hud ?? {};
  let o = '{\n  "format": "ppl-pack/1",\n';
  o += `  "id": ${q(p.id)},\n  "name": ${q(p.name)},\n  "author": ${q(p.author)},\n  "description": ${q(p.description)},\n`;
  o += `  "tag": ${q(p.tag)},\n  "mc": ${q(p.mc)},\n  "loader": ${q(p.loader ?? 'fabric')},\n  "loaderVersion": ${q(p.loaderVersion)},\n`;
  o += `  "settings": {"xmxMb": ${s.xmxMb ?? 4096}, "hud": {"fps": ${b(bool(h.fps, true))}, "cps": ${b(bool(h.cps, false))}, ` +
    `"ping": ${b(bool(h.ping, false))}, "zoom": ${b(bool(h.zoom, false))}, "zoomKey": ${q(h.zoomKey ?? 'C')}, ` +
    `"zoomFactor": ${Number(h.zoomFactor ?? 4).toFixed(2)}}, "quick": [`;
  o += (s.quick ?? []).map((c) => `{"key": ${q(c.key)}, "cmd": ${q(c.cmd)}}`).join(', ') + ']},\n';
  if (p.bench && p.bench.avgFps > 0)
    o += `  "bench": {"avgFps": ${Number(p.bench.avgFps).toFixed(1)}, "low1Fps": ${Number(p.bench.low1Fps ?? 0).toFixed(1)}, ` +
      `"gpu": ${q(p.bench.gpu)}},\n`;
  o += '  "mods": [';
  o += p.mods.map((m) => `\n    {"name": ${q(m.name)}, "project": ${q(m.project)}, "version": ${q(m.version)}, "file": ${q(m.file)}, ` +
    `"url": ${q(m.url)}, "size": ${m.size}, "sha1": ${q(m.sha1)}, "sha512": ${q(m.sha512)}, "sha256": ${q(m.sha256)}}`).join(',');
  return o + (p.mods.length ? '\n  ]\n}\n' : ']\n}\n');
}

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// Paket adı -> kimlik (launcher catalog_pack_id ile aynı) + yapımcı.
export function packId(name, author) {
  const tr = { ç: 'c', Ç: 'c', ğ: 'g', Ğ: 'g', ı: 'i', İ: 'i', ö: 'o', Ö: 'o', ş: 's', Ş: 's', ü: 'u', Ü: 'u' };
  const ascii = [...String(name)].map((c) => tr[c] ?? c).join('').toLowerCase();
  let s = '';
  for (const ch of Buffer.from(ascii, 'utf8')) {
    const c = String.fromCharCode(ch);
    if (/[a-z0-9]/.test(c)) s += c;
    else if (s && !s.endsWith('-')) s += '-';
  }
  s = s.replace(/-+$/, '').slice(0, 40).replace(/-+$/, '');
  if (s.length < 3) s = 'paket' + (s ? '-' + s : '');
  const a = String(author).toLowerCase().replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '');
  return a ? `${s}-${a}`.slice(0, 64).replace(/-+$/, '') : s;
}
