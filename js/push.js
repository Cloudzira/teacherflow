/* Push notifikasi saat aplikasi ditutup (opsional).
   Cara kerja: aplikasi menghitung pengingat 7 hari ke depan, mengirimnya bersama langganan push ke
   Worker Cloudflare (lihat folder push-worker), lalu Worker mengirim Web Push tepat waktu.
   Memuat setelah sync.js. Bergantung pada: state, tfOcc, dstr, tmin, tfDevice, showToast, $, esc. */

/* URL Worker Anda, mis. 'https://teacherflow-push.namaanda.workers.dev'.
   Dikosongkan = pengguna menempelkannya sendiri di Pengaturan. */
const TF_PUSH_URL = '';

const TF_PUSH_DAYS = 7;
const tfPushUrl = () => {
  const u = (TF_PUSH_URL || (typeof localStorage !== 'undefined' && localStorage.getItem('tf_push_url')) || '').trim();
  return u.replace(/\/+$/, '');
};
const tfPushOn = () => { try { return localStorage.getItem('tf_push_on') === '1'; } catch (e) { return false; } };
const tfPushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/* ---------- Penyusunan pengingat (murni: bisa diuji di Node) ---------- */
const tfAtMs = (ds, minutes) => { const [y, m, d] = ds.split('-').map(Number); return new Date(y, m - 1, d, 0, minutes, 0, 0).getTime(); };

function tfPushBuild(nowMs = Date.now(), days = TF_PUSH_DAYS) {
  if (typeof state === 'undefined' || !state || !Array.isArray(state.agendas)) return [];
  const out = [], lead = +(state.settings && state.settings.lead) || 10;
  const from = nowMs - 30e3, to = nowMs + days * 864e5;
  const add = (k, at, title, body) => {
    if (!(at >= from && at <= to)) return;
    title = String(title).slice(0, 100);
    out.push({ k, at, title, body: String(body || '').slice(0, 180), tag: title });
  };
  const base = new Date(nowMs);
  for (let i = 0; i <= days; i++) {
    const ds = dstr(new Date(base.getFullYear(), base.getMonth(), base.getDate() + i, 12));
    tfOcc(ds).forEach(a => {
      if (a.completed) return;
      const st = tfAtMs(ds, tmin(a.startTime)), loc = a.location ? ' di ' + a.location : '';
      add(ds + '|' + a.id + '|pre', st - lead * 60e3, `${a.title} dimulai ${lead} menit lagi`, `${a.startTime}${loc}`);
      add(ds + '|' + a.id + '|start', st, `Waktunya ${a.title}`, `${a.startTime}-${a.endTime}${loc}`);
    });
  }
  (state.tasks || []).forEach(t => {
    if (t.completed) return;
    const d = new Date(t.deadline);
    if (isNaN(d)) return;
    add('t|' + t.id + '|soon', +d - 3600e3, 'Deadline 60 menit lagi', t.title);
    add('t|' + t.id + '|late', +d, 'Deadline terlewat', t.title);
  });
  out.sort((a, b) => a.at - b.at || (a.k < b.k ? -1 : 1));
  return out.slice(0, 300);
}

const tfPushHash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return String(h); };
const tfB64uToBytes = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };

/* ---------- Komunikasi dengan Worker ---------- */
async function tfPushApi(path, body) {
  const base = tfPushUrl();
  if (!base) throw new Error('URL Worker push belum diisi.');
  let r;
  try {
    r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  } catch (e) { throw new Error('Tidak bisa menghubungi Worker. Periksa URL dan koneksi.'); }
  let j = {};
  try { j = await r.json(); } catch (e) { }
  if (!r.ok) throw new Error(j.error || 'Worker menjawab HTTP ' + r.status);
  return j;
}

async function tfPushReg() {
  if (!/^https?:$/.test(location.protocol)) throw new Error('Push butuh HTTPS (atau localhost).');
  let reg = await navigator.serviceWorker.getRegistration();
  if (!reg) reg = await navigator.serviceWorker.register('sw.js');
  return await Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('Service worker belum siap. Muat ulang halaman.')), 10000))]);
}

