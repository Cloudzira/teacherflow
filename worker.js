/* ============================================================================
   TeacherFlow Push Worker - SATU BERKAS (siap ditempel di dashboard Cloudflare)
   Tempel SELURUH isi berkas ini ke editor Worker, ganti semua kode bawaan.
   Tidak perlu mengedit apa pun di sini; pengaturan dilakukan lewat
   Settings > Variables and Secrets di dashboard (lihat PANDUAN-TANPA-TERMINAL.md).
   ============================================================================ */

/* ===== Bagian 1: Web Push (enkripsi + VAPID) ===== */
/* Web Push tanpa pustaka: enkripsi aes128gcm (RFC 8291) + autentikasi VAPID (RFC 8292).
   Hanya memakai WebCrypto, sehingga berjalan di Cloudflare Workers dan Node 20+. */

const enc = new TextEncoder();

function b64uToBytes(s) {
  s = String(s).replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

function bytesToB64u(b) {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = '';
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function hkdf(salt, ikm, info, bits) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bits));
}

/**
 * Mengenkripsi payload untuk satu langganan.
 * sub: { p256dh, auth } (base64url, persis seperti dari PushSubscription.toJSON().keys)
 * opts.salt / opts.keyPair hanya untuk pengujian.
 */
async function encryptPayload(sub, payload, opts = {}) {
  const uaPub = b64uToBytes(sub.p256dh);
  const authSecret = b64uToBytes(sub.auth);
  if (uaPub.length !== 65 || uaPub[0] !== 4) throw new Error('p256dh tidak valid');
  if (authSecret.length !== 16) throw new Error('auth tidak valid');
  if (payload.length > 3800) throw new Error('payload terlalu besar');

  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const kp = opts.keyPair || await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, kp.privateKey, 256));
  const salt = opts.salt || crypto.getRandomValues(new Uint8Array(16));

  const ikm = await hkdf(authSecret, ecdh, concat(enc.encode('WebPush: info\0'), uaPub, asPub), 256);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 128);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 96);

  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(payload, new Uint8Array([2]))));

  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = 65;
  return concat(header, asPub, cipher);
}

/** Mengimpor kunci privat VAPID dari pasangan (publik 65 byte base64url, d 32 byte base64url). */
async function importVapidKey(publicKey, privateD) {
  const pub = b64uToBytes(publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('VAPID_PUBLIC tidak valid');
  const jwk = { kty: 'EC', crv: 'P-256', x: bytesToB64u(pub.slice(1, 33)), y: bytesToB64u(pub.slice(33, 65)), d: privateD, ext: true };
  return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

const jwtCache = new Map(); // audience -> { header, exp }

/** Nilai header Authorization VAPID untuk satu endpoint. */
async function vapidAuthorization(endpoint, vapid, now = Date.now()) {
  const aud = new URL(endpoint).origin;
  const hit = jwtCache.get(aud);
  if (hit && hit.exp * 1000 - now > 3600e3 && hit.pub === vapid.publicKey) return hit.header;
  const exp = Math.floor(now / 1000) + 12 * 3600;
  const input = bytesToB64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))) + '.' +
    bytesToB64u(enc.encode(JSON.stringify({ aud, exp, sub: vapid.subject })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, vapid.privateKey, enc.encode(input));
  const header = `vapid t=${input}.${bytesToB64u(sig)}, k=${vapid.publicKey}`;
  jwtCache.set(aud, { header, exp, pub: vapid.publicKey });
  return header;
}

/**
 * Mengirim satu push. Mengembalikan Response dari layanan push
 * (201 = diterima, 404/410 = langganan sudah tidak berlaku).
 * vapid: { publicKey, privateKey (CryptoKey), subject }
 */
async function sendPush(sub, payloadObj, vapid, { ttl = 600, urgency = 'high', fetchImpl = fetch } = {}) {
  const body = await encryptPayload(sub, enc.encode(JSON.stringify(payloadObj)));
  return fetchImpl(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidAuthorization(sub.endpoint, vapid),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(ttl),
      Urgency: urgency,
    },
    body,
  });
}

/* ===== Bagian 2: API + cron ===== */
/* TeacherFlow Push Worker (Cloudflare Workers, paket gratis).
   - Klien mengirim langganan push + daftar pengingat 7 hari ke depan (/api/sync).
   - Cron tiap menit mengirim pengingat yang sudah jatuh tempo lewat Web Push. */

const MAX_BODY_BYTES = 128 * 1024;
const MAX_REMINDERS = 300;
const STALE_MS = 10 * 60 * 1000;        // pengingat lebih tua dari ini dibuang, bukan dikirim terlambat
const FUTURE_MS = 8 * 24 * 3600 * 1000; // jendela pengingat yang diterima
const MAX_SUBS_PER_RUN = 10;            // batas subrequest paket gratis = 50 per invokasi
const MAX_PUSH_PER_SUB = 3;
const SENT_KEEP_MS = 24 * 3600 * 1000;
const ABANDONED_MS = 60 * 24 * 3600 * 1000;

