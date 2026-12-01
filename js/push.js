/* Push notifikasi saat aplikasi ditutup.
   Cara kerja: aplikasi menghitung pengingat 7 hari ke depan, mengirimnya bersama langganan push ke
   Worker Cloudflare (lihat folder push-worker), lalu Worker mengirim Web Push tepat waktu.
   Memuat setelah sync.js. Bergantung pada: state, tfOcc, dstr, tmin, tfDevice, showToast, $. */

/* Alamat Worker push milik admin aplikasi. Sudah terisi, pengguna TIDAK perlu mengisi apa pun.
   Dikosongkan = fitur push dimatikan. */
const TF_PUSH_URL = 'https://teacherflow-push.awanproject70.workers.dev';

const TF_PUSH_DAYS = 7;
const tfPushUrl = () => String(TF_PUSH_URL || '').trim().replace(/\/+$/, '');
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
  /* Pengingat uji ("Uji saat aplikasi ditutup") */
  let tt = 0; try { tt = +localStorage.getItem('tf_push_test') || 0; } catch (e) { }
  if (tt) add('test', tt, 'Uji push TeacherFlow', 'Berhasil! Pengingat sampai walau aplikasi ditutup.');
  out.sort((a, b) => a.at - b.at || (a.k < b.k ? -1 : 1));
  return out.slice(0, 300);
}

const tfPushHash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return String(h); };
const tfB64uToBytes = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const tfPushFmt = ms => new Date(ms).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

/* ---------- Komunikasi dengan Worker ---------- */
/* Memakai Content-Type "text/plain" agar tidak ada preflight CORS: lebih cepat, dan tetap terkirim
   saat halaman sedang ditutup (keepalive). Worker membaca isinya sebagai JSON. */
async function tfPushApi(path, body, keepalive) {
  const base = tfPushUrl();
  if (!base) throw new Error('Fitur push belum dikonfigurasi oleh admin aplikasi.');
  const payload = body ? JSON.stringify(body) : undefined;
  let r;
  try {
    r = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'text/plain;charset=UTF-8' } : undefined,
      body: payload,
      keepalive: !!keepalive && payload && payload.length < 60000
    });
  } catch (e) {
    /* fetch gagal = jaringan putus ATAU diblokir CORS. Percobaan "no-cors" membedakannya:
       bila server menjawab (jawaban buram), berarti server terjangkau tetapi menolak alamat situs ini. */
    let reachable = false;
    try { await fetch(base + '/api/health', { mode: 'no-cors', cache: 'no-store' }); reachable = true; } catch (_) { }
    const here = (typeof location !== 'undefined' && location.origin) || '';
    throw new Error(reachable
      ? `Server notifikasi menolak alamat situs ini (${here}). Admin: isi ALLOWED_ORIGIN di Cloudflare dengan ${here} lalu Deploy, atau pastikan kode Worker sudah versi terbaru.`
      : 'Tidak bisa terhubung ke server notifikasi. Periksa koneksi internet, atau matikan pemblokir iklan/VPN untuk situs ini.');
  }
  let j = {};
  try { j = await r.json(); } catch (e) { }
  if (!r.ok) throw new Error(j.error || 'Server notifikasi menjawab HTTP ' + r.status);
  return j;
}

async function tfPushReg() {
  if (!/^https?:$/.test(location.protocol)) throw new Error('Push butuh alamat https://.');
  let reg = await navigator.serviceWorker.getRegistration();
  if (!reg) reg = await navigator.serviceWorker.register('sw.js');
  return await Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('Aplikasi belum siap. Muat ulang halaman lalu coba lagi.')), 10000))]);
}

let tfPushSubJson = null; /* salinan langganan di memori, agar bisa dikirim sinkron saat halaman ditutup */
const tfPushGetSub = async () => {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    tfPushSubJson = sub ? sub.toJSON() : null;
    return sub;
  } catch (e) { return null; }
};

