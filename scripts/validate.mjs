#!/usr/bin/env node
// validate.mjs — PPL Katalog doğrulayıcısı (Node 20, bağımlılıksız). GitHub Actions iş akışları bunu çağırır:
//   intake <olay.json> <çıktı klasörü>   Issue'daki gönderim kodunu tam manifeste çevirir (intake.yml)
//   check                                 packs/ altındaki tüm manifestleri çevrimiçi doğrular (validate.yml)
//   pr <taban ref> <PR yazarı>            PR'da ikili dosya yok, başkasının paketi değişmemiş (validate.yml)
//   index [--online]                      catalog-index.json üretir; --online: bozuk paketleri işaretler (index.yml)
// Issue/PR içeriği güvenilmezdir: yalnızca JSON olarak okunur, kabuğa hiçbir zaman verilmez.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIndex, indexText, sameIndex } from './lib/index.mjs';
import { parseManifest, validId, writeManifest } from './lib/manifest.mjs';
import { modrinth } from './lib/modrinth.mjs';
import { extractCode, parseSubmitCode } from './lib/submit.mjs';
import { resolveSubmission, verifyManifest } from './lib/verify.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));  // Windows'ta da doğru yol
const PACKS = join(ROOT, 'packs');
const BINARY = /\.(jar|exe|dll|so|dylib|zip|mrpack|class|bin|7z|rar|msi)$/i;
const MAINTAINERS = ['omer-faruk-g', 'github-actions[bot]'];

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
  const changed = execFileSync('git', ['diff', '--name-only', '--diff-filter=ACMR', `${baseRef}...HEAD`], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').filter(Boolean);
  const errors = [];
  for (const f of changed) {
    if (BINARY.test(f)) errors.push(`ikili dosya eklenemez: ${f}`);
    const size = Number(execFileSync('git', ['cat-file', '-s', `HEAD:${f}`], { cwd: ROOT, encoding: 'utf8' }).trim());
    if (size > 512 * 1024) errors.push(`dosya çok büyük: ${f}`);
    const m = /^packs\/([a-z0-9-]+)\.pplpack\.json$/.exec(f);
    if (!m || MAINTAINERS.includes(prAuthor)) continue;
    let old = null;
    try { old = JSON.parse(execFileSync('git', ['show', `${baseRef}:${f}`], { cwd: ROOT, encoding: 'utf8' })); } catch { /* yeni paket */ }
    const now = parseManifest(readFileSync(join(ROOT, f), 'utf8')).pack;
    if (old?.author && old.author.toLowerCase() !== prAuthor.toLowerCase()) errors.push(`${f}: başka bir yapımcının paketi değiştirilemez`);
    if (now?.author && now.author.toLowerCase() !== prAuthor.toLowerCase()) errors.push(`${f}: author alanı PR yazarıyla aynı olmalı`);
  }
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
  const { index: idx, errors } = buildIndex(files, status);
  for (const e of errors) console.error(`ATLANDI ${e}`);
  if (prev && sameIndex(prev, idx)) return console.log('catalog-index.json değişmedi');
  writeFileSync(file, indexText(idx));
  console.log(`catalog-index.json: ${idx.packs.length} paket`);
}

const [cmd, ...args] = process.argv.slice(2);
try {
  if (cmd === 'intake') await intake(args[0], args[1] ?? 'out');
  else if (cmd === 'check') await check();
  else if (cmd === 'pr') pr(args[0], args[1] ?? '');
  else if (cmd === 'index') await index(args.includes('--online'));
  else {
    console.error('kullanım: validate.mjs intake|check|pr|index');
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
