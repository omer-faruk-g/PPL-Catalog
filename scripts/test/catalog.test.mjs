// catalog.test.mjs — doğrulayıcı testleri (ağ yok, sahte Modrinth). Çalıştırma: node --test scripts/test/
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { buildIndex, sameIndex } from '../lib/index.mjs';
import { checkManifest, packId, parseManifest, safeUrl, writeManifest } from '../lib/manifest.mjs';
import { modrinth } from '../lib/modrinth.mjs';
import { extractCode, parseSubmitCode } from '../lib/submit.mjs';
import { resolveSubmission, verifyManifest } from '../lib/verify.mjs';

const h = (a, s) => createHash(a).update(Buffer.from(s)).digest('hex');
const jar = (project, version, file, body) => ({
  name: file, project, version, file, size: Buffer.byteLength(body), sha1: h('sha1', body), sha512: h('sha512', body), sha256: h('sha256', body),
  url: `https://cdn.modrinth.com/data/${project}/versions/${version}/${file.replace(/\+/g, '%2B')}`,
});

// Sahte Modrinth: sürümler, proje başlıkları ve CDN dosyaları.
function fakeModrinth(entries, { mc = '1.21.8', cdnOverride = {} } = {}) {
  const versions = new Map(), cdn = new Map(), seen = [];
  for (const e of entries) {
    const m = jar(e.project, e.version, e.file, e.body);
    versions.set(e.version, {
      id: e.version, project_id: e.project, name: `${e.file} v1`, game_versions: e.mc ?? [mc], loaders: e.loaders ?? ['fabric'],
      files: [{ url: m.url, filename: e.file, size: m.size, primary: true, hashes: { sha1: m.sha1, sha512: m.sha512 } }],
    });
    cdn.set(m.url, cdnOverride[e.file] ?? e.body);
  }
  const fetch = async (url) => {
    seen.push(url);
    const u = new URL(url);
    if (u.host === 'api.modrinth.com' && u.pathname === '/v2/versions') {
      const ids = JSON.parse(u.searchParams.get('ids'));
      return Response.json(ids.filter((i) => versions.has(i)).map((i) => versions.get(i)));
    }
    if (u.host === 'api.modrinth.com' && u.pathname === '/v2/projects')
      return Response.json(JSON.parse(u.searchParams.get('ids')).map((id) => ({ id, title: `Proje ${id}` })));
    if (cdn.has(url)) return new Response(cdn.get(url));
    return new Response('yok', { status: 404 });
  };
  return { mr: modrinth(fetch), seen };
}

const SODIUM = { project: 'AANobbMI', version: 'Ab12Cd34', file: 'sodium-fabric-0.7.3+mc1.21.8.jar', body: 'sodium-icerik' };
const ZOOM = { project: 'w7ThoJFB', version: 'Zz99Yy88', file: 'zoomify-2.14.jar', body: 'zoom-icerik' };

// launcher/tests/catalog_test.cpp test_submit ile aynı biçim.
const code = (extra = '') => 'PPLPACK1\nname=PvP Boost\ntag=pvp\nmc=1.21.8\nloader=fabric\nxmx=3072\nhud=fps,cps,zoom\nzoom=V 6.00\n' +
  'q=F6 /spawn\nq=- /home\ndesc=satir1 satir2\nbench=412.0 198.0 RTX 3060\n' +
  `v=AANobbMI/Ab12Cd34/${h('sha512', SODIUM.body).slice(0, 16)}\nv=w7ThoJFB/Zz99Yy88/${h('sha512', ZOOM.body).slice(0, 16)}\n` + extra;

test('gönderim kodu Issue formundan çıkarılır ve ayrıştırılır', () => {
  const body = `### Paket kodu\n\n\`\`\`text\n${code()}\`\`\`\n\n### Kurallar\n\n- [x] tamam`;
  const { sub, errors } = parseSubmitCode(extractCode(body));
  assert.deepEqual(errors, []);
  assert.equal(sub.name, 'PvP Boost');
  assert.equal(sub.xmxMb, 3072);
  assert.deepEqual(sub.hud, { fps: true, cps: true, ping: false, zoom: true, zoomKey: 'V', zoomFactor: 6 });
  assert.deepEqual(sub.quick, [{ key: 'F6', cmd: '/spawn' }, { key: '', cmd: '/home' }]);
  assert.equal(sub.versions.length, 2);
  assert.equal(sub.bench.gpu, 'RTX 3060');
});