async function tfPushSubscribe(reg) {
  const { publicKey } = await tfPushApi('/api/vapid');
  if (!publicKey) throw new Error('Server notifikasi belum siap (kunci belum diisi admin).');
  const key = tfB64uToBytes(publicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && sub.options && sub.options.applicationServerKey) {
    const cur = new Uint8Array(sub.options.applicationServerKey);
    if (cur.length !== key.length || cur.some((v, i) => v !== key[i])) { await sub.unsubscribe(); sub = null; }
  }
  sub = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  tfPushSubJson = sub.toJSON();
  return sub;
}

/* Kirim daftar pengingat terbaru ke Worker. force=true mengabaikan penghematan. */
async function tfPushSync(force, subArg, keepalive) {
  if (!tfPushOn() || !tfPushUrl()) return false;
  let j = subArg ? subArg.toJSON() : tfPushSubJson;
  if (!j) { const s = await tfPushGetSub(); j = s && s.toJSON(); }
  if (!j) return false;
  tfPushSubJson = j;
  const reminders = tfPushBuild();
  const hash = tfPushHash(j.endpoint + JSON.stringify(reminders));
  const last = +localStorage.getItem('tf_push_at') || 0;
  if (!force && hash === localStorage.getItem('tf_push_hash') && Date.now() - last < 6 * 3600e3) return false;
  await tfPushApi('/api/sync', { subscription: { endpoint: j.endpoint, keys: j.keys }, reminders, device: tfDevice }, keepalive);
  try { localStorage.setItem('tf_push_hash', hash); localStorage.setItem('tf_push_at', String(Date.now())); } catch (e) { }
  return reminders.length;
}

let tfPushT = null;
/* Dipanggil setiap data tersimpan (lihat core.js). Ditunda sebentar agar tidak membanjiri server. */
function tfPushQueue() {
  if (!tfPushOn()) return;
  clearTimeout(tfPushT);
  tfPushT = setTimeout(() => { tfPushT = null; if (navigator.onLine) tfPushSync(false).catch(() => { }); }, 1500);
}
/* Saat aplikasi akan ditutup/disembunyikan, kirim sekarang juga jika masih ada perubahan yang tertunda. */
function tfPushFlush() {
  if (tfPushT === null || !tfPushOn()) return;
  clearTimeout(tfPushT); tfPushT = null;
  tfPushSync(false, undefined, true).catch(() => { });
}

async function tfPushEnable() {
  if (!tfPushSupported()) throw new Error('Browser ini belum mendukung notifikasi push.');
  if (!tfPushUrl()) throw new Error('Fitur push belum dikonfigurasi oleh admin aplikasi.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Izin notifikasi tidak diberikan. Izinkan notifikasi untuk situs ini di pengaturan browser.');
  const reg = await tfPushReg();
  const sub = await tfPushSubscribe(reg);
  localStorage.setItem('tf_push_on', '1');
  await tfPushSync(true, sub);
  return sub;
}

async function tfPushDisable() {
  const sub = await tfPushGetSub();
  try { ['tf_push_on', 'tf_push_hash', 'tf_push_at', 'tf_push_test'].forEach(k => localStorage.removeItem(k)); } catch (e) { }
  tfPushSubJson = null;
  if (sub) {
    const ep = sub.endpoint;
    try { await sub.unsubscribe(); } catch (e) { }
    try { await tfPushApi('/api/unsubscribe', { endpoint: ep }); } catch (e) { }
  }
}

/* Uji langsung: server mengirim satu notifikasi sekarang juga. */
async function tfPushTest() {
  const sub = await tfPushGetSub();
  if (!sub) throw new Error('Perangkat ini belum berlangganan. Tekan "Aktifkan notifikasi" dulu.');
  await tfPushSync(true, sub);
  return tfPushApi('/api/test', { endpoint: sub.endpoint });
}

/* Uji sungguhan: pengingat dijadwalkan 90 detik lagi, pengguna menutup aplikasi, lalu cron server yang mengirim. */
async function tfPushTestLater() {
  const sub = await tfPushGetSub();
  if (!sub) throw new Error('Perangkat ini belum berlangganan. Tekan "Aktifkan notifikasi" dulu.');
  const at = Date.now() + 90e3;
  localStorage.setItem('tf_push_test', String(at));
  await tfPushSync(true, sub);
  return at;
}

