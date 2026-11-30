const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { load, ag, ROOT } = require('./helpers');

function env(state) {
  const e = load(['holidays.js', 'logic.js', 'push.js']);
  e.ctx.state = { agendas: [], tasks: [], notes: [], doneOn: {}, settings: { holidayMode: 'national', lead: 10 }, academic: [], ...state };
  return e;
}
// Seluruh waktu dibuat dengan konstruktor Date lokal, sama seperti kode aplikasi, sehingga tes tidak bergantung zona waktu.
const T = (y, m, d, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();
const build = (e, now, days) => e.run(`tfPushBuild(${now}${days ? ',' + days : ''})`);

test('tfAtMs: tanggal + menit dalam sehari menjadi epoch ms lokal', () => {
  const { get } = env();
  assert.equal(get('tfAtMs')('2026-11-16', 450), T(2026, 11, 16, 7, 30));
  assert.equal(get('tfAtMs')('2026-11-16', 0), T(2026, 11, 16));
});

test('tfPushBuild: agenda hari ini menghasilkan pengingat "pre" dan "mulai" dengan teks seperti di aplikasi', () => {
  // 2026-11-16 = Senin
  const a = ag({ id: 'm1', title: 'Matematika 7A', startTime: '07:00', endTime: '08:30', days: [1], location: 'Ruang 3' });
  const e = env({ agendas: [a] });
  const r = build(e, T(2026, 11, 16, 6, 0));
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { k: '2026-11-16|m1|pre', at: T(2026, 11, 16, 6, 50), title: 'Matematika 7A dimulai 10 menit lagi', body: '07:00 di Ruang 3', tag: 'Matematika 7A dimulai 10 menit lagi' });
  assert.deepEqual(r[1], { k: '2026-11-16|m1|start', at: T(2026, 11, 16, 7, 0), title: 'Waktunya Matematika 7A', body: '07:00-08:30 di Ruang 3', tag: 'Waktunya Matematika 7A' });
});

test('tfPushBuild: memakai pengaturan "ingatkan sebelum" dan melewatkan yang sudah lewat', () => {
  const a = ag({ id: 'x', title: 'Rapat', startTime: '10:00', endTime: '11:00', date: '2026-11-16' });
  const e = env({ agendas: [a], settings: { holidayMode: 'national', lead: 30 } });
  let r = build(e, T(2026, 11, 16, 8, 0));
  assert.deepEqual(r.map(x => [x.at, x.title]), [[T(2026, 11, 16, 9, 30), 'Rapat dimulai 30 menit lagi'], [T(2026, 11, 16, 10, 0), 'Waktunya Rapat']]);
  r = build(e, T(2026, 11, 16, 9, 45)); // "pre" sudah lewat, hanya "mulai"
  assert.deepEqual(r.map(x => x.title), ['Waktunya Rapat']);
  r = build(e, T(2026, 11, 16, 10, 0) + 20e3); // toleransi 30 detik
  assert.equal(r.length, 1);
  r = build(e, T(2026, 11, 16, 10, 5));
  assert.equal(r.length, 0);
});

test('tfPushBuild: agenda yang sudah selesai pada tanggal itu dilewati', () => {
  const a = ag({ id: 'd1', title: 'Piket', startTime: '07:00', endTime: '07:30', date: '2026-11-17' });
  const e = env({ agendas: [a], doneOn: { '2026-11-17|d1': 1 } });
  assert.equal(build(e, T(2026, 11, 16, 6, 0)).length, 0);
});

test('tfPushBuild: jadwal berulang meliputi 7 hari ke depan dan urut waktu', () => {
  const e = env({ agendas: [ag({ id: 'e', title: 'Apel', startTime: '06:30', endTime: '07:00' })] }); // setiap hari
  const now = T(2026, 11, 16, 0, 0), r = build(e, now);
  const starts = r.filter(x => x.k.endsWith('|start'));
  assert.equal(starts.length, 7); // 16..22 Nov; 23 Nov 06:30 sudah di luar jendela 7 hari dari 16 Nov 00:00
  assert.ok(r.every(x => x.at <= now + 7 * 864e5));
  assert.deepEqual(r.map(x => x.at), [...r.map(x => x.at)].sort((a, b) => a - b));
  assert.equal(new Set(r.map(x => x.k)).size, r.length, 'kunci unik');
});

test('tfPushBuild: hari libur menyembunyikan jadwal berulang, tetapi agenda bertanggal tetap diingatkan', () => {
  // 2026-12-25 (Natal) libur nasional
  const e = env({ agendas: [
    ag({ id: 'r', title: 'Berulang', startTime: '07:00', endTime: '08:00' }),
    ag({ id: 's', title: 'Khusus', startTime: '09:00', endTime: '10:00', date: '2026-12-25' }),
  ] });
  const r = build(e, T(2026, 12, 24, 20, 0), 2).filter(x => x.at >= T(2026, 12, 25));
  assert.ok(!r.some(x => x.k.includes('|r|') && x.k.startsWith('2026-12-25')));
  assert.ok(r.some(x => x.k === '2026-12-25|s|start'));
});

test('tfPushBuild: tugas punya pengingat 60 menit sebelum dan saat deadline; selesai/tak valid dilewati', () => {
  const e = env({ tasks: [
    { id: 't1', title: 'Nilai UTS', deadline: '2026-11-16T09:00', completed: false },
    { id: 't2', title: 'Sudah', deadline: '2026-11-16T09:00', completed: true },
    { id: 't3', title: 'Rusak', deadline: 'bukan tanggal', completed: false },
  ] });
  const r = build(e, T(2026, 11, 16, 6, 0));
  assert.deepEqual(r.map(x => [x.k, x.at, x.title, x.body]), [
    ['t|t1|soon', T(2026, 11, 16, 8, 0), 'Deadline 60 menit lagi', 'Nilai UTS'],
    ['t|t1|late', T(2026, 11, 16, 9, 0), 'Deadline terlewat', 'Nilai UTS'],
  ]);
});

