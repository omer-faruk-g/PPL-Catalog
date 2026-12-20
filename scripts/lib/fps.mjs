// fps.mjs — v7.7 topluluk FPS ölçümleri. Launcher'daki "Ölçümünü paylaş" düğmesi "fps" etiketli bir Issue açar; gövdede
// PPLFPS1 kodu vardır (launcher/src/catalog.cpp catalog_fps_code). Bot kodu okur, fps/<paket>.json dosyasına ekler ve
// catalog-index.json'daki pakete ekran kartı başına özet (medyan) yazar. Launcher bu özetten "senin GPU'nda kaç FPS"
// tahminini üretir. Issue gövdesi güvenilmez veridir: yalnızca bu ayrıştırıcıdan geçer, kabuğa hiçbir zaman verilmez.
//   PPLFPS1 / pack=<id> / sha=<manifest SHA-256 ilk 16> / gpu=<ad> / mc=<sürüm> / avg=<FPS> / low1=<FPS> / sec=<saniye>
import { oneLine, validId, validMc } from './manifest.mjs';

export const FPS_FORMAT = 'ppl-fps/1';
export const FPS_MAX_REPORTS = 400;  // paket başına; en eskiler düşer
export const FPS_MAX_ROWS = 40;      // index'te paket başına en çok ekran kartı satırı
const DROP = new Set(['nvidia', 'amd', 'ati', 'intel', 'mesa', 'apple', 'qualcomm', 'arm', 'corporation', 'inc', 'tm', 'r', 'gpu']);

// Ekran kartı adını sürücüden bağımsız bir anahtara çevirir. Aynı kural launcher'da (catalog.cpp catalog_gpu_key) ve
// testlerde ortak örneklerle denenir: "NVIDIA GeForce RTX 3060/PCIe/SSE2" ve "NVIDIA GeForce RTX 3060" -> "geforce rtx 3060".
export function gpuKey(name) {
  let s = String(name ?? '');
  const slash = s.indexOf('/');
  if (slash >= 0) s = s.slice(0, slash);
  s = s.replace(/\([^()]*\)/g, ' ').toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  const words = s.split(' ').filter((w) => w && !DROP.has(w));
  return words.join(' ').slice(0, 40).trim();
}

export function extractFpsCode(body) {
  const lines = String(body ?? '').replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => l.trim() === 'PPLFPS1');
  if (start < 0) return null;
  const out = [];
  for (let i = start; i < lines.length && out.length < 16; i++) {
    const l = lines[i].trim();
    if (l.startsWith('```') || l.startsWith('###')) break;
    if (l) out.push(l);
  }
  return out.join('\n');
}

const num = (v) => (/^\d{1,4}(?:\.\d{1,2})?$/.test(v) ? Number(v) : NaN);

export function parseFpsCode(code) {
  const lines = String(code ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines[0] !== 'PPLFPS1') return { errors: ['ölçüm kodu PPLFPS1 ile başlamıyor'] };
  const r = {}, errors = [];
  for (const line of lines.slice(1)) {
    const eq = line.indexOf('=');
    const k = eq > 0 ? line.slice(0, eq) : '', v = eq > 0 ? line.slice(eq + 1) : '';
    if (!['pack', 'sha', 'gpu', 'mc', 'avg', 'low1', 'sec'].includes(k)) { errors.push(`bilinmeyen alan: ${line.slice(0, 30)}`); continue; }
    if (k in r) { errors.push(`${k} iki kez`); continue; }
    r[k] = v;
  }
  const rep = {
    pack: r.pack ?? '', sha: (r.sha ?? '').toLowerCase(), gpu: oneLine(r.gpu ?? '', 48), mc: r.mc ?? '',
    avg: num(r.avg ?? ''), low1: num(r.low1 ?? ''), sec: num(r.sec ?? ''),
  };
  rep.key = gpuKey(rep.gpu);
  if (!validId(rep.pack)) errors.push('geçersiz paket kimliği');
  if (!/^[0-9a-f]{16}$/.test(rep.sha)) errors.push('geçersiz manifest özeti');
  if (rep.key.length < 3) errors.push('ekran kartı adı anlaşılmadı');
  if (/llvmpipe|softpipe|swiftshader|software/.test(rep.key)) errors.push('yazılımsal çizici ölçümü kabul edilmez');
  if (!validMc(rep.mc)) errors.push('geçersiz Minecraft sürümü');
  if (!(rep.avg >= 5 && rep.avg <= 3000)) errors.push('ortalama FPS 5-3000 olmalı');
  if (!(rep.low1 >= 1 && rep.low1 <= rep.avg)) errors.push('%1 düşük FPS 1 ile ortalama arasında olmalı');
  if (!(rep.sec >= 30)) errors.push('ölçüm en az 30 saniye olmalı');
  return { report: rep, errors };
}

export function parseFpsDb(text) {
  try {
    const j = JSON.parse(text);
    if (j?.format === FPS_FORMAT && Array.isArray(j.reports)) return j;
  } catch { /* yeni dosya */ }
  return { format: FPS_FORMAT, pack: '', reports: [] };
}

// Aynı GitHub hesabı + aynı ekran kartı için tek ölçüm tutulur (yenisi eskisinin yerine geçer): tek kişi medyanı çekemez.
export function addReport(db, rep, author, date) {
  const by = String(author).toLowerCase();
  const reports = db.reports.filter((x) => !(x.by === by && x.key === rep.key));
  reports.push({ by, gpu: rep.gpu, key: rep.key, mc: rep.mc, avg: rep.avg, low1: rep.low1, sec: rep.sec, date });
  reports.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { format: FPS_FORMAT, pack: rep.pack, reports: reports.slice(-FPS_MAX_REPORTS) };
}

const median = (v) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const r1 = (x) => Math.round(x * 10) / 10;

// Ekran kartı başına medyan. Kart başına 3+ ölçüm varsa medyanın 3 katından büyük ya da üçte birinden küçük
// değerler (yanlış ölçüm, yalan) atılır. En çok ölçümü olan kartlar önce.
export function summarize(db, max = FPS_MAX_ROWS) {
  const by = new Map();
  for (const x of db.reports) {
    if (!by.has(x.key)) by.set(x.key, []);
    by.get(x.key).push(x);
  }
  const rows = [];
  for (const [key, list] of by) {
    let use = list;
    if (list.length >= 3) {
      const m = median(list.map((x) => x.avg));
      use = list.filter((x) => x.avg <= m * 3 && x.avg >= m / 3);
    }
    rows.push({ gpu: use[use.length - 1].gpu, key, avg: r1(median(use.map((x) => x.avg))), low1: r1(median(use.map((x) => x.low1))), n: use.length });
  }
  rows.sort((a, b) => b.n - a.n || b.avg - a.avg || a.key.localeCompare(b.key));
  return rows.slice(0, max);
}

export const fpsText = (db) => JSON.stringify(db, null, 1) + '\n';