/* Pemeriksaan menyeluruh dalam bahasa awam. Mengembalikan [{ok, text, hint}]. */
async function tfPushCheck() {
  const R = [], add = (ok, text, hint) => R.push({ ok, text, hint: ok ? '' : (hint || '') });
  if (!tfPushSupported()) {
    add(false, 'Browser ini belum mendukung notifikasi push.', 'Gunakan Chrome/Edge terbaru. Di iPhone: Bagikan > Tambah ke Layar Utama, lalu buka dari ikon itu.');
    return R;
  }
  add(Notification.permission === 'granted', Notification.permission === 'granted' ? 'Izin notifikasi sudah diberikan' : 'Izin notifikasi belum diberikan',
    'Buka pengaturan situs di browser, ubah Notifikasi menjadi Izinkan, lalu tekan Aktifkan notifikasi.');
  let st;
  try { st = await tfPushApi('/api/status'); add(true, 'Server notifikasi dapat dihubungi'); }
  catch (e) { add(false, 'Server notifikasi tidak dapat dihubungi', e.message); return R; }
  add(!!(st.vapid && st.vapid.valid), 'Kunci keamanan server', (st.vapid && st.vapid.message) || 'Beri tahu admin aplikasi: kunci VAPID di Cloudflare perlu diperiksa.');
  const age = st.cronLastRun ? Math.round((st.now - st.cronLastRun) / 1000) : null;
  add(age !== null && age < 180,
    age === null ? 'Jadwal otomatis server belum pernah berjalan' : age < 180 ? 'Jadwal otomatis server berjalan' : 'Jadwal otomatis server berhenti (terakhir ' + Math.round(age / 60) + ' menit lalu)',
    'Beri tahu admin aplikasi: di Cloudflare, Worker teacherflow-push perlu Cron Trigger "* * * * *".');
  const sub = await tfPushGetSub();
  add(!!sub, sub ? 'Perangkat ini sudah berlangganan' : 'Perangkat ini belum berlangganan', 'Tekan Aktifkan notifikasi.');
  if (sub) {
    try { await tfPushSync(true, sub); } catch (e) { add(false, 'Jadwal gagal dikirim ke server', e.message); return R; }
    let d = null;
    try { d = (await tfPushApi('/api/status', { endpoint: sub.endpoint })).device; } catch (e) { }
    add(!!(d && d.registered), 'Perangkat terdaftar di server', 'Tekan Matikan lalu Aktifkan notifikasi lagi.');
    if (d && d.registered) {
      R.push({ ok: d.pending > 0, text: d.pending > 0 ? d.pending + ' pengingat terjadwal. Berikutnya: ' + tfPushFmt(d.nextAt) : 'Belum ada pengingat dalam 7 hari ke depan', hint: d.pending > 0 ? '' : 'Buat agenda atau tugas dengan tenggat dulu.' });
    }
  }
  if (st.lastError && st.now - st.lastError.at < 864e5) add(false, 'Kesalahan terakhir di server: ' + (st.lastError.message || 'tidak diketahui'), 'Sampaikan pesan ini ke admin aplikasi.');
  return R;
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
if (typeof window !== 'undefined') {
  window.addEventListener('load', () => setTimeout(tfPushBoot, 3000));
  window.addEventListener('pagehide', tfPushFlush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') tfPushFlush(); });
}

/* ---------- Kotak pengaturan ---------- */
async function tfPushUi() {
  const box = $('st-push-box');
  if (!box) return;
  const BTN = 'px-3 py-2 rounded-xl font-semibold ';
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  let h = '<p class="font-semibold text-slate-200"><i class="fa-solid fa-bell text-blue-400"></i> Notifikasi saat aplikasi ditutup</p>';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (!tfPushUrl()) {
    h += '<p class="text-[11px] text-slate-400">Fitur ini belum diaktifkan oleh admin aplikasi.</p>';
  } else if (!tfPushSupported()) {
    h += `<p class="text-[11px] text-slate-400">${ios && !isStandalone()
      ? 'Di iPhone/iPad (iOS 16.4+): ketuk Bagikan &gt; <b>Tambah ke Layar Utama</b>, lalu buka TeacherFlow dari ikon di layar utama untuk mengaktifkan notifikasi.'
      : 'Browser ini belum mendukung notifikasi push. Coba Chrome atau Edge terbaru.'}</p>`;
  } else if (tfPushOn() && await tfPushGetSub()) {
    const last = +localStorage.getItem('tf_push_at') || 0;
    h += `<p class="text-[11px] text-emerald-400"><i class="fa-solid fa-circle-check"></i> Aktif di perangkat ini${last ? ' · jadwal diperbarui ' + tfPushFmt(last) : ''}.</p>
      <p class="text-[11px] text-slate-400">Pengingat agenda dan deadline akan muncul walau aplikasi ditutup.</p>
      <div class="flex gap-2 flex-wrap"><button type="button" id="st-push-test" class="${BTN}glass-card text-slate-200">Uji sekarang</button>
      <button type="button" id="st-push-later" class="${BTN}glass-card text-slate-200">Uji saat aplikasi ditutup</button>
      <button type="button" id="st-push-check" class="${BTN}glass-card text-slate-200">Cek masalah</button>
      <button type="button" id="st-push-off" class="${BTN}glass-card text-rose-300">Matikan</button></div>
      <div id="st-push-res" class="text-[11px] text-slate-300 space-y-1"></div>`;
  } else {
    h += `<p class="text-[11px] text-slate-400">Dapatkan pengingat agenda dan deadline walau aplikasi ditutup atau layar terkunci.${perm === 'denied' ? ' <b class="text-rose-300">Izin notifikasi diblokir browser. Buka pengaturan situs lalu pilih Izinkan untuk Notifikasi.</b>' : ''}</p>
      <button type="button" id="st-push-on" class="${BTN}bg-blue-600 text-white">Aktifkan notifikasi</button>`;
  }
  box.innerHTML = h;

  const res = $('st-push-res');
  const note = (t, cls) => { if (res) { res.innerHTML = ''; const p = document.createElement('p'); p.className = cls || ''; p.textContent = t; res.appendChild(p); } };
  const busy = (b, on) => { b.disabled = on; b.style.opacity = on ? .6 : 1; };
  const run = (id, fn, ok, refresh) => {
    const b = $(id); if (!b) return;
    b.onclick = async () => {
      busy(b, true);
      try { const r = await fn(); const m = typeof ok === 'function' ? ok(r) : ok; showToast(m, 'success', 8000); note(m, 'text-emerald-400'); }
      catch (e) { showToast(e.message || 'Gagal.', 'error', 8000); note(e.message || 'Gagal.', 'text-rose-300'); }
      busy(b, false); if (refresh) tfPushUi();
    };
  };
  run('st-push-on', tfPushEnable, 'Notifikasi aktif. Coba tekan "Uji sekarang".', true);
  run('st-push-off', tfPushDisable, 'Notifikasi dimatikan.', true);
  run('st-push-test', tfPushTest, 'Uji dikirim. Notifikasi akan muncul sebentar lagi.');
  run('st-push-later', tfPushTestLater, at => 'Sekarang TUTUP aplikasi. Notifikasi uji akan muncul sekitar pukul ' + new Date(at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + '.');
  const ck = $('st-push-check');
  if (ck) ck.onclick = async () => {
    busy(ck, true); note('Memeriksa...');
    try {
      const R = await tfPushCheck();
      res.innerHTML = '';
      R.forEach(x => {
        const p = document.createElement('p');
        p.className = x.ok ? 'text-emerald-400' : 'text-rose-300';
        p.textContent = (x.ok ? '✓ ' : '✗ ') + x.text + (x.hint ? ' — ' + x.hint : '');
        res.appendChild(p);
      });
    } catch (e) { note(e.message || 'Pemeriksaan gagal.', 'text-rose-300'); }
    busy(ck, false);
  };
}
