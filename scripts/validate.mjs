#!/usr/bin/env node
// validate.mjs — PPL Katalog doğrulayıcısı (Node 20, bağımlılıksız). GitHub Actions iş akışları bunu çağırır:
//   intake <olay.json> <çıktı klasörü>   Issue'daki gönderim kodunu tam manifeste çevirir (intake.yml)
//   check                                 packs/ altındaki tüm manifestleri çevrimiçi doğrular (validate.yml)
//   pr <taban ref> <PR yazarı>            PR'da ikili dosya yok, başkasının paketi değişmemiş (validate.yml)
//   index [--online]                      catalog-index.json üretir; --online: bozuk paketleri işaretler (index.yml)
//   fps <olay.json> <çıktı klasörü>      v7.7: Issue'daki PPLFPS1 ölçümünü fps/<paket>.json'a ekler (fps.yml)
// Issue/PR içeriği güvenilmezdir: yalnızca JSON olarak okunur, kabuğa hiçbir zaman verilmez.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addReport, extractFpsCode, fpsText, parseFpsCode, parseFpsDb } from './lib/fps.mjs';
import { buildIndex, indexText, sameIndex } from './lib/index.mjs';
import { parseManifest, sha256, validId, writeManifest } from './lib/manifest.mjs';
import { modrinth } from './lib/modrinth.mjs';
import { prRules } from './lib/pr.mjs';
import { extractCode, parseSubmitCode } from './lib/submit.mjs';
import { resolveSubmission, verifyManifest } from './lib/verify.mjs';

// Windows'ta da doğru yol. v6.2: PR denetimi taban dalın betikleriyle çalışır (PR kendi denetleyicisini değiştiremez),
// bu yüzden denetlenen çalışma ağacı CATALOG_ROOT ile verilebilir.
const ROOT = process.env.CATALOG_ROOT || fileURLToPath(new URL('..', import.meta.url));
const PACKS = join(ROOT, 'packs');
const FPS = join(ROOT, 'fps');

function output(key, value) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
}

function packFiles() {
  if (!existsSync(PACKS)) return [];
  return readdirSync(PACKS).filter((f) => f.endsWith('.pplpack.json')).sort();
}

function gitDate(file) {
  try {
    const d = execFileSync('git', ['log', '-1', '--format=%cs', '--', file], { cwd: ROOT, encoding: 'utf8' }).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  } catch { /* git yoksa bugün */ }
  return new Date().toISOString().slice(0, 10);
}