test('tfPushBuild: judul/isi dipotong, jumlah dibatasi 300, dan aman bila state belum siap', () => {
  const long = 'A'.repeat(300);
  const e = env({ agendas: [ag({ id: 'l', title: long, startTime: '07:00', endTime: '08:00', location: 'L'.repeat(400), date: '2026-11-16' })] });
  const r = build(e, T(2026, 11, 16, 5, 0));
  assert.ok(r.every(x => x.title.length <= 100 && x.body.length <= 180));
  const many = env({ agendas: Array.from({ length: 80 }, (_, i) => ag({ id: 'z' + i, title: 'Z' + i, startTime: '07:00', endTime: '08:00' })) });
  assert.equal(build(many, T(2026, 11, 16, 0, 0)).length, 300);
  const e2 = load(['holidays.js', 'logic.js', 'push.js']);
  assert.deepEqual(e2.run('(function(){state=undefined;return tfPushBuild(1)})()'), []);
});

test('tfPushHash stabil dan peka terhadap perubahan', () => {
  const { get } = env(), h = get('tfPushHash');
  assert.equal(h('abc'), h('abc'));
  assert.notEqual(h('abc'), h('abd'));
});

/* ---------- Service worker ---------- */
function loadSW() {
  const listeners = {}, shown = [], opened = [], focused = [];
  const self = { addEventListener: (t, f) => { listeners[t] = f; }, registration: { scope: 'https://guru.example.com/app/', showNotification: async (t, o) => { shown.push([t, o]); } }, skipWaiting() { }, clients: {} };
  const clientsApi = { matchAll: async () => (clientsApi._list || []), openWindow: async u => { opened.push(u); }, claim() { } };
  const ctx = vm.createContext({ self, clients: clientsApi, location: { origin: 'https://guru.example.com' }, caches: {}, URL, Request, fetch() { } });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), ctx, { filename: 'sw.js' });
  const waits = [];
  const ev = (extra) => ({ waitUntil: p => waits.push(p), ...extra });
  return { listeners, shown, opened, focused, clientsApi, ev, waits, ctx };
}

test('sw.js: push menampilkan notifikasi dari payload JSON (judul, isi, tag, ikon)', async () => {
  const s = loadSW();
  s.listeners.push(s.ev({ data: { json: () => ({ title: 'Waktunya Matematika', body: '07:00-08:30', tag: 'tg' }) } }));
  await Promise.all(s.waits);
  assert.equal(s.shown.length, 1);
  assert.equal(s.shown[0][0], 'Waktunya Matematika');
  assert.equal(s.shown[0][1].body, '07:00-08:30');
  assert.equal(s.shown[0][1].tag, 'tg');
  assert.equal(s.shown[0][1].icon, 'icons/icon-192.png');
});

test('sw.js: push tanpa payload/JSON rusak tetap menampilkan notifikasi (syarat Chrome & Safari)', async () => {
  let s = loadSW();
  s.listeners.push(s.ev({ data: null }));
  await Promise.all(s.waits);
  assert.equal(s.shown[0][0], 'TeacherFlow');
  s = loadSW();
  s.listeners.push(s.ev({ data: { json: () => { throw new Error('x'); }, text: () => 'teks biasa' } }));
  await Promise.all(s.waits);
  assert.equal(s.shown[0][1].body, 'teks biasa');
});

test('sw.js: klik notifikasi memfokuskan jendela yang ada, atau membuka aplikasi', async () => {
  let s = loadSW(), closed = 0, fo = 0;
  s.clientsApi._list = [{ focus: () => { fo++; } }];
  s.listeners.notificationclick(s.ev({ notification: { close: () => closed++, data: { url: './' } } }));
  await Promise.all(s.waits);
  assert.equal(closed, 1); assert.equal(fo, 1); assert.equal(s.opened.length, 0);
  s = loadSW();
  s.listeners.notificationclick(s.ev({ notification: { close() { }, data: { url: './' } } }));
  await Promise.all(s.waits);
  assert.deepEqual(s.opened, ['https://guru.example.com/app/']);
});

test('sw.js: semua skrip di index.html dan push.js ada di daftar cache offline', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const assets = JSON.parse(/const ASSETS=(\[.*?\]);/s.exec(sw)[1]);
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
  assert.ok(scripts.includes('js/push.js'));
  scripts.forEach(sc => assert.ok(assets.includes(sc), sc + ' belum ada di ASSETS sw.js'));
  assets.filter(a => !/\/$/.test(a)).forEach(a => assert.ok(fs.existsSync(path.join(ROOT, a)), a + ' tidak ada'));
  // urutan: push.js dimuat setelah sync.js dan sebelum extras.js
  assert.ok(scripts.indexOf('js/sync.js') < scripts.indexOf('js/push.js') && scripts.indexOf('js/push.js') < scripts.indexOf('js/extras.js'));
});

test('kunci localStorage push tidak ikut ekspor/sinkron cloud (TF_LOCAL)', () => {
  const d = fs.readFileSync(path.join(ROOT, 'js/dialogs.js'), 'utf8');
  const list = /const TF_LOCAL=\[(.*?)\];/.exec(d)[1];
  ['tf_push_url', 'tf_push_on', 'tf_push_hash', 'tf_push_at'].forEach(k => assert.ok(list.includes("'" + k + "'"), k));
});
