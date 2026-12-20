// Rig Check API logic. Storage is Netlify Blobs (one store). Kept separate from the function wrapper so it can be tested.
import { randomBytes, scryptSync, timingSafeEqual, createHmac, randomUUID } from 'node:crypto';
import DEFAULT_TEMPLATE from './default-template.mjs';

const DEFAULT_SETTINGS = { orgName: 'EMS', checkEveryHours: 24, expWarnDays: 30, o2MainMin: 500, o2PortableMin: 500, fuelMin: 50, serviceWarnMiles: 500 };
const KEEP_DAYS = 400;
const CATS = ['vehicle', 'equipment', 'restock', 'medication', 'expired'];

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg, status = 400) => { throw new HttpError(status, msg); };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const str = (v, max = 200) => (v === undefined || v === null ? '' : String(v)).slice(0, max);
const int = v => (v === '' || v === null || v === undefined || !isFinite(+v) ? null : Math.round(+v));
const dateOk = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- passwords & tokens ----------
function hash(pw) { const salt = randomBytes(16).toString('hex'); return salt + ':' + scryptSync(String(pw), salt, 32).toString('hex'); }
function verify(pw, stored) {
  if (!stored) return false; const [salt, h] = stored.split(':');
  const a = scryptSync(String(pw), salt, 32), b = Buffer.from(h, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
const b64 = s => Buffer.from(s).toString('base64url');
function sign(key, payload) { const body = b64(JSON.stringify(payload)); return body + '.' + createHmac('sha256', key).update(body).digest('base64url'); }
function unsign(key, token) {
  const [body, sig] = String(token || '').split('.'); if (!body || !sig) return null;
  const want = createHmac('sha256', key).update(body).digest('base64url');
  if (want.length !== sig.length || !timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString()); return p.exp > Date.now() ? p : null; } catch { return null; }
}

// ---------- storage ----------
async function read(store, key, init) {
  const r = await store.getWithMetadata(key, { type: 'json', consistency: 'strong' });
  return r ? r.data : init();
}
// Read-modify-write with an etag check so two crews submitting at once can't overwrite each other.
async function update(store, key, init, fn) {
  for (let i = 0; i < 10; i++) {
    const r = await store.getWithMetadata(key, { type: 'json', consistency: 'strong' });
    const data = r ? r.data : init();
    const out = await fn(data);
    const w = await store.setJSON(key, data, r ? { onlyIfMatch: r.etag } : { onlyIfNew: true });
    if (w.modified) return out;
    await sleep(40 + Math.random() * 160);
  }
  bad('The server is busy. Try again.', 503);
}
const initConfig = () => {
  const t = { id: randomUUID(), name: DEFAULT_TEMPLATE.name, groups: DEFAULT_TEMPLATE.groups, updated_at: new Date().toISOString() };
  return { settings: { ...DEFAULT_SETTINGS }, templates: [t],
    units: ['881', '882', '883', '886', '887'].map((id, i) => ({ id, name: 'Medic ' + id, level: 'ALS', template_id: t.id, active: true, out_of_service: false, oos_reason: '', next_service_miles: null, sort: i + 1 })) };
};
const initState = () => ({ issues: [], expirations: [], checks: [] });
const initSecrets = () => ({ crewCode: null, admins: [], sessionKey: randomBytes(32).toString('hex') });
async function config(store) {
  const c = await store.getWithMetadata('config', { type: 'json', consistency: 'strong' });
  if (c) return c.data;
  return update(store, 'config', initConfig, d => d); // first run: save defaults
}
async function secrets(store) {
  const s = await store.getWithMetadata('secrets', { type: 'json', consistency: 'strong' });
  if (s) return s.data;
  return update(store, 'secrets', initSecrets, d => d);
}

// ---------- auth helpers ----------
async function crewOk(store, code) { const s = await secrets(store); return !s.crewCode || verify(String(code || '').trim(), s.crewCode); }
async function needCrew(store, req) { if (!(await crewOk(store, req.headers.get('x-crew-code')))) bad('Invalid crew code', 401); }
async function needAdmin(store, req, env) {
  const s = await secrets(store), tok = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  const p = unsign(env.SESSION_SECRET || s.sessionKey, tok);
  if (!p || !s.admins.some(a => a.email === p.email)) bad('Please sign in again.', 401);
  return p.email;
}

// ---------- submit logic ----------
function applyCheck(state, p, id, now) {
  const unit = p.unit_id, crew = str(p.crew, 120);
  state.checks.unshift({ id, unit_id: unit, submitted_at: now, shift_date: dateOk(p.shift_date) ? p.shift_date : null, shift_time: str(p.shift_time, 10), crew,
    odometer: int(p.odometer), fuel: int(p.fuel), o2_main: int(p.o2_main), o2_portable: int(p.o2_portable), notes: str(p.notes, 4000), template_name: str(p.template_name, 120),
    total: int(p.total) || 0, reviewed: int(p.reviewed) || 0, flagged: int(p.flagged) || 0, na: int(p.na) || 0 });
  for (const i of Array.isArray(p.issues) ? p.issues.slice(0, 500) : []) {
    const cat = CATS.includes(i.category) ? i.category : 'restock', key = str(i.key, 300);
    const old = state.issues.find(x => x.unit_id === unit && x.item_key === key && x.category === cat && x.status !== 'resolved');
    if (old) Object.assign(old, { last_seen: now, times_reported: old.times_reported + 1, check_id: id, note: str(i.note, 1000) || old.note, qty: i.qty ?? null, exp_date: dateOk(i.exp_date) ? i.exp_date : null });
    else state.issues.unshift({ id: randomUUID(), unit_id: unit, item_key: key, category: cat, section: str(i.section), item: str(i.item), detail: str(i.detail),
      note: str(i.note, 1000), qty: i.qty ?? null, par: i.par ?? null, exp_date: dateOk(i.exp_date) ? i.exp_date : null, status: 'open', created_at: now, last_seen: now,
      times_reported: 1, reported_by: crew, check_id: id, admin_note: '', resolved_at: null, resolved_by: '' });
  }
  const cleared = new Set(Array.isArray(p.cleared) ? p.cleared.map(String) : []);
  for (const x of state.issues) if (x.unit_id === unit && x.status !== 'resolved' && ['restock', 'medication', 'expired'].includes(x.category) && cleared.has(x.item_key + '|' + x.category))
    Object.assign(x, { status: 'resolved', resolved_at: now, resolved_by: 'Crew check: ' + crew.slice(0, 60), check_id: id });
  for (const e of Array.isArray(p.expirations) ? p.expirations.slice(0, 1000) : []) {
    if (!dateOk(e.exp_date)) continue;
    const key = str(e.key, 300), row = { unit_id: unit, item_key: key, section: str(e.section), item: str(e.item), detail: str(e.detail), exp_date: e.exp_date, check_id: id, updated_at: now };
    const old = state.expirations.find(x => x.unit_id === unit && x.item_key === key);
    old ? Object.assign(old, row) : state.expirations.push(row);
  }
  const cutoff = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString();
  state.checks = state.checks.filter(c => c.submitted_at >= cutoff);
  state.issues = state.issues.filter(i => i.status !== 'resolved' || (i.resolved_at || i.last_seen) >= cutoff);
}

// ---------- router ----------
export async function handle(req, store, env = {}) {
  try {
    const url = new URL(req.url), route = url.pathname.replace(/^.*\/api\//, ''), m = req.method;
    let body = {};
    if (m === 'POST') { const t = await req.text(); if (t.length > 600000) bad('Request too large', 413); try { body = t ? JSON.parse(t) : {}; } catch { bad('Bad JSON'); } }

    // ----- crew (no login) -----
    if (route === 'public' && m === 'GET') {
      const c = await config(store), s = await secrets(store), units = c.units.filter(u => u.active);
      const used = new Set(units.map(u => u.template_id));
      return json({ settings: c.settings, units, templates: c.templates.filter(t => used.has(t.id)),
        access: { required: !!s.crewCode, ok: !s.crewCode || verify(String(req.headers.get('x-crew-code') || '').trim(), s.crewCode) } });
    }
    if (route === 'unit' && m === 'GET') {
      await needCrew(store, req); const id = url.searchParams.get('id'), st = await read(store, 'state', initState);
      return json({ issues: st.issues.filter(i => i.unit_id === id && i.status !== 'resolved'),
        expirations: st.expirations.filter(e => e.unit_id === id).map(e => ({ item_key: e.item_key, exp_date: e.exp_date })) });
    }
    if (route === 'submit' && m === 'POST') {
      await needCrew(store, req);
      const p = body.payload || {}, c = await config(store);
      if (!c.units.some(u => u.id === p.unit_id && u.active)) bad('Unknown unit ' + str(p.unit_id, 20));
      const id = randomUUID(), now = new Date().toISOString();
      await store.setJSON('check/' + id, { id, submitted_at: now, ...p, issues: undefined, cleared: undefined, expirations: undefined });
      await update(store, 'state', initState, st => applyCheck(st, p, id, now));
      return json({ id });
    }

    // ----- admin sign-in -----
    if (route === 'login' && m === 'POST') {
      const email = str(body.email, 200).trim().toLowerCase(), pw = String(body.password || '');
      let s = await secrets(store);
      if (!s.admins.length) { // first admin comes from Netlify environment variables
        if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) bad('No admins yet. Set ADMIN_EMAIL and ADMIN_PASSWORD in Netlify environment variables, then redeploy.', 403);
        if (email === env.ADMIN_EMAIL.trim().toLowerCase() && pw === env.ADMIN_PASSWORD)
          s = await update(store, 'secrets', initSecrets, d => { if (!d.admins.length) d.admins.push({ email, hash: hash(pw), added: new Date().toISOString() }); return d; });
      }
      const a = s.admins.find(x => x.email === email);
      if (!a || !verify(pw, a.hash)) { await sleep(600); bad('Wrong email or password.', 401); }
      return json({ token: sign(env.SESSION_SECRET || s.sessionKey, { email, exp: Date.now() + 7 * 864e5 }), email });
    }

    // ----- admin -----
    if (route.startsWith('admin/')) {
      const me = await needAdmin(store, req, env), r = route.slice(6);
      if (r === 'me') return json({ email: me });
      if (r === 'data' && m === 'GET') { const [c, st] = await Promise.all([config(store), read(store, 'state', initState)]); return json({ config: c, state: st }); }
      if (r === 'check' && m === 'GET') {
        const c = await store.get('check/' + url.searchParams.get('id'), { type: 'json', consistency: 'strong' }); if (!c) bad('Not found', 404);
        const sum = (await read(store, 'state', initState)).checks.find(x => x.id === c.id) || {};
        return json({ ...c, ...sum, items: c.items || [] });
      }
      if (m !== 'POST') bad('Not found', 404);
      if (r === 'issue') return json(await update(store, 'state', initState, st => {
        const i = st.issues.find(x => x.id === body.id); if (!i) bad('Issue not found', 404);
        const p = body.patch || {};
        if (['open', 'in_progress', 'resolved'].includes(p.status)) i.status = p.status;
        if ('admin_note' in p) i.admin_note = str(p.admin_note, 1000);
        if (p.status === 'resolved') { i.resolved_at = new Date().toISOString(); i.resolved_by = me; }
        if (p.status === 'open') { i.resolved_at = null; i.resolved_by = ''; }
        return i;
      }));
      if (r === 'exp-delete') { await update(store, 'state', initState, st => { st.expirations = st.expirations.filter(x => !(x.unit_id === body.unit && x.item_key === body.key)); }); return json({ ok: true }); }
      if (r === 'unit') return json(await update(store, 'config', initConfig, c => {
        const u = body.unit || {}, id = str(u.id, 20).trim(); if (!id) bad('Unit number required');
        const row = { id, name: str(u.name, 60), level: str(u.level, 20) || 'ALS', template_id: u.template_id || null, active: !!u.active, out_of_service: !!u.out_of_service,
          oos_reason: str(u.oos_reason, 200), next_service_miles: int(u.next_service_miles), sort: int(u.sort) || 0 };
        const k = c.units.findIndex(x => x.id === id); k < 0 ? c.units.push(row) : c.units[k] = row; return row;
      }));
      if (r === 'template') return json(await update(store, 'config', initConfig, c => {
        const t = body.template || {}; if (!str(t.name).trim() || !Array.isArray(t.groups)) bad('Checklist needs a name');
        const row = { id: t.id || randomUUID(), name: str(t.name, 120).trim(), groups: t.groups, updated_at: new Date().toISOString() };
        const k = c.templates.findIndex(x => x.id === row.id); k < 0 ? c.templates.push(row) : c.templates[k] = row; return row;
      }));
      if (r === 'template-delete') { await update(store, 'config', initConfig, c => { c.templates = c.templates.filter(t => t.id !== body.id); c.units.forEach(u => { if (u.template_id === body.id) u.template_id = null; }); }); return json({ ok: true }); }
      if (r === 'settings') { await update(store, 'config', initConfig, c => { const d = body.data || {}; c.settings = { ...DEFAULT_SETTINGS }; for (const k in DEFAULT_SETTINGS) if (k in d) c.settings[k] = k === 'orgName' ? str(d[k], 60) : Math.max(0, int(d[k]) || 0); }); return json({ ok: true }); }
      if (r === 'crew-code') { const code = str(body.code, 100).trim(); if (code && code.length < 4) bad('Use at least 4 characters.'); await update(store, 'secrets', initSecrets, s => { s.crewCode = code ? hash(code) : null; }); return json({ ok: true }); }
      if (r === 'admins') return json((await secrets(store)).admins.map(a => ({ email: a.email, added: a.added })));
      if (r === 'admin-add') {
        const email = str(body.email, 200).trim().toLowerCase(), pw = String(body.password || '');
        if (!/^\S+@\S+$/.test(email)) bad('Enter a valid email.'); if (pw.length < 8) bad('Password must be at least 8 characters.');
        await update(store, 'secrets', initSecrets, s => { s.admins = s.admins.filter(a => a.email !== email); s.admins.push({ email, hash: hash(pw), added: new Date().toISOString() }); });
        return json({ ok: true });
      }
      if (r === 'admin-remove') {
        await update(store, 'secrets', initSecrets, s => { if (body.email === me) bad('You cannot remove yourself.'); s.admins = s.admins.filter(a => a.email !== body.email); });
        return json({ ok: true });
      }
    }
    bad('Not found', 404);
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message }, err.status);
    console.error(err); return json({ error: 'Server error. Try again.' }, 500);
  }
}