const md = (s) => String(s).replace(/[\\`*_{}[\]<>#@|~!]/g, '\\$&');  // kullanıcı metni Markdown/mention olmasın
const list = (errors) => errors.map((e) => `- ${md(e)}`).join('\n');

async function intake(eventPath, outDir) {
  mkdirSync(outDir, { recursive: true });
  const ev = JSON.parse(readFileSync(eventPath, 'utf8'));
  const author = String(ev.issue?.user?.login ?? '');
  const number = Number(ev.issue?.number ?? 0);
  const reject = (errors) => {
    writeFileSync(join(outDir, 'comment.md'), `Paket kabul edilmedi. Düzeltip Issue'yu düzenleyebilir ya da launcher'dan yeniden gönderebilirsin.\n\n${list(errors)}\n`);
    output('ok', 'false');
    output('comment', 'true');
  };
  const code = extractCode(ev.issue?.body);
  if (!code) return reject(['Issue içinde PPLPACK1 ile başlayan paket kodu bulunamadı']);
  const { sub, errors } = parseSubmitCode(code);
  if (errors.length) return reject(errors);
  const res = await resolveSubmission(sub, author, modrinth());
  if (res.errors.length) return reject(res.errors);
  const p = res.pack;
  if (!validId(p.id)) return reject(['paket kimliği üretilemedi']);
  const existing = join(PACKS, `${p.id}.pplpack.json`);
  if (existsSync(existing)) {
    const old = parseManifest(readFileSync(existing, 'utf8')).pack;
    if (old && old.author && old.author.toLowerCase() !== author.toLowerCase()) return reject(['bu paket kimliği başka bir yapımcıya ait']);
  }
  writeFileSync(join(outDir, `${p.id}.pplpack.json`), writeManifest(p));
  const total = p.mods.reduce((s, m) => s + m.size, 0);
  const summary = `**${md(p.name)}** (${p.tag}, Minecraft ${p.mc}, ${p.loader})\n\n` +
    `- Yapımcı: @${author}\n- ${p.mods.length} mod, toplam ${(total / 1048576).toFixed(1)} MB, hepsi cdn.modrinth.com\n` +
    `- Her jar indirildi: boyut, SHA-1 ve SHA-512 Modrinth ile aynı, SHA-256 bot tarafından hesaplandı\n` +
    (p.settings.quick.length ? `- Kısa komutlar: ${p.settings.quick.map((q) => md(q.cmd)).join(', ')}\n` : '');
  writeFileSync(join(outDir, 'pr.md'), `${summary}\nCloses #${number}\n`);
  writeFileSync(join(outDir, 'comment.md'), `Paket doğrulandı ve onaya gönderildi.\n\n${summary}`);
  output('ok', 'true');
  output('id', p.id);
  output('comment', 'true');
}

async function check() {
  const mr = modrinth();
  let failed = 0;
  for (const f of packFiles()) {
    const text = readFileSync(join(PACKS, f), 'utf8');
    const { pack, errors } = parseManifest(text);
    if (!errors.length && f !== `${pack.id}.pplpack.json`) errors.push('dosya adı paket kimliğiyle aynı olmalı');
    const res = errors.length ? { errors } : await verifyManifest(pack, mr);
    if (res.errors.length) {
      failed++;
      console.error(`HATA ${f}\n${list(res.errors)}`);
    } else console.log(`OK   ${f}`);
  }
  if (failed) process.exitCode = 1;
}

function pr(baseRef, prAuthor) {
  const git = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  const raw = git(['diff', '--name-status', '-M', '--diff-filter=ACDMRT', `${baseRef}...HEAD`]).split('\n').filter(Boolean);
  const changed = raw.map((l) => {
    const p = l.split('\t');
    return p[0].startsWith('R') ? { status: p[0], from: p[1], path: p[2] } : { status: p[0], path: p[1] };
  });
  const errors = prRules(changed, prAuthor, (f) => git(['show', `${baseRef}:${f}`]),
    (f) => readFileSync(join(ROOT, f), 'utf8'), (f) => Number(git(['cat-file', '-s', `HEAD:${f}`]).trim()));
  if (errors.length) {
    console.error(list(errors));
    process.exitCode = 1;
  } else console.log(`OK   ${changed.length} dosya`);
}

async function index(online) {
  const mr = online ? modrinth() : null;
  const status = new Map();
  const files = [];
  for (const f of packFiles()) {
    const text = readFileSync(join(PACKS, f), 'utf8');
    files.push({ name: f, text, updated: gitDate(join('packs', f)) });
    if (!online) continue;
    const { pack, errors } = parseManifest(text);
    if (errors.length) continue;
    const r = await verifyManifest(pack, mr, { download: false });
    status.set(pack.id, r.broken || r.errors.length ? 'broken' : 'ok');
  }
  // Çevrimdışı çalışmada önceki durumlar korunur (bozuk paket yeniden "ok" olmasın).
  const file = join(ROOT, 'catalog-index.json');
  const prev = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  if (!online) for (const p of prev?.packs ?? []) status.set(p.id, p.status ?? 'ok');
  const fps = new Map();
  if (existsSync(FPS))
    for (const f of readdirSync(FPS).filter((x) => /^[a-z0-9-]+\.json$/.test(x))) {
      const db = parseFpsDb(readFileSync(join(FPS, f), 'utf8'));
      if (db.reports.length) fps.set(f.slice(0, -5), db);
    }
  const { index: idx, errors } = buildIndex(files, status, new Date(), fps);
  for (const e of errors) console.error(`ATLANDI ${e}`);
  if (prev && sameIndex(prev, idx)) return console.log('catalog-index.json değişmedi');
  writeFileSync(file, indexText(idx));
  console.log(`catalog-index.json: ${idx.packs.length} paket`);
}

// v7.7 topluluk FPS ölçümü: paket katalogda olmalı ve ölçüm kurulu manifestin bugünkü sürümüyle yapılmış olmalı
// (sha ilk 16). Dosyaya yazar; index'i ve commit'i iş akışı yapar.
function fps(eventPath, outDir) {
  mkdirSync(outDir, { recursive: true });
  const ev = JSON.parse(readFileSync(eventPath, 'utf8'));
  const author = String(ev.issue?.user?.login ?? '');
  const reject = (errors) => {
    writeFileSync(join(outDir, 'comment.md'), `Ölçüm kaydedilmedi.\n\n${list(errors)}\n`);
    output('ok', 'false');
    output('comment', 'true');
  };
  if (!/^[A-Za-z0-9-]{1,39}$/.test(author)) return reject(['Issue yazarı okunamadı']);
  const code = extractFpsCode(ev.issue?.body);
  if (!code) return reject(['Issue içinde PPLFPS1 ile başlayan ölçüm kodu bulunamadı']);
  const { report, errors } = parseFpsCode(code);
  if (errors.length) return reject(errors);
  const file = join(PACKS, `${report.pack}.pplpack.json`);
  if (!existsSync(file)) return reject(['bu paket katalogda yok']);
  const text = readFileSync(file, 'utf8');
  if (!sha256(Buffer.from(text, 'utf8')).startsWith(report.sha)) return reject(['ölçüm paketin eski bir sürümüyle yapılmış; güncelleyip yeniden ölç']);
  const { pack } = parseManifest(text);
  if (pack && pack.mc !== report.mc) return reject([`paket Minecraft ${pack.mc} için, ölçüm ${report.mc}`]);
  mkdirSync(FPS, { recursive: true });
  const dbFile = join(FPS, `${report.pack}.json`);
  const db = addReport(parseFpsDb(existsSync(dbFile) ? readFileSync(dbFile, 'utf8') : ''), report, author, new Date().toISOString().slice(0, 10));
  writeFileSync(dbFile, fpsText(db));
  writeFileSync(join(outDir, 'comment.md'),
    `Teşekkürler, ölçüm eklendi: **${md(report.gpu)}**, ortalama ${report.avg} FPS, %1 düşük ${report.low1} FPS (${md(report.pack)}).\n` +
    `Launcher'daki "senin GPU'nda" tahmini bir sonraki liste yenilemesinde güncellenir.\n`);
  output('ok', 'true');
  output('id', report.pack);
  output('comment', 'true');
}

const [cmd, ...args] = process.argv.slice(2);
try {
  if (cmd === 'intake') await intake(args[0], args[1] ?? 'out');
  else if (cmd === 'check') await check();
  else if (cmd === 'pr') pr(args[0], args[1] ?? '');
  else if (cmd === 'index') await index(args.includes('--online'));
  else if (cmd === 'fps') fps(args[0], args[1] ?? 'out');
  else {
    console.error('kullanım: validate.mjs intake|check|pr|index|fps');
    process.exitCode = 2;
  }
} catch (err) {
  console.error(`Doğrulama yapılamadı (ağ ya da Modrinth hatası): ${err.message}`);
  if (cmd === 'intake' && args[1]) {
    writeFileSync(join(args[1], 'comment.md'), 'Doğrulama şu an yapılamadı (Modrinth ya da ağ hatası). Issue\'yu biraz sonra düzenleyip kaydedersen yeniden denenir.\n');
    output('ok', 'false');
    output('comment', 'true');
  }
  process.exitCode = 1;
}
