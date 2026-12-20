// Data layer. On Netlify it calls /api (a Netlify Function that stores data in Netlify Blobs).
// Opened straight from disk (file://) or with ?demo in the URL, it runs a demo that saves in this browser only.
window.API = (() => {
  const live = location.protocol !== 'file:' && !/[?&]demo\b/.test(location.search);
  const TOKEN = 'rigcheck.admin.token';

  // ---------- Netlify ----------
  async function call(path, { method = 'GET', body, code, auth } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (code !== undefined) headers['x-crew-code'] = code || '';
    if (auth) headers.authorization = 'Bearer ' + (localStorage.getItem(TOKEN) || '');
    let res;
    try { res = await fetch('api/' + path, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' }); }
    catch { throw new Error('Could not reach the server. Check your connection.'); }
    let data = null; try { data = await res.json(); } catch {}
    if (!res.ok) {
      if (res.status === 401 && auth) localStorage.removeItem(TOKEN);
      throw new Error((data && data.error) || (res.status === 404 ? 'Server function not found. Deploy with Git or the Netlify CLI, not drag-and-drop (see README).' : 'Server error ' + res.status));
    }
    return data;
  }
  let pub, adm;
  const publicData = code => (pub && pub.code === code ? pub.p : (pub = { code, p: call('public', { code }).catch(e => { pub = null; throw e; }) }).p);
  const admin = () => adm || (adm = call('admin/data', { auth: true }).finally(() => setTimeout(() => adm = null, 1500)));
  const post = (path, body) => { adm = null; return call('admin/' + path, { method: 'POST', body, auth: true }); };
  const sortLive = a => a.slice().sort((x, y) => (x.sort - y.sort) || String(x.id).localeCompare(String(y.id), undefined, { numeric: true }));

  const Live = {
    mode: 'live',
    async units() { return sortLive((await publicData(localStorage.getItem('rigcheck.code') || '')).units); },
    async template(id) { return (await publicData(localStorage.getItem('rigcheck.code') || '')).templates.find(t => t.id === id) || null; },
    async settings() {
      if (localStorage.getItem(TOKEN) && location.pathname.includes('admin')) { try { return (await admin()).config.settings; } catch {} }
      return (await publicData(localStorage.getItem('rigcheck.code') || '')).settings;
    },
    async access(code) { pub = null; return (await publicData(code || '')).access; },
    async openIssues(code, unit) { return (await call('unit?id=' + encodeURIComponent(unit), { code })).issues; },
    async unitExpirations(code, unit) { return (await call('unit?id=' + encodeURIComponent(unit), { code })).expirations; },
    async submit(code, payload) { return (await call('submit', { method: 'POST', body: { payload }, code })).id; },
    async session() { if (!localStorage.getItem(TOKEN)) return null; try { return await call('admin/me', { auth: true }); } catch { return null; } },
    async signIn(email, password) { const r = await call('login', { method: 'POST', body: { email, password } }); localStorage.setItem(TOKEN, r.token); return { email: r.email }; },
    async signOut() { localStorage.removeItem(TOKEN); },
    async allUnits() { return sortLive((await admin()).config.units); },
    async templates() { return (await admin()).config.templates.slice().sort((a, b) => a.name.localeCompare(b.name)); },
    async checks({ unit, since, limit = 500 } = {}) { return (await admin()).state.checks.filter(c => (!unit || c.unit_id === unit) && (!since || c.submitted_at >= since)).slice(0, limit); },
    async check(id) { return call('admin/check?id=' + encodeURIComponent(id), { auth: true }); },
    async issues({ status = 'active', since } = {}) { return (await admin()).state.issues.filter(i => (status === 'all' || (status === 'resolved') === (i.status === 'resolved')) && (!since || i.last_seen >= since)); },
    async expirations() { return (await admin()).state.expirations.slice().sort((a, b) => a.exp_date.localeCompare(b.exp_date)); },
    updateIssue: (id, patch) => post('issue', { id, patch }),
    deleteExpiration: (unit, key) => post('exp-delete', { unit, key }),
    saveUnit: unit => post('unit', { unit }),
    saveTemplate: template => post('template', { template }),
    deleteTemplate: id => post('template-delete', { id }),
    saveSettings: data => post('settings', { data }),
    setCrewCode: code => post('crew-code', { code }),
    admins: () => call('admin/admins', { auth: true, method: 'POST', body: {} }),
    addAdmin: (email, password) => post('admin-add', { email, password }),
    removeAdmin: email => post('admin-remove', { email }),
  };

  // ---------- Demo (this browser only) ----------
  const KEY = 'rigcheck.demo.v1';
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
  const clone = x => JSON.parse(JSON.stringify(x));
  function db() {
    let d; try { d = JSON.parse(localStorage.getItem(KEY)); } catch {}
    if (!d) {
      const t = { id: uid(), name: window.DEFAULT_TEMPLATE.name, groups: clone(window.DEFAULT_TEMPLATE.groups), updated_at: new Date().toISOString() };
      d = { templates: [t], checks: [], issues: [], expirations: [], crewCode: null,
        settings: { orgName: 'EMS', checkEveryHours: 24, expWarnDays: 30, o2MainMin: 500, o2PortableMin: 500, fuelMin: 50, serviceWarnMiles: 500 },
        units: ['881', '882', '883', '886', '887'].map((id, i) => ({ id, name: 'Medic ' + id, level: 'ALS', template_id: t.id, active: true, out_of_service: false, oos_reason: '', next_service_miles: null, sort: i + 1 })) };
      put(d);
    }
    return d;
  }
  function put(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { throw new Error('Browser storage is full or blocked.'); } }
  const sortUnits = a => a.sort((x, y) => (x.sort - y.sort) || String(x.id).localeCompare(String(y.id), undefined, { numeric: true }));
  const codeOk = (d, c) => !d.crewCode || d.crewCode === (c || '').trim();
  const later = x => new Promise(r => setTimeout(() => r(clone(x)), 60));

  const Demo = {
    mode: 'demo',
    units() { return later(sortUnits(db().units.filter(u => u.active))); },
    allUnits() { return later(sortUnits(db().units)); },
    templates() { return later(db().templates); },
    template(id) { return later(db().templates.find(t => t.id === id) || null); },
    settings() { return later(db().settings); },
    access(code) { const d = db(); return later({ required: !!d.crewCode, ok: codeOk(d, code) }); },
    openIssues(code, unit) { const d = db(); if (!codeOk(d, code)) throw new Error('Invalid crew code'); return later(d.issues.filter(i => i.unit_id === unit && i.status !== 'resolved')); },
    unitExpirations(code, unit) { const d = db(); if (!codeOk(d, code)) throw new Error('Invalid crew code'); return later(d.expirations.filter(e => e.unit_id === unit).map(e => ({ item_key: e.item_key, exp_date: e.exp_date }))); },
    async submit(code, p) {
      const d = db(); if (!codeOk(d, code)) throw new Error('Invalid crew code');
      if (!d.units.some(u => u.id === p.unit_id && u.active)) throw new Error('Unknown unit ' + p.unit_id);
      const id = uid(), now = new Date().toISOString(), num = v => v === '' || v == null ? null : Math.round(+v);
      d.checks.unshift({ id, unit_id: p.unit_id, submitted_at: now, shift_date: p.shift_date, shift_time: p.shift_time, crew: p.crew || '',
        odometer: num(p.odometer), fuel: num(p.fuel), o2_main: num(p.o2_main), o2_portable: num(p.o2_portable), notes: p.notes || '',
        template_name: p.template_name || '', total: p.total, reviewed: p.reviewed, flagged: p.flagged, na: p.na, items: p.items || [] });
      for (const i of p.issues || []) {
        const old = d.issues.find(x => x.unit_id === p.unit_id && x.item_key === i.key && x.category === i.category && x.status !== 'resolved');
        if (old) Object.assign(old, { last_seen: now, times_reported: old.times_reported + 1, check_id: id, note: i.note || old.note, qty: i.qty ?? null, exp_date: i.exp_date || null });
        else d.issues.unshift({ id: uid(), unit_id: p.unit_id, item_key: i.key, category: i.category, section: i.section || '', item: i.item || '', detail: i.detail || '',
          note: i.note || '', qty: i.qty ?? null, par: i.par ?? null, exp_date: i.exp_date || null, status: 'open', created_at: now, last_seen: now,
          times_reported: 1, reported_by: p.crew || '', check_id: id, admin_note: '', resolved_at: null, resolved_by: '' });
      }
      const cleared = new Set(p.cleared || []);
      for (const x of d.issues) if (x.unit_id === p.unit_id && x.status !== 'resolved' && ['restock', 'medication', 'expired'].includes(x.category) && cleared.has(x.item_key + '|' + x.category))
        Object.assign(x, { status: 'resolved', resolved_at: now, resolved_by: 'Crew check: ' + (p.crew || ''), check_id: id });
      for (const e of p.expirations || []) {
        const old = d.expirations.find(x => x.unit_id === p.unit_id && x.item_key === e.key), row = { unit_id: p.unit_id, item_key: e.key, section: e.section || '', item: e.item || '', detail: e.detail || '', exp_date: e.exp_date, check_id: id, updated_at: now };
        if (old) Object.assign(old, row); else d.expirations.push(row);
      }
      d.checks = d.checks.slice(0, 400); put(d); return later(id);
    },
    session() { return later(sessionStorage.getItem('rigcheck.demo.admin') ? { email: sessionStorage.getItem('rigcheck.demo.admin') } : null); },
    signIn(email) { sessionStorage.setItem('rigcheck.demo.admin', email || 'demo@admin'); return this.session(); },
    signOut() { sessionStorage.removeItem('rigcheck.demo.admin'); return later(null); },
    checks({ unit, since, limit = 500 } = {}) {
      return later(db().checks.filter(c => (!unit || c.unit_id === unit) && (!since || c.submitted_at >= since)).slice(0, limit).map(({ items, ...c }) => c));
    },
    check(id) { return later(db().checks.find(c => c.id === id)); },
    issues({ status = 'active', since } = {}) {
      return later(db().issues.filter(i => (status === 'all' || (status === 'resolved') === (i.status === 'resolved')) && (!since || i.last_seen >= since)));
    },
    updateIssue(id, patch) { const d = db(), i = d.issues.find(x => x.id === id); Object.assign(i, patch); put(d); return later(i); },
    expirations() { return later(db().expirations.sort((a, b) => a.exp_date.localeCompare(b.exp_date))); },
    deleteExpiration(unit, key) { const d = db(); d.expirations = d.expirations.filter(x => !(x.unit_id === unit && x.item_key === key)); put(d); return later(null); },
    saveUnit(u) { const d = db(), i = d.units.findIndex(x => x.id === u.id); if (i < 0) d.units.push(u); else d.units[i] = { ...d.units[i], ...u }; put(d); return later(u); },
    saveTemplate(t) { const d = db(); t = { ...t, id: t.id || uid(), updated_at: new Date().toISOString() }; const i = d.templates.findIndex(x => x.id === t.id); if (i < 0) d.templates.push(t); else d.templates[i] = t; put(d); return later(t); },
    deleteTemplate(id) { const d = db(); d.templates = d.templates.filter(t => t.id !== id); d.units.forEach(u => { if (u.template_id === id) u.template_id = null; }); put(d); return later(null); },
    saveSettings(data) { const d = db(); d.settings = data; put(d); return later(null); },
    setCrewCode(code) { const d = db(); d.crewCode = (code || '').trim() || null; put(d); return later(null); },
    admins() { return later([{ email: sessionStorage.getItem('rigcheck.demo.admin') || 'demo@admin', added: new Date().toISOString() }]); },
    addAdmin() { return later({ ok: true }); },
    removeAdmin() { return later({ ok: true }); },
    reset() { localStorage.removeItem(KEY); },
  };

  return live ? Live : Demo;
})();

// ---------- Shared helpers ----------
window.U = {
  esc: x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
  has: v => v !== undefined && v !== null && v !== '',
  today() { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); },
  now() { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(11, 16); },
  daysUntil(date) { if (!date) return null; const [y, m, d] = date.split('-').map(Number); const t = new Date(); return Math.round((new Date(y, m - 1, d) - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 864e5); },
  key: (g, r) => [g, r.name, r.detail || ''].join('|').toLowerCase().replace(/\s+/g, ' ').trim(),
  ago(ts) {
    if (!ts) return 'never'; const m = Math.round((Date.now() - new Date(ts)) / 6e4);
    if (m < 1) return 'just now'; if (m < 60) return m + ' min ago'; const h = Math.round(m / 60); if (h < 36) return h + ' h ago'; return Math.round(h / 24) + ' days ago';
  },
  when: ts => ts ? new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '',
  date: d => { if (!d) return ''; const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }); },
  CATS: { vehicle: 'Vehicle', equipment: 'Equipment', restock: 'Restock', medication: 'Medication', expired: 'Expired' },
  toast(msg, bad) {
    let t = document.getElementById('toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
    t.textContent = msg; t.className = 'show' + (bad ? ' bad' : ''); clearTimeout(t._t); t._t = setTimeout(() => t.className = '', bad ? 6000 : 2600);
  },
};