/* Hanya layanan push resmi browser yang boleh dihubungi Worker (mencegah penyalahgunaan sebagai proxy). */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)notify\.windows\.com$/,
];

const json = (data, status, cors) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...(cors || {}) } });

function corsFor(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = String(env.ALLOWED_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
  const base = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (!origin) return base;
  if (allowed.includes('*')) return { ...base, 'Access-Control-Allow-Origin': '*' };
  if (allowed.includes(origin)) return { ...base, 'Access-Control-Allow-Origin': origin };
  return null;
}

async function sha256hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function validSubscription(sub) {
  if (!sub || typeof sub.endpoint !== 'string' || sub.endpoint.length > 1000) return false;
  let u;
  try { u = new URL(sub.endpoint); } catch { return false; }
  if (u.protocol !== 'https:' || !PUSH_HOSTS.some((re) => re.test(u.hostname))) return false;
  const k = sub.keys || {};
  return typeof k.p256dh === 'string' && k.p256dh.length >= 80 && k.p256dh.length <= 100 &&
    typeof k.auth === 'string' && k.auth.length >= 20 && k.auth.length <= 30;
}

function cleanReminders(arr, now) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const r of arr.slice(0, MAX_REMINDERS * 2)) {
    const at = Math.floor(Number(r && r.at));
    if (!Number.isFinite(at) || at < now - 2 * 60e3 || at > now + FUTURE_MS) continue;
    const title = String(r.title ?? '').slice(0, 100);
    if (!title) continue;
    out.push({ k: String(r.k ?? '').slice(0, 80), at, title, body: String(r.body ?? '').slice(0, 180), tag: String(r.tag || title).slice(0, 100) });
  }
  out.sort((a, b) => a.at - b.at);
  return out.slice(0, MAX_REMINDERS);
}

const dedupKey = (r) => r.k + '@' + r.at;
const parseArr = (s) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v : []; } catch { return []; } };

let vapidCache = null;
async function getVapid(env) {
  if (!env.VAPID_PUBLIC || !env.VAPID_PRIVATE) throw new Error('VAPID_PUBLIC/VAPID_PRIVATE belum diatur');
  const sig = env.VAPID_PUBLIC + '|' + env.VAPID_SUBJECT;
  if (vapidCache && vapidCache.sig === sig) return vapidCache.v;
  const v = { publicKey: env.VAPID_PUBLIC, privateKey: await importVapidKey(env.VAPID_PUBLIC, env.VAPID_PRIVATE), subject: env.VAPID_SUBJECT || 'mailto:admin@example.com' };
  vapidCache = { sig, v };
  return v;
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw Object.assign(new Error('Permintaan terlalu besar'), { status: 413 });
  try { return JSON.parse(text); } catch { throw Object.assign(new Error('JSON tidak valid'), { status: 400 }); }
}

async function handleSync(request, env, cors, now) {
  const body = await readJson(request);
  if (!validSubscription(body.subscription)) return json({ error: 'Langganan push tidak valid' }, 400, cors);
  const { endpoint, keys } = body.subscription;
  const id = await sha256hex(endpoint);
  const row = await env.DB.prepare('SELECT sent FROM subs WHERE id=?').bind(id).first();
  const sentSet = new Set(parseArr(row && row.sent).map((x) => x[0]));
  const list = cleanReminders(body.reminders, now).filter((r) => !sentSet.has(dedupKey(r)));
  await env.DB.prepare(
    `INSERT INTO subs(id,endpoint,p256dh,auth,reminders,sent,next_at,fails,updated_at) VALUES(?,?,?,?,?,'[]',?,0,?)
     ON CONFLICT(id) DO UPDATE SET endpoint=excluded.endpoint,p256dh=excluded.p256dh,auth=excluded.auth,
       reminders=excluded.reminders,next_at=excluded.next_at,fails=0,updated_at=excluded.updated_at`
  ).bind(id, endpoint, keys.p256dh, keys.auth, JSON.stringify(list), list.length ? list[0].at : null, now).run();
  return json({ ok: true, count: list.length }, 200, cors);
}

async function handleUnsubscribe(request, env, cors) {
  const body = await readJson(request);
  if (typeof body.endpoint !== 'string' || body.endpoint.length > 1000) return json({ error: 'endpoint tidak valid' }, 400, cors);
  await env.DB.prepare('DELETE FROM subs WHERE id=?').bind(await sha256hex(body.endpoint)).run();
  return json({ ok: true }, 200, cors);
}