test('kötü gönderim kodları reddedilir', () => {
  const bad = [
    ['PPLPACK2\nname=x', 'PPLPACK1'],
    [code().replace('tag=pvp', 'tag=hile'), 'etiket'],
    [code().replace('xmx=3072', 'xmx=99999'), 'RAM'],
    [code().replace('q=F6 /spawn', 'q=F6 spawn'), 'kısa komut'],
    [code().replace('zoom=V 6.00', 'zoom=V 99'), 'zoom'],
    [code('v=AANobbMI/Ab12Cd34/0000000000000000\n'), 'iki kez'],
    [code('v=../../etc/passwd\n'), 'mod satırı'],
    [code('name=ikinci\n'), 'iki kez'],
  ];
  for (const [c, want] of bad) {
    const { errors } = parseSubmitCode(c);
    assert.ok(errors.some((e) => e.includes(want)), `${want}: ${errors.join(', ')}`);
  }
});

test('adres kuralları yalnızca cdn.modrinth.com kabul eder', () => {
  const m = jar('AANobbMI', 'Ab12Cd34', 'sodium+x.jar', 'x');
  assert.equal(safeUrl(m), null);
  for (const url of [
    'http://cdn.modrinth.com/data/AANobbMI/versions/Ab12Cd34/sodium%2Bx.jar',
    'https://cdn.modrinth.com.evil.io/data/AANobbMI/versions/Ab12Cd34/sodium%2Bx.jar',
    'https://cdn.modrinth.com:8443/data/AANobbMI/versions/Ab12Cd34/sodium%2Bx.jar',
    'https://user@cdn.modrinth.com/data/AANobbMI/versions/Ab12Cd34/sodium%2Bx.jar',
    'https://cdn.modrinth.com/data/BBBBBBBB/versions/Ab12Cd34/sodium%2Bx.jar',
    'https://cdn.modrinth.com/data/AANobbMI/versions/Ab12Cd34/other.jar',
    'https://cdn.modrinth.com/data/AANobbMI/versions/Ab12Cd34/sodium%2Bx.jar?x=1',
    'https://github.com/a/b/releases/download/sodium%2Bx.jar',
  ]) assert.notEqual(safeUrl({ ...m, url }), null, url);
});

test('gönderim tam manifeste çevrilir: SHA-256 bot tarafından hesaplanır', async () => {
  const { mr, seen } = fakeModrinth([SODIUM, ZOOM]);
  const { sub } = parseSubmitCode(code());
  const { pack, errors } = await resolveSubmission(sub, 'Gamer42', mr);
  assert.deepEqual(errors, []);
  assert.equal(pack.id, 'pvp-boost-gamer42');
  assert.equal(pack.author, 'Gamer42');
  assert.equal(pack.mods[0].sha256, h('sha256', SODIUM.body));
  assert.equal(pack.mods[0].name, 'Proje AANobbMI');
  assert.ok(seen.every((u) => u.startsWith('https://api.modrinth.com/') || u.startsWith('https://cdn.modrinth.com/')));
  const text = writeManifest(pack);
  const back = parseManifest(text);
  assert.deepEqual(back.errors, []);
  assert.equal(writeManifest(back.pack), text, 'yeniden yazım aynı bayt');
  assert.ok(Buffer.byteLength(text) < 3000);
});

test('CDN dosyası Modrinth kaydıyla uyuşmazsa reddedilir', async () => {
  const { mr } = fakeModrinth([SODIUM, ZOOM], { cdnOverride: { 'zoomify-2.14.jar': 'degistirilmis' } });
  const { errors } = await resolveSubmission(parseSubmitCode(code()).sub, 'gamer42', mr);
  assert.ok(errors.some((e) => e.includes('uyuşmuyor')));
});

test('uyumsuz sürüm, yanlış proje ve olmayan sürüm reddedilir', async () => {
  for (const [entries, want] of [
    [[SODIUM, { ...ZOOM, mc: ['1.20.1'] }], 'uyumlu değil'],
    [[SODIUM, { ...ZOOM, loaders: ['forge'] }], 'uyumlu değil'],
    [[SODIUM, { ...ZOOM, project: 'XXXXXXXX' }], 'başka bir projeye'],
    [[SODIUM], 'sürüm yok'],
  ]) {
    const { mr } = fakeModrinth(entries);
    const { errors } = await resolveSubmission(parseSubmitCode(code()).sub, 'gamer42', mr);
    assert.ok(errors.some((e) => e.includes(want)), `${want}: ${errors.join(', ')}`);
  }
});