const tfPushGetSub = async () => { try { const reg = await navigator.serviceWorker.getRegistration(); return reg ? await reg.pushManager.getSubscription() : null; } catch (e) { return null; } };

async function tfPushSubscribe(reg) {
  const { publicKey } = await tfPushApi('/api/vapid');
  if (!publicKey) throw new Error('Worker belum memiliki VAPID_PUBLIC.');
  const key = tfB64uToBytes(publicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && sub.options && sub.options.applicationServerKey) {
    const cur = new Uint8Array(sub.options.applicationServerKey);
    if (cur.length !== key.length || cur.some((v, i) => v !== key[i])) { await sub.unsubscribe(); sub = null; }
  }
  return sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

/* Kirim daftar pengingat terbaru ke Worker. force=true mengabaikan penghematan. */
async function tfPushSync(force, subArg) {
  if (!tfPushOn() || !tfPushUrl()) return false;
  const sub = subArg || await tfPushGetSub();
  if (!sub) return false;
  const j = sub.toJSON(), reminders = tfPushBuild();
  const hash = tfPushHash(j.endpoint + JSON.stringify(reminders));
  const last = +localStorage.getItem('tf_push_at') || 0;
  if (!force && hash === localStorage.getItem('tf_push_hash') && Date.now() - last < 6 * 3600e3) return false;
  await tfPushApi('/api/sync', { subscription: { endpoint: j.endpoint, keys: j.keys }, reminders, device: tfDevice });
  try { localStorage.setItem('tf_push_hash', hash); localStorage.setItem('tf_push_at', String(Date.now())); } catch (e) { }
  return true;
}

let tfPushT = null;
/* Dipanggil setiap data tersimpan (lihat core.js); ditunda agar tidak membanjiri Worker. */
function tfPushQueue() {
  if (!tfPushOn()) return;
  clearTimeout(tfPushT);
  tfPushT = setTimeout(() => { if (navigator.onLine) tfPushSync(false).catch(() => { }); }, 4000);
}

async function tfPushEnable() {
  if (!tfPushSupported()) throw new Error('Browser ini belum mendukung push.');
  if (!tfPushUrl()) throw new Error('Isi URL Worker push terlebih dahulu.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Izin notifikasi tidak diberikan. Aktifkan di pengaturan browser/situs.');
  const reg = await tfPushReg();
  const sub = await tfPushSubscribe(reg);
  localStorage.setItem('tf_push_on', '1');
  await tfPushSync(true, sub);
  return sub;
}

async function tfPushDisable() {
  const sub = await tfPushGetSub();
  try { localStorage.removeItem('tf_push_on'); localStorage.removeItem('tf_push_hash'); localStorage.removeItem('tf_push_at'); } catch (e) { }
  if (sub) {
    const ep = sub.endpoint;
    try { await sub.unsubscribe(); } catch (e) { }
    try { await tfPushApi('/api/unsubscribe', { endpoint: ep }); } catch (e) { }
  }
}

async function tfPushTest() {
  const sub = await tfPushGetSub();
  if (!sub) throw new Error('Perangkat belum berlangganan. Aktifkan push dulu.');
  await tfPushSync(true, sub);
  return tfPushApi('/api/test', { endpoint: sub.endpoint });
}

/* Dijalankan setelah aplikasi dibuka: pulihkan langganan yang hilang dan segarkan jadwal. */
async function tfPushBoot() {
  if (!tfPushSupported() || !tfPushOn() || !tfPushUrl()) return;
  if (Notification.permission !== 'granted') { try { localStorage.removeItem('tf_push_on'); } catch (e) { } return; }
  try {
    let sub = await tfPushGetSub();
    if (!sub) sub = await tfPushSubscribe(await tfPushReg());
    await tfPushSync(false, sub);
  } catch (e) { }
}
if (typeof window !== 'undefined') window.addEventListener('load', () => setTimeout(tfPushBoot, 3000));

/* ---------- Kotak pengaturan ---------- */
async function tfPushUi() {
  const box = $('st-push-box');
  if (!box) return;
  const BTN = 'px-3 py-2 rounded-xl font-semibold ';
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  let h = '<p class="font-semibold text-slate-200"><i class="fa-solid fa-bell text-blue-400"></i> Push saat aplikasi ditutup</p>';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (!tfPushSupported()) {
    h += `<p class="text-[11px] text-slate-400">${ios && !isStandalone()
      ? 'Di iPhone/iPad (iOS 16.4+): ketuk Bagikan &gt; <b>Tambah ke Layar Utama</b>, lalu buka TeacherFlow dari ikon di layar utama untuk mengaktifkan push.'
      : 'Browser ini belum mendukung push notifikasi.'}</p>`;
  } else if (!tfPushUrl()) {
    h += `<p class="text-[11px] text-slate-400">Tempel URL Worker push Anda (lihat <b>PANDUAN-PUSH.md</b>).</p>
      <input id="st-push-url" class="${TI}" placeholder="https://teacherflow-push.namaanda.workers.dev" inputmode="url" autocomplete="off">
      <button type="button" id="st-push-save" class="${BTN}bg-blue-600 text-white">Simpan URL</button>`;
  } else if (tfPushOn() && await tfPushGetSub()) {
    const last = +localStorage.getItem('tf_push_at') || 0;
    h += `<p class="text-[11px] text-emerald-400"><i class="fa-solid fa-circle-check"></i> Aktif di perangkat ini${last ? ' · jadwal diperbarui ' + new Date(last).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }) : ''}.</p>
      <div class="flex gap-2 flex-wrap"><button type="button" id="st-push-test" class="${BTN}glass-card text-slate-200">Uji push</button>
      <button type="button" id="st-push-off" class="${BTN}glass-card text-rose-300">Nonaktifkan</button></div>
      <p class="text-[11px] text-slate-400">Pengingat 7 hari ke depan dikirim ke server push dan dibaca ulang setiap data berubah atau aplikasi dibuka. Server hanya menyimpan judul, jam, dan lokasi pengingat.</p>`;
  } else {
    h += `<p class="text-[11px] text-slate-400">Pengingat tetap berbunyi walau aplikasi ditutup atau layar terkunci.${perm === 'denied' ? ' <b class="text-rose-300">Izin notifikasi diblokir browser; izinkan dulu di pengaturan situs.</b>' : ''}</p>
      <div class="flex gap-2 flex-wrap"><button type="button" id="st-push-on" class="${BTN}bg-blue-600 text-white">Aktifkan push</button>
      ${TF_PUSH_URL ? '' : `<button type="button" id="st-push-chg" class="${BTN}glass-card text-slate-200">Ubah URL Worker</button>`}</div>`;
  }
  box.innerHTML = h;

  const busy = (b, on) => { b.disabled = on; b.style.opacity = on ? .6 : 1; };
  const run = (id, fn, ok) => { const b = $(id); if (b) b.onclick = async () => { busy(b, true); try { const r = await fn(); showToast(typeof ok === 'function' ? ok(r) : ok, 'success'); } catch (e) { showToast(e.message || 'Gagal.', 'error', 7000); } busy(b, false); tfPushUi(); }; };
  const sv = $('st-push-save');
  if (sv) sv.onclick = () => {
    const v = ($('st-push-url').value || '').trim();
    try { const u = new URL(v); if (u.protocol !== 'https:' && u.hostname !== 'localhost') throw 0; localStorage.setItem('tf_push_url', v.replace(/\/+$/, '')); tfPushUi(); }
    catch (e) { showToast('URL tidak valid. Contoh: https://teacherflow-push.namaanda.workers.dev', 'error', 6000); }
  };
  const chg = $('st-push-chg'); if (chg) chg.onclick = () => { try { localStorage.removeItem('tf_push_url'); } catch (e) { } tfPushUi(); };
  run('st-push-on', tfPushEnable, 'Push aktif. Coba tekan Uji push.');
  run('st-push-off', tfPushDisable, 'Push dinonaktifkan.');
  run('st-push-test', tfPushTest, 'Push uji dikirim. Notifikasi akan muncul sebentar lagi.');
}