async function handleTest(request, env, cors, now) {
  const body = await readJson(request);
  if (typeof body.endpoint !== 'string') return json({ error: 'endpoint tidak valid' }, 400, cors);
  const id = await sha256hex(body.endpoint);
  const row = await env.DB.prepare('SELECT endpoint,p256dh,auth,last_test FROM subs WHERE id=?').bind(id).first();
  if (!row) return json({ error: 'Perangkat belum terdaftar. Nonaktifkan lalu aktifkan push lagi.' }, 404, cors);
  if (now - row.last_test < 15000) return json({ error: 'Tunggu beberapa detik sebelum uji berikutnya.' }, 429, cors);
  await env.DB.prepare('UPDATE subs SET last_test=? WHERE id=?').bind(now, id).run();
  const res = await sendPush(
    { endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth },
    { title: 'Uji push TeacherFlow', body: 'Berhasil! Pengingat akan sampai walau aplikasi ditutup.', tag: 'tf-test', url: './' },
    await getVapid(env), { ttl: 120 }
  );
  if (res.status === 404 || res.status === 410) {
    await env.DB.prepare('DELETE FROM subs WHERE id=?').bind(id).run();
    return json({ error: 'Langganan sudah tidak berlaku. Aktifkan push lagi.' }, 410, cors);
  }
  return json({ ok: res.status >= 200 && res.status < 300, status: res.status }, res.ok ? 200 : 502, cors);
}

async function handleRequest(request, env, now = Date.now()) {
  const cors = corsFor(request, env);
  if (cors === null) return json({ error: 'Origin tidak diizinkan' }, 403);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const path = new URL(request.url).pathname;
  try {
    if (request.method === 'GET' && path === '/api/health') return json({ ok: true, time: now }, 200, cors);
    if (request.method === 'GET' && path === '/api/vapid') return json({ publicKey: env.VAPID_PUBLIC || '' }, 200, cors);
    if (request.method === 'POST' && path === '/api/sync') return await handleSync(request, env, cors, now);
    if (request.method === 'POST' && path === '/api/unsubscribe') return await handleUnsubscribe(request, env, cors);
    if (request.method === 'POST' && path === '/api/test') return await handleTest(request, env, cors, now);
    return json({ error: 'Tidak ditemukan' }, 404, cors);
  } catch (e) {
    return json({ error: e.message || 'Kesalahan server' }, e.status || 500, cors);
  }
}

/* ---------- Cron: kirim pengingat yang jatuh tempo ---------- */
async function runCron(env, now = Date.now(), sender = sendPush) {
  const { results } = await env.DB.prepare(
    'SELECT id,endpoint,p256dh,auth,reminders,sent,fails FROM subs WHERE next_at IS NOT NULL AND next_at<=? ORDER BY next_at LIMIT ?'
  ).bind(now, MAX_SUBS_PER_RUN).all();
  if (!results || !results.length) return 0;
  const vapid = await getVapid(env);
  const stmts = [];
  let sentCount = 0;

  await Promise.all(results.map(async (row) => {
    const sub = { endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth };
    const keep = [], due = [];
    for (const r of parseArr(row.reminders)) {
      if (r.at > now) keep.push(r);
      else if (r.at < now - STALE_MS) continue;
      else if (due.length < MAX_PUSH_PER_SUB) due.push(r);
      else keep.push(r);
    }
    const sent = parseArr(row.sent).filter((x) => now - x[1] < SENT_KEEP_MS);
    let fails = row.fails, gone = false;

    for (const r of due) {
      let status = 0;
      try {
        const res = await sender(sub, { title: r.title, body: r.body, tag: r.tag || r.title, url: './' }, vapid, { ttl: 600 });
        status = res.status;
      } catch { status = 0; }
      if (status >= 200 && status < 300) { sent.push([dedupKey(r), now]); sentCount++; fails = 0; }
      else if (status === 404 || status === 410) { gone = true; break; }
      else if (status === 0 || status === 429 || status >= 500) keep.push(r); // coba lagi menit berikutnya
      else fails++; // 400/401/403/413: tidak akan berhasil, buang
    }

    if (gone || fails >= 5) { stmts.push(env.DB.prepare('DELETE FROM subs WHERE id=?').bind(row.id)); return; }
    keep.sort((a, b) => a.at - b.at);
    stmts.push(env.DB.prepare('UPDATE subs SET reminders=?,sent=?,next_at=?,fails=? WHERE id=?')
      .bind(JSON.stringify(keep), JSON.stringify(sent), keep.length ? keep[0].at : null, fails, row.id));
  }));

  if (stmts.length) await env.DB.batch(stmts);
  return sentCount;
}

export default {
  fetch: (request, env) => handleRequest(request, env),
  async scheduled(event, env) {
    const now = Date.now();
    await runCron(env, now);
    const d = new Date(event.scheduledTime || now);
    if (d.getUTCHours() === 3 && d.getUTCMinutes() === 0) {
      await env.DB.prepare('DELETE FROM subs WHERE updated_at<?').bind(now - ABANDONED_MS).run();
    }
  },
};