test('var olan manifest yeniden doğrulanır, silinen sürüm "bozuk" yapar', async () => {
  const { mr } = fakeModrinth([SODIUM, ZOOM]);
  const { pack } = await resolveSubmission(parseSubmitCode(code()).sub, 'gamer42', mr);
  assert.deepEqual((await verifyManifest(pack, mr)).errors, []);
  const tampered = structuredClone(pack);
  tampered.mods[0].sha256 = '0'.repeat(64);
  assert.ok((await verifyManifest(tampered, mr)).errors.length > 0, 'yanlış SHA-256 yakalanır');
  const gone = fakeModrinth([SODIUM]).mr;
  const r = await verifyManifest(pack, gone, { download: false });
  assert.equal(r.broken, true);
});

test('manifest kuralları launcher ile aynı', async () => {
  const { mr } = fakeModrinth([SODIUM, ZOOM]);
  const { pack } = await resolveSubmission(parseSubmitCode(code()).sub, 'gamer42', mr);
  const bad = (f) => { const p = structuredClone(pack); f(p); return checkManifest(p).length > 0; };
  assert.ok(bad((p) => { p.tag = 'hile'; }));
  assert.ok(bad((p) => { p.settings.xmxMb = 512; }));
  assert.ok(bad((p) => { p.mods.push(p.mods[0]); }));
  assert.ok(bad((p) => { p.mods.push(jar('AANobbMI', 'Ab12Cd34', 'hybridengine-4.1.0.jar', 'motor')); }));
  assert.ok(bad((p) => { p.mods = []; }));
  assert.ok(bad((p) => { p.settings.quick = Array(10).fill({ key: '', cmd: '/a' }); }));
  assert.equal(packId('Çok   Güzel -- Paket', ''), 'cok-guzel-paket');
  assert.equal(packId('!!', 'Ali'), 'paket-ali');
});

test('index manifest baytlarından üretilir, hatalı dosya atlanır', async () => {
  const { mr } = fakeModrinth([SODIUM, ZOOM]);
  const { pack } = await resolveSubmission(parseSubmitCode(code()).sub, 'gamer42', mr);
  const text = writeManifest(pack);
  const { index, errors } = buildIndex([
    { name: 'pvp-boost-gamer42.pplpack.json', text, updated: '2026-12-19' },
    { name: 'yanlis-ad.pplpack.json', text, updated: '2026-12-19' },
    { name: 'bozuk.pplpack.json', text: '{', updated: '2026-12-19' },
  ], new Map([['pvp-boost-gamer42', 'ok']]), new Date('2026-12-20T10:00:00Z'));
  assert.equal(errors.length, 2);
  assert.equal(index.format, 'ppl-catalog/1');
  assert.equal(index.packs.length, 1);
  const e = index.packs[0];
  assert.equal(e.sha256, h('sha256', text));
  assert.equal(e.bytes, Buffer.byteLength(text));
  assert.equal(e.manifest, 'packs/pvp-boost-gamer42.pplpack.json');
  assert.deepEqual(e.bench, { avgFps: 412, low1Fps: 198, gpu: 'RTX 3060' });
  const again = buildIndex([{ name: 'pvp-boost-gamer42.pplpack.json', text, updated: '2026-12-19' }], new Map(), new Date());
  assert.ok(sameIndex(index, again.index), 'yalnızca zaman farklıysa aynı sayılır');
});

// --- v6.2 güvenlik: negatif testler ---
import { unsafeCmd, validFile } from '../lib/manifest.mjs';
import { prRules } from '../lib/pr.mjs';

test('v6.2: zararlı kısa komutlar ve aygıt adları reddedilir', () => {
  for (const c of ['/op x', '/minecraft:op x', '/PAY x 1000', '/execute run op x', '/lp user x permission set *', '/msg x §k', '/give @s tnt'])
    assert.ok(unsafeCmd(c), c);
  for (const c of ['/spawn', '/home ev', '/hub']) assert.equal(unsafeCmd(c), null, c);
  for (const f of ['CON.jar', 'nul.jar', 'com1.jar', 'LPT9.jar', 'aux.x.jar']) assert.equal(validFile(f), false, f);
  for (const f of ['console.jar', 'com10.jar', 'sodium.jar']) assert.equal(validFile(f), true, f);
});

