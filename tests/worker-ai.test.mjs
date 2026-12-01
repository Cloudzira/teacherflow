import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker.js';

const rows = new Map();
const DB = { prepare(sql) { let a = []; const st = {
  bind(...x) { a = x; return st; },
  async first() { if (/SELECT reminders FROM subs WHERE id=/.test(sql)) return rows.has(a[0]) ? { reminders: rows.get(a[0]) } : null; return null; },
  async run() { if (/INSERT INTO subs/.test(sql)) rows.set(a[0], a[1]); return {}; } }; return st; } };
const env = { GEMINI_API_KEY: 'SECRET-KEY', ALLOWED_ORIGIN: 'https://guru.example', DB, AI_DAILY_LIMIT: '2' };
const body = (o) => JSON.stringify({ model: 'gemini-3.5-flash', body: { contents: [{ role: 'user', parts: [{ text: 'hai' }] }], ...o } });
const req = (b, origin = 'https://guru.example') => new Request('https://w.test/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) }, body: b });
let seen;
globalThis.fetch = async (url, o) => { seen = { url, o }; return new Response('{"candidates":[]}', { status: 200 }); };

test('proksi AI: meneruskan ke Gemini dengan kunci server, kunci tidak bocor ke klien', async () => {
  rows.clear();
  const r = await worker.fetch(req(body({ tools: [{ url_context: {} }] })), env);
  assert.equal(r.status, 200);
  assert.ok(seen.url.includes('/models/gemini-3.5-flash:generateContent'));
  assert.equal(seen.o.headers['x-goog-api-key'], 'SECRET-KEY');
  assert.ok(!(await r.text()).includes('SECRET-KEY'));
});
test('proksi AI: menolak origin lain, tanpa origin, ALLOWED_ORIGIN kosong/*', async () => {
  assert.equal((await worker.fetch(req(body({}), 'https://jahat.example'), env)).status, 403);
  assert.equal((await worker.fetch(req(body({}), null), env)).status, 403);
  assert.equal((await worker.fetch(req(body({})), { ...env, ALLOWED_ORIGIN: '*' })).status, 403);
  assert.equal((await worker.fetch(req(body({})), { ...env, ALLOWED_ORIGIN: '' })).status, 403);
});
test('proksi AI: belum dikonfigurasi, model/alat tidak sah, batas harian', async () => {
  rows.clear();
  const none = await worker.fetch(req(body({})), { ...env, GEMINI_API_KEY: '' });
  assert.equal(none.status, 503); assert.equal((await none.json()).code, 'noai');
  assert.equal((await worker.fetch(req(JSON.stringify({ model: '../x', body: { contents: [] } })), env)).status, 400);
  assert.equal((await worker.fetch(req(body({ tools: [{ code_execution: {} }] })), env)).status, 400);
  assert.equal((await worker.fetch(req(body({})), env)).status, 200);
  assert.equal((await worker.fetch(req(body({})), env)).status, 200);
  const lim = await worker.fetch(req(body({})), env);
  assert.equal(lim.status, 429); assert.equal((await lim.json()).code, 'limit');
});
test('status AI', async () => {
  const r = await worker.fetch(new Request('https://w.test/api/ai-status', { headers: { Origin: 'https://guru.example' } }), { ...env, GEMINI_MODEL: 'gemini-3.5-flash' });
  const j = await r.json(); assert.equal(j.configured, true); assert.equal(j.model, 'gemini-3.5-flash');
  assert.equal((await (await worker.fetch(new Request('https://w.test/api/ai-status'), { ...env, GEMINI_API_KEY: '' })).json()).configured, false);
});