test('v6.2: zararlı kısa komutlu manifest checkManifest\'ten geçemez', async () => {
  const { mr } = fakeModrinth([SODIUM, ZOOM]);
  const { pack: p, errors } = await resolveSubmission(parseSubmitCode(code()).sub, 'omer-faruk-g', mr);
  assert.deepEqual(errors, []);
  const bad = JSON.parse(JSON.stringify(p));
  bad.settings.quick = [{ key: 'F6', cmd: '/op saldirgan' }];
  assert.ok(checkManifest(bad).some((e) => e.includes('güvensiz kısa komut')));
  assert.equal(checkManifest(p).length, 0);
});

test('v6.2: sahte/dev CDN yanıtı akışta kesilir', async () => {
  const m = jar(SODIUM.project, SODIUM.version, SODIUM.file, SODIUM.body);
  const big = modrinth(async () => new Response('x'.repeat(m.size + 100)));
  const hb = await big.hashFile(m);
  assert.ok(hb.tooBig && hb.size > m.size && hb.sha512 === '');
  const fake = modrinth(async () => new Response('Sodium-icerik'));  // aynı boyut, farklı özet
  const h2 = await fake.hashFile(m);
  assert.equal(h2.size, m.size);
  assert.notEqual(h2.sha512, m.sha512);
  const ok = await modrinth(async () => new Response(SODIUM.body)).hashFile(m);
  assert.equal(ok.sha256, m.sha256);
});

test('v6.2: PR kuralları: bakımcı olmayan yalnızca kendi paket dosyasına dokunabilir', () => {
  const mine = JSON.stringify({ author: 'ali' });
  const theirs = JSON.stringify({ author: 'veli' });
  const run = (entries, author = 'ali', old = {}, now = {}) => prRules(entries, author, (f) => {
    if (!(f in old)) throw new Error('yok');
    return old[f];
  }, (f) => now[f] ?? mine, () => 100);
  const errs = (...a) => run(...a);
  assert.deepEqual(errs([{ status: 'A', path: 'packs/a-ali.pplpack.json' }], 'ali', {}, { 'packs/a-ali.pplpack.json': mine }), []);
  assert.ok(errs([{ status: 'M', path: 'scripts/validate.mjs' }]).some((e) => e.includes('yalnızca packs')));
  assert.ok(errs([{ status: 'M', path: '.github/workflows/validate.yml' }]).length > 0);
  assert.ok(errs([{ status: 'D', path: 'packs/b-veli.pplpack.json' }], 'ali', { 'packs/b-veli.pplpack.json': theirs }).some((e) => e.includes('silinemez')));
  assert.ok(errs([{ status: 'R100', from: 'packs/b-veli.pplpack.json', path: 'packs/b-ali.pplpack.json' }]).some((e) => e.includes('yeniden adlandırılamaz')));
  assert.ok(errs([{ status: 'M', path: 'packs/b-veli.pplpack.json' }], 'ali', { 'packs/b-veli.pplpack.json': theirs }).some((e) => e.includes('başka bir yapımcının')));
  assert.ok(errs([{ status: 'A', path: 'packs/x.jar' }]).some((e) => e.includes('ikili')));
  assert.deepEqual(run([{ status: 'M', path: 'scripts/validate.mjs' }, { status: 'D', path: 'packs/b-veli.pplpack.json' }], 'omer-faruk-g'), []);
});

// ---- v7.7 topluluk FPS ölçümleri ----
import { readFileSync } from 'node:fs';
import { addReport, extractFpsCode, gpuKey, parseFpsCode, parseFpsDb, summarize } from '../lib/fps.mjs';

// Launcher testindeki (launcher/tests/catalog_test.cpp) örneklerle aynı: iki taraf aynı anahtarı üretmeli.
const GPU_KEYS = [
  ['NVIDIA GeForce RTX 3060/PCIe/SSE2', 'geforce rtx 3060'],
  ['NVIDIA GeForce RTX 3060', 'geforce rtx 3060'],
  ['NVIDIA GeForce RTX 3060 Laptop GPU/PCIe/SSE2', 'geforce rtx 3060 laptop'],
  ['AMD Radeon RX 6600 (radeonsi, navi23, LLVM 15.0.7, DRM 3.49, 6.1.0)', 'radeon rx 6600'],
  ['Radeon RX 580 Series', 'radeon rx 580 series'],
  ['Mesa Intel(R) UHD Graphics 620 (KBL GT2)', 'uhd graphics 620'],
  ['Intel(R) UHD Graphics 620', 'uhd graphics 620'],
  ['Adreno (TM) 830', 'adreno 830'],
  ['Mali-G715', 'mali g715'],
  ['', ''],
];

test('fps: ekran kartı anahtarı sürücüden bağımsız', () => {
  for (const [name, key] of GPU_KEYS) assert.equal(gpuKey(name), key, name);
});

const fcode = (o = {}) => ['PPLFPS1', `pack=${o.pack ?? 'ppl-test-paketi-omer-faruk-g'}`, `sha=${o.sha ?? '07aa440e1f9af38d'}`,
  `gpu=${o.gpu ?? 'NVIDIA GeForce RTX 3060/PCIe/SSE2'}`, `mc=${o.mc ?? '1.21.8'}`, `avg=${o.avg ?? '241.5'}`, `low1=${o.low1 ?? '118'}`,
  `sec=${o.sec ?? '60'}`].join('\n');

test('fps: kod okunur ve sınırlar uygulanır', () => {
  const body = `### Ölçüm kodu\n\n\`\`\`text\n${fcode()}\n\`\`\`\n`;
  const { report, errors } = parseFpsCode(extractFpsCode(body));
  assert.deepEqual(errors, []);
  assert.equal(report.key, 'geforce rtx 3060');
  assert.equal(report.avg, 241.5);
  assert.ok(parseFpsCode(fcode({ avg: '99999' })).errors.length);
  assert.ok(parseFpsCode(fcode({ low1: '300' })).errors.length);  // %1 düşük ortalamadan büyük olamaz
  assert.ok(parseFpsCode(fcode({ sec: '12' })).errors.length);
  assert.ok(parseFpsCode(fcode({ gpu: 'llvmpipe (LLVM 15.0.7, 256 bits)' })).errors.length);
  assert.ok(parseFpsCode(fcode({ pack: '../x' })).errors.length);
  assert.ok(parseFpsCode(fcode() + '\nrm=-rf').errors.length);
  assert.equal(extractFpsCode('kod yok'), null);
});

test('fps: hesap başına tek ölçüm, medyan ve uç değer atma', () => {
  let db = parseFpsDb('');
  const rep = (gpu, avg, low1 = avg / 2) => parseFpsCode(fcode({ gpu, avg: String(avg), low1: String(low1) })).report;
  db = addReport(db, rep('NVIDIA GeForce RTX 3060', 200), 'Ali', '2026-12-20');
  db = addReport(db, rep('NVIDIA GeForce RTX 3060/PCIe/SSE2', 240), 'ali', '2026-12-21');  // aynı kişi + kart: yer değiştirir
  db = addReport(db, rep('NVIDIA GeForce RTX 3060', 260), 'veli', '2026-12-21');
  db = addReport(db, rep('NVIDIA GeForce RTX 3060', 250), 'ayse', '2026-12-21');
  db = addReport(db, rep('NVIDIA GeForce RTX 3060', 2900, 900), 'yalanci', '2026-12-22');  // medyanın 3 katından büyük: atılır
  db = addReport(db, rep('Intel(R) UHD Graphics 620', 60), 'can', '2026-12-22');
  assert.equal(db.reports.length, 5);
  const rows = summarize(db);
  assert.equal(rows[0].key, 'geforce rtx 3060');
  assert.equal(rows[0].n, 3);
  assert.equal(rows[0].avg, 250);
  assert.equal(rows[1].key, 'uhd graphics 620');
  assert.equal(rows[1].avg, 60);
});

test('fps: index pakete özet satırları yazar', () => {
  const text = readFileSync(new URL('../../packs/ppl-test-paketi-omer-faruk-g.pplpack.json', import.meta.url), 'utf8');
  let db = parseFpsDb('');
  db = addReport(db, parseFpsCode(fcode()).report, 'ali', '2026-12-20');
  const { index, errors } = buildIndex([{ name: 'ppl-test-paketi-omer-faruk-g.pplpack.json', text, updated: '2026-12-12' }], new Map(), new Date(),
    new Map([['ppl-test-paketi-omer-faruk-g', db]]));
  assert.deepEqual(errors, []);
  assert.deepEqual(index.packs[0].fps, [{ gpu: 'NVIDIA GeForce RTX 3060/PCIe/SSE2', key: 'geforce rtx 3060', avg: 241.5, low1: 118, n: 1 }]);
});
