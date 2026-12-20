// Admin dashboard: readiness overview, issues, expirations, check history, units, checklists, settings.
window.Admin = (() => {
  const { esc: e, has } = U, $ = id => document.getElementById(id);
  const TABS = [['overview', 'Overview'], ['issues', 'Issues'], ['expiring', 'Expiring'], ['checks', 'Checks'], ['units', 'Units'], ['checklist', 'Checklist'], ['settings', 'Settings'], ['labels', 'Labels']];
  let tab = 'overview', S = {}, data = {}, f = { status: 'active', unit: '', cat: '', q: '', win: 'warn', cunit: '' };
  let tplEdit = null, tplDirty = false;

  // ---------- auth ----------
  async function init() {
    if (API.mode === 'demo') $('demo').classList.remove('hidden');
    $('tabs').innerHTML = TABS.map(([k, n]) => `<button id="t-${k}" onclick="Admin.go('${k}')">${n}</button>`).join('');
    window.addEventListener('beforeunload', ev => { if (tplDirty) { ev.preventDefault(); ev.returnValue = ''; } });
    try { const s = await API.session(); s ? start(s) : showLogin(); } catch (err) { showLogin(err.message); }
  }
  function showLogin(msg) { $('login').classList.remove('hidden'); $('app').classList.add('hidden'); $('loginErr').textContent = msg || ''; if (API.mode === 'demo') $('pw').placeholder = 'Anything works in demo mode';
    else if (!msg) $('loginErr').innerHTML = '<span class="muted">First time? Use the ADMIN_EMAIL and ADMIN_PASSWORD you set in Netlify.</span>'; }
  async function signIn() {
    $('loginErr').textContent = '';
    try { start(await API.signIn($('email').value.trim(), $('pw').value)); } catch (err) { $('loginErr').textContent = err.message; }
  }
  async function signOut() { if (tplDirty && !confirm('Discard unsaved checklist changes?')) return; tplDirty = false; await API.signOut(); location.reload(); }
  function start(s) {
    $('who').textContent = s.email; $('outBtn').classList.remove('hidden'); $('tabs').classList.remove('hidden');
    $('login').classList.add('hidden'); $('app').classList.remove('hidden');
    const h = location.hash.slice(1); go(TABS.some(t => t[0] === h) ? h : 'overview');
  }

  // ---------- data ----------
  async function load(keys) {
    const since = new Date(Date.now() - 120 * 864e5).toISOString();
    const jobs = { settings: () => API.settings(), units: () => API.allUnits(), templates: () => API.templates(), checks: () => API.checks({ since, limit: 1000 }),
      issues: () => API.issues({ status: 'all', since: new Date(Date.now() - 365 * 864e5).toISOString() }), exps: () => API.expirations() };
    await Promise.all(keys.map(async k => { data[k] = await jobs[k](); }));
    if (data.settings) { S = { checkEveryHours: 24, expWarnDays: 30, o2MainMin: 500, o2PortableMin: 500, fuelMin: 50, serviceWarnMiles: 500, ...data.settings }; if (S.orgName) $('org').textContent = S.orgName + ' · fleet readiness'; }
  }
  const activeUnits = () => (data.units || []).filter(u => u.active);
  const openIssues = () => (data.issues || []).filter(i => i.status !== 'resolved');
  const lastCheck = id => (data.checks || []).find(c => c.unit_id === id);
  const lastWith = (id, k) => (data.checks || []).find(c => c.unit_id === id && has(c[k]));
  const lastOdo = id => lastWith(id, 'odometer');
  const overdue = u => { const c = lastCheck(u.id); return !c || Date.now() - new Date(c.submitted_at) > S.checkEveryHours * 36e5; };
  const unitName = id => { const u = (data.units || []).find(x => x.id === id); return 'Unit ' + id + (u && u.name && u.name !== id ? ' · ' + u.name : ''); };
  const expState = d => { const n = U.daysUntil(d); return n < 0 ? 'bad' : n <= S.expWarnDays ? 'warn' : ''; };

  async function go(t) {
    if (tplDirty && t !== 'checklist' && !confirm('You have unsaved checklist changes. Leave without saving?')) return;
    if (t !== 'checklist') tplDirty = false;
    if (t === 'labels') { location.href = 'labels.html'; return; }
    tab = t; history.replaceState(null, '', '#' + t);
    for (const [k] of TABS) $('t-' + k).className = k === t ? 'on' : '';
    $('view').innerHTML = '<p class="muted">Loading…</p>';
    try {
      await load(['settings', 'units', 'templates', 'checks', 'issues', 'exps']);
      ({ overview, issues, expiring, checks, units, checklist, settings })[t]();
    } catch (err) { $('view').innerHTML = `<div class="notice bad">${e(err.message)} <button onclick="Admin.go('${t}')">Retry</button></div>`; }
  }

  // ---------- overview ----------
  function overview() {
    const au = activeUnits(), oi = openIssues(), soon = (data.exps || []).filter(x => au.some(u => u.id === x.unit_id));
    const expiredN = soon.filter(x => U.daysUntil(x.exp_date) < 0).length, warnN = soon.filter(x => { const n = U.daysUntil(x.exp_date); return n >= 0 && n <= S.expWarnDays; }).length;
    const maint = oi.filter(i => i.category === 'vehicle' || i.category === 'equipment').length;
    const od = au.filter(overdue), oos = au.filter(u => u.out_of_service);
    const kpi = (n, l, cls, go) => `<button class="kpi ${n ? cls : ''}" onclick="${go}"><b>${n}</b><span>${l}</span></button>`;
    let h = `<div class="kpis">
      ${kpi(oi.length, 'Open issues', 'alert', "Admin.filter({status:'active',cat:'',unit:''},'issues')")}
      ${kpi(maint, 'Vehicle & equipment', 'alert', "Admin.filter({status:'active',cat:'maint',unit:''},'issues')")}
      ${kpi(oi.filter(i => i.category === 'restock').length, 'Restock needed', 'warn', "Admin.filter({status:'active',cat:'restock',unit:''},'issues')")}
      ${kpi(expiredN, 'Expired items', 'alert', "Admin.filter({win:'expired',unit:''},'expiring')")}
      ${kpi(warnN, 'Expire in ' + S.expWarnDays + ' days', 'warn', "Admin.filter({win:'warn',unit:''},'expiring')")}
      ${kpi(od.length, 'Not checked in ' + S.checkEveryHours + ' h', 'alert', "Admin.filter({cunit:''},'checks')")}
    </div>`;
    if (oos.length) h += `<div class="notice bad"><b>Out of service:</b> ${oos.map(u => e(u.id) + (u.oos_reason ? ' (' + e(u.oos_reason) + ')' : '')).join(', ')}</div>`;
    h += '<div class="cards">' + au.map(u => {
      const c = lastCheck(u.id), o = lastOdo(u.id), ui = oi.filter(i => i.unit_id === u.id), ux = soon.filter(x => x.unit_id === u.id);
      const ex = ux.filter(x => U.daysUntil(x.exp_date) < 0).length, ew = ux.filter(x => { const n = U.daysUntil(x.exp_date); return n >= 0 && n <= S.expWarnDays; }).length;
      const m = ui.filter(i => i.category === 'vehicle' || i.category === 'equipment').length;
      const fu = lastWith(u.id, 'fuel'), om = lastWith(u.id, 'o2_main'), op = lastWith(u.id, 'o2_portable'), rm = ui.filter(i => i.category === 'restock' || i.category === 'medication').length;
      const lowO2 = (om && om.o2_main < S.o2MainMin) || (op && op.o2_portable < S.o2PortableMin);
      const toSvc = u.next_service_miles && o ? u.next_service_miles - o.odometer : null;
      const svc = toSvc !== null && toSvc <= S.serviceWarnMiles;
      const cls = u.out_of_service || m || ex || overdue(u) || (toSvc !== null && toSvc <= 0) ? 'alert' : ui.length || ew || lowO2 || svc ? 'warn' : 'good';
      const tags = [
        u.out_of_service ? '<span class="tag bad">Out of service</span>' : '',
        overdue(u) ? '<span class="tag bad">Check overdue</span>' : '',
        m ? `<span class="tag bad">${m} vehicle/equipment</span>` : '',
        rm ? `<span class="tag warn">${rm} restock/med</span>` : '',
        ex ? `<span class="tag bad">${ex} expired</span>` : '', ew ? `<span class="tag warn">${ew} expiring</span>` : '',
        lowO2 ? '<span class="tag warn">Low O₂</span>' : '', svc ? `<span class="tag ${toSvc <= 0 ? 'bad' : 'warn'}">Service ${toSvc <= 0 ? 'overdue' : 'due soon'}</span>` : '',
        cls === 'good' ? '<span class="tag ok">Ready</span>' : '',
      ].join('');
      const num = (v, min, unit) => has(v) ? `<span class="${min != null && v < min ? 'alerttext' : ''}">${v}${unit}</span>` : '<span>—</span>';
      return `<div class="card ${cls}"><div class="flex between"><h3 class="bar" style="font-size:24px;margin:0">${e(u.id)}</h3><small>${e(u.level)}</small></div>${tags}
        <div class="stat"><span>Last check</span><span>${c ? U.ago(c.submitted_at) + ' · ' + e(c.crew) : '<b class="alerttext">none</b>'}</span>
        <span>Fuel</span>${fu ? num(fu.fuel, S.fuelMin, '%') : '<span>—</span>'}
        <span>O₂ main / port.</span><span>${om || op ? (om ? num(om.o2_main, S.o2MainMin, '') : '—') + ' / ' + (op ? num(op.o2_portable, S.o2PortableMin, '') : '—') + ' psi' : '—'}</span>
        <span>Odometer</span><span>${o ? o.odometer.toLocaleString() + ' mi' : '—'}${toSvc !== null ? ` · <span class="${toSvc <= S.serviceWarnMiles ? 'alerttext' : ''}">${toSvc <= 0 ? Math.abs(toSvc).toLocaleString() + ' mi past service' : toSvc.toLocaleString() + ' mi to service'}</span>` : ''}</span></div>
        <div class="flex" style="margin-top:10px"><button onclick="Admin.filter({status:'active',unit:'${e(u.id)}',cat:''},'issues')">Issues ${ui.length}</button><button onclick="Admin.filter({cunit:'${e(u.id)}'},'checks')">History</button>${c ? `<button onclick="Admin.showCheck('${c.id}')">Last check</button>` : ''}</div></div>`;
    }).join('') + '</div>';
    if (!au.length) h += '<div class="panel">No active units. Add them under Units.</div>';
    // Recent activity
    const recent = (data.issues || []).slice().sort((a, b) => b.last_seen.localeCompare(a.last_seen)).slice(0, 8);
    if (recent.length) h += `<h2 style="margin-top:18px">Latest reports</h2><div class="panel tablewrap"><table><tbody>${recent.map(i => `<tr><td><b>${e(i.unit_id)}</b></td><td>${e(i.item)}<small>${e(i.note)}</small></td><td><span class="tag ${i.status === 'resolved' ? 'ok' : 'bad'}">${i.status === 'resolved' ? 'Resolved' : e(U.CATS[i.category])}</span></td><td class="hide-sm"><small>${U.ago(i.last_seen)}</small></td></tr>`).join('')}</tbody></table></div>`;
    $('view').innerHTML = h;
  }

  function filter(o, t) { Object.assign(f, o); go(t); }
  const unitOpts = (sel, all = 'All units') => `<option value="">${all}</option>` + (data.units || []).map(u => `<option ${u.id === sel ? 'selected' : ''} value="${e(u.id)}">${e(u.id)}</option>`).join('');

  // ---------- issues ----------
  function issues() {
    $('view').innerHTML = `<div class="panel flex noprint">
      <select aria-label="Status" onchange="Admin.f('status',this.value)" style="width:auto">${[['active', 'Open + in progress'], ['open', 'Open'], ['in_progress', 'In progress'], ['resolved', 'Resolved'], ['all', 'All']].map(([v, n]) => `<option ${f.status === v ? 'selected' : ''} value="${v}">${n}</option>`).join('')}</select>
      <select aria-label="Unit" onchange="Admin.f('unit',this.value)" style="width:auto">${unitOpts(f.unit)}</select>
      <select aria-label="Category" onchange="Admin.f('cat',this.value)" style="width:auto"><option value="">All types</option><option ${f.cat === 'maint' ? 'selected' : ''} value="maint">Vehicle + equipment</option>${Object.entries(U.CATS).map(([k, n]) => `<option ${f.cat === k ? 'selected' : ''} value="${k}">${n}</option>`).join('')}</select>
      <input type="search" class="grow" placeholder="Search" value="${e(f.q)}" oninput="Admin.f('q',this.value,1)" aria-label="Search issues">
      <button onclick="Admin.printRestock()">Print restock pick list</button></div><div id="issueList"></div>`;
    drawIssues();
  }
  function issueRows() {
    const q = f.q.toLowerCase();
    return (data.issues || []).filter(i =>
      (f.status === 'all' || (f.status === 'active' ? i.status !== 'resolved' : i.status === f.status)) &&
      (!f.unit || i.unit_id === f.unit) && (!f.cat || (f.cat === 'maint' ? ['vehicle', 'equipment'].includes(i.category) : i.category === f.cat)) &&
      (!q || [i.item, i.detail, i.note, i.section, i.admin_note, i.unit_id].join(' ').toLowerCase().includes(q)))
      .sort((a, b) => (a.status === 'resolved') - (b.status === 'resolved') || ['vehicle', 'equipment', 'expired', 'medication', 'restock'].indexOf(a.category) - ['vehicle', 'equipment', 'expired', 'medication', 'restock'].indexOf(b.category) || b.last_seen.localeCompare(a.last_seen));
  }
  function drawIssues() {
    const rows = issueRows();
    $('issueList').innerHTML = rows.length ? `<div class="panel tablewrap" style="padding:6px 10px"><table><thead><tr><th>Unit</th><th>Item</th><th>Type</th><th class="hide-sm">Reported</th><th>Status</th></tr></thead><tbody>${rows.map(i => `<tr>
      <td><b>${e(i.unit_id)}</b></td>
      <td><b>${e(i.item)}</b><small>${e([i.detail, i.section].filter(Boolean).join(' · '))}</small>${i.note ? `<div>${e(i.note)}</div>` : ''}${has(i.qty) && has(i.par) ? `<small>Count ${e(i.qty)} of ${e(i.par)}</small>` : ''}${i.exp_date ? `<small>Exp ${U.date(i.exp_date)}</small>` : ''}${i.admin_note ? `<small><b>Admin:</b> ${e(i.admin_note)}</small>` : ''}</td>
      <td><span class="tag ${['vehicle', 'equipment', 'expired'].includes(i.category) ? 'bad' : 'warn'}">${e(U.CATS[i.category] || i.category)}</span></td>
      <td class="hide-sm"><small>${U.when(i.created_at)}${i.reported_by ? ' · ' + e(i.reported_by) : ''}${i.times_reported > 1 ? `<br>Reported ${i.times_reported}× · last ${U.ago(i.last_seen)}` : ''}</small></td>
      <td style="min-width:150px">${i.status === 'resolved' ? `<span class="tag ok">Resolved</span><small>${U.when(i.resolved_at)} · ${e(i.resolved_by)}</small><button onclick="Admin.setIssue('${i.id}','open')">Reopen</button>`
        : `<div class="flex">${i.status === 'open' ? `<button onclick="Admin.setIssue('${i.id}','in_progress')">Start</button>` : '<span class="tag warn">In progress</span>'}<button class="primary" onclick="Admin.setIssue('${i.id}','resolved')">Resolve</button><button class="ghost" title="Add a note crews will see" onclick="Admin.noteIssue('${i.id}')">Note</button></div>`}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="panel">Nothing matches. ' + (f.status === 'active' ? 'No open issues.' : '') + '</div>';
  }
  function setF(k, v, soft) { f[k] = v; soft ? drawIssues() : issues(); }
  async function setIssue(id, status) {
    const i = data.issues.find(x => x.id === id), patch = { status };
    if (status === 'resolved') { const n = prompt('What was done? (optional)', i.admin_note || ''); if (n === null) return; Object.assign(patch, { admin_note: n, resolved_at: new Date().toISOString(), resolved_by: $('who').textContent }); }
    if (status === 'open') Object.assign(patch, { resolved_at: null, resolved_by: '' });
    try { Object.assign(i, await API.updateIssue(id, patch)); drawIssues(); U.toast(status === 'resolved' ? 'Resolved' : 'Updated'); } catch (err) { U.toast(err.message, 1); }
  }
  async function noteIssue(id) {
    const i = data.issues.find(x => x.id === id), n = prompt('Note on this issue (crews see it on the unit):', i.admin_note || ''); if (n === null) return;
    try { Object.assign(i, await API.updateIssue(id, { admin_note: n })); drawIssues(); } catch (err) { U.toast(err.message, 1); }
  }
  function printRestock() {
    const rows = (data.issues || []).filter(i => i.status !== 'resolved' && ['restock', 'expired', 'medication'].includes(i.category) && (!f.unit || i.unit_id === f.unit));
    const by = {}; rows.forEach(i => (by[i.unit_id] = by[i.unit_id] || []).push(i));
    $('paper').innerHTML = `<h1>Restock pick list</h1><p>${new Date().toLocaleString()}</p>` + (Object.keys(by).sort().map(u => `<h2>${e(unitName(u))}</h2><table><thead><tr><th>☐</th><th>Item</th><th>Need</th><th>Why</th></tr></thead><tbody>${by[u].map(i => `<tr><td>☐</td><td>${e(i.item)}<small>${e(i.detail)}</small></td><td>${has(i.par) && has(i.qty) ? (i.par - i.qty) : ''}</td><td>${e(U.CATS[i.category])}${i.exp_date ? ' ' + U.date(i.exp_date) : ''} ${e(i.note)}</td></tr>`).join('')}</tbody></table>`).join('') || '<p>Nothing to restock.</p>');
    window.print();
  }

  // ---------- expiring ----------
  function expiring() {
    const wins = [['expired', 'Expired'], ['warn', 'Within ' + S.expWarnDays + ' days'], ['60', 'Within 60 days'], ['90', 'Within 90 days'], ['180', 'Within 6 months'], ['all', 'All tracked']];
    const lim = f.win === 'expired' ? -1 : f.win === 'warn' ? S.expWarnDays : f.win === 'all' ? Infinity : +f.win;
    const au = new Set((data.units || []).filter(u => u.active).map(u => u.id));
    const rows = (data.exps || []).filter(x => au.has(x.unit_id) && (!f.unit || x.unit_id === f.unit) && U.daysUntil(x.exp_date) <= lim);
    $('view').innerHTML = `<div class="panel flex noprint"><select aria-label="Window" style="width:auto" onchange="Admin.filter({win:this.value},'expiring')">${wins.map(([v, n]) => `<option ${f.win === v ? 'selected' : ''} value="${v}">${n}</option>`).join('')}</select>
      <select aria-label="Unit" style="width:auto" onchange="Admin.filter({unit:this.value},'expiring')">${unitOpts(f.unit)}</select><span class="grow"></span><button onclick="window.print()">Print</button></div>
      <small style="margin-bottom:8px">Dates come from the earliest expiration crews enter on each check. Mark items as tracked in Checklist (the Exp column).</small>
      ${rows.length ? `<div class="panel tablewrap" style="padding:6px 10px"><table><thead><tr><th>Expires</th><th>Unit</th><th>Item</th><th class="hide-sm">Last confirmed</th><th class="noprint"></th></tr></thead><tbody>${rows.map(x => { const n = U.daysUntil(x.exp_date); return `<tr>
        <td><span class="tag ${expState(x.exp_date)}">${U.date(x.exp_date)}</span><small>${n < 0 ? Math.abs(n) + ' days ago' : n === 0 ? 'today' : 'in ' + n + ' days'}</small></td>
        <td><b>${e(x.unit_id)}</b></td><td>${e(x.item)}<small>${e([x.detail, x.section].filter(Boolean).join(' · '))}</small></td>
        <td class="hide-sm"><small>${U.ago(x.updated_at)}</small></td><td class="noprint"><button class="ghost" title="Stop tracking this entry" onclick="Admin.dropExp('${e(x.unit_id)}','${e(x.item_key)}')">✕</button></td></tr>`; }).join('')}</tbody></table></div>` : '<div class="panel">Nothing in this window.</div>'}`;
    $('paper').innerHTML = `<h1>Expiration report</h1><p>${e(wins.find(w => w[0] === f.win)[1])} · ${f.unit ? 'Unit ' + e(f.unit) : 'All units'} · ${new Date().toLocaleDateString()}</p><table><thead><tr><th>Expires</th><th>Unit</th><th>Item</th></tr></thead><tbody>${rows.map(x => `<tr><td>${U.date(x.exp_date)}</td><td>${e(x.unit_id)}</td><td>${e(x.item)} <small>${e(x.detail)}</small></td></tr>`).join('')}</tbody></table>`;
  }
  async function dropExp(u, k) { if (!confirm('Stop tracking this expiration entry? It comes back if a crew enters a date again.')) return; try { await API.deleteExpiration(u, k); go('expiring'); } catch (err) { U.toast(err.message, 1); } }

  // ---------- checks ----------
  function checks() {
    const rows = (data.checks || []).filter(c => !f.cunit || c.unit_id === f.cunit).slice(0, 300);
    const od = activeUnits().filter(overdue);
    $('view').innerHTML = (od.length ? `<div class="notice bad"><b>Not checked in ${S.checkEveryHours} h:</b> ${od.map(u => { const c = lastCheck(u.id); return e(u.id) + ' (' + (c ? U.ago(c.submitted_at) : 'never') + ')'; }).join(', ')}</div>` : '') +
      `<div class="panel flex"><select aria-label="Unit" style="width:auto" onchange="Admin.filter({cunit:this.value},'checks')">${unitOpts(f.cunit)}</select><small>Last 120 days</small></div>` +
      (rows.length ? `<div class="panel tablewrap" style="padding:6px 10px"><table><thead><tr><th>Submitted</th><th>Unit</th><th>Crew</th><th>Reviewed</th><th>Issues</th><th class="hide-sm">Odometer</th><th class="hide-sm">Fuel</th><th class="hide-sm">O₂ main/port.</th></tr></thead><tbody>${rows.map(c => `<tr style="cursor:pointer" onclick="Admin.showCheck('${c.id}')">
        <td><a href="javascript:void 0">${U.when(c.submitted_at)}</a></td><td><b>${e(c.unit_id)}</b></td><td>${e(c.crew)}</td>
        <td>${c.reviewed}/${c.total}${c.reviewed < c.total ? ' <span class="tag warn">incomplete</span>' : ''}</td><td>${c.flagged ? `<span class="tag bad">${c.flagged}</span>` : '0'}</td>
        <td class="hide-sm">${has(c.odometer) ? c.odometer.toLocaleString() : '—'}</td><td class="hide-sm ${has(c.fuel) && c.fuel < S.fuelMin ? 'alerttext' : ''}">${has(c.fuel) ? c.fuel + '%' : '—'}</td>
        <td class="hide-sm">${has(c.o2_main) ? c.o2_main : '—'} / ${has(c.o2_portable) ? c.o2_portable : '—'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="panel">No checks yet.</div>');
  }
  async function showCheck(id) {
    const c = await API.check(id); if (!c) return;
    const by = {}; (c.items || []).forEach(it => (by[it.section] = by[it.section] || []).push(it));
    const meta = [['Crew', c.crew], ['Shift', (c.shift_date || '') + ' ' + (c.shift_time || '')], ['Odometer', c.odometer], ['Fuel', has(c.fuel) ? c.fuel + '%' : ''], ['O₂ main', c.o2_main], ['O₂ portable', c.o2_portable], ['Checklist', c.template_name]];
    const table = onlyFlags => Object.entries(by).map(([s, rows]) => { rows = rows.filter(r => !onlyFlags || r.s === 'issue'); return rows.length ? `<h3 style="margin-top:12px">${e(s)}</h3><table><thead><tr><th>Item</th><th>Target</th><th>Count</th><th>Exp</th><th>Status</th><th>Note</th></tr></thead><tbody>${rows.map(r => `<tr><td>${e(r.name)}<small>${e(r.detail)}</small></td><td>${r.check ? '' : e(r.par)}</td><td>${r.check ? '' : e(r.qty)}</td><td>${e(r.exp || '')}</td><td>${r.s === 'issue' ? '<span class="tag bad">Issue</span>' : r.s === 'ok' ? 'OK' : r.s === 'na' ? 'N/A' : '<span class="tag warn">Pending</span>'}</td><td>${e(r.note)}</td></tr>`).join('')}</tbody></table>` : ''; }).join('');
    $('dlgTitle').textContent = unitName(c.unit_id) + ' · ' + U.when(c.submitted_at);
    $('dlgBody').innerHTML = `<div class="stat">${meta.map(([k, v]) => `<span>${k}</span><span>${e(v ?? '—')}</span>`).join('')}</div><p><b>${c.reviewed} of ${c.total} reviewed · ${c.flagged} issues · ${c.na} N/A</b></p>${c.notes ? `<div class="notice">Handoff: ${e(c.notes)}</div>` : ''}
      <div class="flex"><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="onlyF" checked onchange="document.getElementById('ckTable').innerHTML=this.checked?window._ckT[1]:window._ckT[0]"> Issues only</label><span class="grow"></span><button onclick="Admin.printCheck()">Print</button></div>
      <div class="tablewrap" id="ckTable"></div>`;
    window._ckT = [table(false), table(true) || '<p>No issues on this check.</p>']; window._ck = { c, html: table(false), meta };
    $('ckTable').innerHTML = window._ckT[1]; $('dlg').showModal();
  }
  function printCheck() { const { c, html, meta } = window._ck; $('dlg').close(); $('paper').innerHTML = `<h1>${e(unitName(c.unit_id))} · rig check</h1><p>${U.when(c.submitted_at)} · ${meta.map(([k, v]) => k + ': ' + e(v ?? '—')).join(' · ')}</p><p>Handoff: ${e(c.notes || '—')}</p>${html}`; window.print(); }

  // ---------- units ----------
  function units() {
    const t = id => ((data.templates || []).find(x => x.id === id) || {}).name || '<span class="alerttext">none</span>';
    $('view').innerHTML = `<div class="flex between" style="margin-bottom:10px"><small>Crews see active units. Deactivate a unit to hide it without losing its history.</small><button class="primary" onclick="Admin.editUnit()">+ Add unit</button></div>
      <div class="panel tablewrap" style="padding:6px 10px"><table><thead><tr><th>Unit</th><th>Level</th><th>Checklist</th><th class="hide-sm">Next service</th><th>Status</th><th></th></tr></thead><tbody>${(data.units || []).map(u => `<tr>
      <td><b>${e(u.id)}</b><small>${e(u.name)}</small></td><td>${e(u.level)}</td><td>${t(u.template_id)}</td><td class="hide-sm">${u.next_service_miles ? u.next_service_miles.toLocaleString() + ' mi' : '—'}</td>
      <td>${!u.active ? '<span class="tag">Inactive</span>' : u.out_of_service ? '<span class="tag bad">Out of service</span>' : '<span class="tag ok">In service</span>'}</td>
      <td><button onclick="Admin.editUnit('${e(u.id)}')">Edit</button></td></tr>`).join('')}</tbody></table></div>`;
  }
  function editUnit(id) {
    const u = (data.units || []).find(x => x.id === id) || { id: '', name: '', level: 'ALS', template_id: (data.templates[0] || {}).id || null, active: true, out_of_service: false, oos_reason: '', next_service_miles: null, sort: (data.units || []).length + 1 };
    const o = lastOdo(u.id);
    $('dlgTitle').textContent = id ? 'Edit unit ' + id : 'Add unit';
    $('dlgBody').innerHTML = `<form id="uf" onsubmit="event.preventDefault();Admin.saveUnit(${id ? `'${e(id)}'` : 'null'})"><div class="grid2">
      <label>Unit number *<input name="id" required value="${e(u.id)}" ${id ? 'readonly' : ''} placeholder="887"></label>
      <label>Display name<input name="name" value="${e(u.name)}" placeholder="Medic 887"></label>
      <label>Level<select name="level">${['ALS', 'AEMT', 'BLS', 'Supervisor', 'Other'].map(l => `<option ${u.level === l ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Checklist<select name="template_id">${(data.templates || []).map(t => `<option ${t.id === u.template_id ? 'selected' : ''} value="${t.id}">${e(t.name)}</option>`).join('')}</select></label>
      <label>Next service at (miles)<input name="next_service_miles" type="number" min="0" value="${e(u.next_service_miles)}"><small>${o ? 'Last odometer ' + o.odometer.toLocaleString() : ''}</small></label>
      <label>Sort order<input name="sort" type="number" value="${e(u.sort)}"></label></div>
      <p><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="out_of_service" ${u.out_of_service ? 'checked' : ''}> Out of service (crews see a warning)</label></p>
      <label>Out-of-service reason<input name="oos_reason" value="${e(u.oos_reason)}" placeholder="e.g. At shop for brakes"></label>
      <p><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Active (shown to crews)</label></p>
      <button class="primary">Save unit</button></form>`;
    $('dlg').showModal();
  }
  async function saveUnit(id) {
    const fd = new FormData($('uf')), u = {};
    for (const k of ['id', 'name', 'level', 'template_id', 'oos_reason']) u[k] = (fd.get(k) || '').trim();
    u.next_service_miles = fd.get('next_service_miles') ? +fd.get('next_service_miles') : null; u.sort = +fd.get('sort') || 0;
    u.out_of_service = !!fd.get('out_of_service'); u.active = !!fd.get('active'); u.template_id = u.template_id || null;
    if (!id && (data.units || []).some(x => x.id === u.id)) return U.toast('That unit number already exists.', 1);
    try { await API.saveUnit(u); $('dlg').close(); U.toast('Unit saved'); go('units'); } catch (err) { U.toast(err.message, 1); }
  }

  // ---------- checklist editor ----------
  function checklist() {
    const ts = data.templates || [];
    if (!tplEdit || !ts.some(t => t.id === tplEdit.id) && tplEdit.id) tplEdit = ts[0] ? JSON.parse(JSON.stringify(ts[0])) : null;
    if (!tplEdit) { $('view').innerHTML = '<div class="panel">No checklist yet. <button class="primary" onclick="Admin.tplNew(true)">Create from default</button></div>'; return; }
    const kinds = [['vehicle', 'Vehicle (issues go to maintenance)'], ['equipment', 'Equipment'], ['supply', 'Supplies'], ['meds', 'Medications']];
    $('view').innerHTML = `<div class="panel"><div class="flex">
      <select aria-label="Checklist" style="width:auto" onchange="Admin.tplPick(this.value)">${ts.map(t => `<option ${t.id === tplEdit.id ? 'selected' : ''} value="${t.id}">${e(t.name)}</option>`).join('')}${tplEdit.id ? '' : '<option selected>(new, unsaved)</option>'}</select>
      <input aria-label="Checklist name" class="grow" value="${e(tplEdit.name)}" oninput="Admin.tplSet(null,null,'name',this.value)">
      <button class="primary" id="tplSave" onclick="Admin.tplSave()">Save</button></div>
      <div class="flex" style="margin-top:8px"><button onclick="Admin.tplNew()">Duplicate as new</button><button onclick="Admin.tplNew(true)">New from default</button><button class="danger" onclick="Admin.tplDelete()">Delete</button>
      <small class="grow">Used by: ${(data.units || []).filter(u => u.template_id === tplEdit.id).map(u => e(u.id)).join(', ') || 'no units'}</small></div>
      <small style="margin-top:8px">Count items get a Target. Check items are pass/fail. Tick Exp for items crews should date. Renaming an item starts a new history for it. Hidden items stay in the file but crews do not see them.</small></div>
      ${tplEdit.groups.map((g, i) => `<details class="sec" ${window._tplOpen?.has(i) ? 'open' : ''} ontoggle="(window._tplOpen=window._tplOpen||new Set())[this.open?'add':'delete'](${i})"><summary><span class="sum">${g.rows.filter(r => !r.hide).length} items</span>${e(g.title)}</summary>
        <div style="padding:10px 14px" class="flex"><input aria-label="Section name" class="grow" value="${e(g.title)}" oninput="Admin.tplSet(${i},null,'title',this.value)">
        <select aria-label="Section type" style="width:auto" onchange="Admin.tplSet(${i},null,'kind',this.value)">${kinds.map(([k, n]) => `<option ${g.kind === k ? 'selected' : ''} value="${k}">${n}</option>`).join('')}</select>
        <button onclick="Admin.tplMoveG(${i},-1)" aria-label="Move section up">↑</button><button onclick="Admin.tplMoveG(${i},1)" aria-label="Move section down">↓</button><button class="danger" onclick="Admin.tplDelG(${i})">Delete section</button></div>
        <div class="tablewrap" style="padding:0 10px"><table><thead><tr><th>Item</th><th>Detail / size</th><th>Type</th><th>Target</th><th>Exp</th><th>Hide</th><th></th></tr></thead><tbody>${g.rows.map((r, j) => `<tr style="${r.hide ? 'opacity:.55' : ''}">
          <td><input aria-label="Item" value="${e(r.name)}" onchange="Admin.tplSet(${i},${j},'name',this.value)"></td>
          <td><input aria-label="Detail" value="${e(r.detail)}" onchange="Admin.tplSet(${i},${j},'detail',this.value)"></td>
          <td><select aria-label="Type" style="width:auto" onchange="Admin.tplSet(${i},${j},'check',this.value==='c')"><option value="q" ${r.check ? '' : 'selected'}>Count</option><option value="c" ${r.check ? 'selected' : ''}>Check</option></select></td>
          <td>${r.check ? '' : `<input aria-label="Target" type="number" min="0" style="width:84px" value="${e(r.par)}" onchange="Admin.tplSet(${i},${j},'par',this.value)">`}</td>
          <td><input type="checkbox" aria-label="Track expiration" ${r.exp ? 'checked' : ''} onchange="Admin.tplSet(${i},${j},'exp',this.checked)"></td>
          <td><input type="checkbox" aria-label="Hide" ${r.hide ? 'checked' : ''} onchange="Admin.tplSet(${i},${j},'hide',this.checked)"></td>
          <td style="white-space:nowrap"><button class="ghost" aria-label="Move up" onclick="Admin.tplMove(${i},${j},-1)">↑</button><button class="ghost" aria-label="Move down" onclick="Admin.tplMove(${i},${j},1)">↓</button><button class="ghost" aria-label="Delete item" onclick="Admin.tplDel(${i},${j})">✕</button></td></tr>`).join('')}</tbody></table></div>
        <div style="padding:10px 14px"><button onclick="Admin.tplAdd(${i})">+ Add item</button></div></details>`).join('')}
      <button onclick="Admin.tplAddG()">+ Add section</button>`;
    dirtyBtn();
  }
  function dirtyBtn() { const b = $('tplSave'); if (b) { b.textContent = tplDirty ? 'Save changes' : 'Saved'; b.disabled = !tplDirty; } }
  function dirty(redraw) { tplDirty = true; redraw ? checklist() : dirtyBtn(); }
  function tplSet(i, j, k, v) {
    if (i === null) tplEdit[k] = v; else if (j === null) tplEdit.groups[i][k] = v;
    else { const r = tplEdit.groups[i].rows[j]; if (k === 'check') { r.check = v; if (v) r.par = ''; } else if (k === 'exp' || k === 'hide') { v ? r[k] = true : delete r[k]; } else r[k] = String(v).trim(); return dirty(k === 'check' || k === 'hide'); }
    dirty(false);
  }
  function tplMove(i, j, d) { const a = tplEdit.groups[i].rows, k = j + d; if (k < 0 || k >= a.length) return; [a[j], a[k]] = [a[k], a[j]]; dirty(true); }
  function tplMoveG(i, d) { const a = tplEdit.groups, k = i + d; if (k < 0 || k >= a.length) return; [a[i], a[k]] = [a[k], a[i]]; window._tplOpen = new Set(); dirty(true); }
  function tplDel(i, j) { if (!confirm('Delete "' + tplEdit.groups[i].rows[j].name + '"? Hiding keeps it recoverable.')) return; tplEdit.groups[i].rows.splice(j, 1); dirty(true); }
  function tplDelG(i) { if (!confirm('Delete the whole "' + tplEdit.groups[i].title + '" section?')) return; tplEdit.groups.splice(i, 1); window._tplOpen = new Set(); dirty(true); }
  function tplAdd(i) { const n = prompt('Item name (and size)'); if (!n?.trim()) return; tplEdit.groups[i].rows.push({ name: n.trim().toUpperCase(), detail: '', par: '' }); (window._tplOpen = window._tplOpen || new Set()).add(i); dirty(true); }
  function tplAddG() { const n = prompt('Section name'); if (!n?.trim()) return; tplEdit.groups.push({ title: n.trim(), kind: 'supply', rows: [] }); (window._tplOpen = window._tplOpen || new Set()).add(tplEdit.groups.length - 1); dirty(true); }
  function tplPick(id) { if (tplDirty && !confirm('Discard unsaved changes?')) return checklist(); tplDirty = false; tplEdit = JSON.parse(JSON.stringify(data.templates.find(t => t.id === id))); window._tplOpen = new Set(); checklist(); }
  function tplNew(fromDefault) {
    if (tplDirty && !confirm('Discard unsaved changes?')) return;
    const src = fromDefault ? window.DEFAULT_TEMPLATE : tplEdit;
    tplEdit = { name: (fromDefault ? 'ALS standard' : src.name) + ' copy', groups: JSON.parse(JSON.stringify(src.groups)) }; tplDirty = true; checklist();
  }
  async function tplSave() {
    if (!tplEdit.name.trim()) return U.toast('Give the checklist a name.', 1);
    try { tplEdit = JSON.parse(JSON.stringify(await API.saveTemplate(tplEdit))); tplDirty = false; data.templates = await API.templates(); U.toast('Checklist saved. Crews get it on their next check.'); checklist(); }
    catch (err) { U.toast(err.message, 1); }
  }
  async function tplDelete() {
    if (!tplEdit.id) { tplDirty = false; tplEdit = null; return checklist(); }
    const used = (data.units || []).filter(u => u.template_id === tplEdit.id);
    if (used.length) return U.toast('Assign units ' + used.map(u => u.id).join(', ') + ' to another checklist first.', 1);
    if (!confirm('Delete checklist "' + tplEdit.name + '"?')) return;
    try { await API.deleteTemplate(tplEdit.id); tplEdit = null; tplDirty = false; go('checklist'); } catch (err) { U.toast(err.message, 1); }
  }

  // ---------- settings ----------
  function settings() {
    const crewUrl = new URL('./', location.href).href;
    const num = (k, l, u) => `<label>${l}<input type="number" min="0" name="${k}" value="${e(S[k])}"><small>${u}</small></label>`;
    $('view').innerHTML = `<form class="panel" id="sf" onsubmit="event.preventDefault();Admin.saveSettings()"><h2>Thresholds</h2><div class="grid2">
      <label>Service name<input name="orgName" value="${e(S.orgName || '')}"><small>Shown at the top of both pages</small></label>
      ${num('checkEveryHours', 'Check required every', 'hours. Units with no check in this window show as overdue.')}
      ${num('expWarnDays', 'Expiration warning', 'days before an item expires')}
      ${num('serviceWarnMiles', 'Service warning', 'miles before scheduled service')}
      ${num('o2MainMin', 'Main O₂ minimum', 'psi')}${num('o2PortableMin', 'Portable O₂ minimum', 'psi')}
      ${num('fuelMin', 'Fuel minimum', '% at check-off')}</div><br><button class="primary">Save thresholds</button></form>
      <div class="panel"><h2>Crew access</h2>
      <p>Crew page link: <a href="${e(crewUrl)}">${e(crewUrl)}</a> <button onclick="navigator.clipboard.writeText('${e(crewUrl)}').then(()=>U.toast('Copied'))">Copy</button></p>
      <p class="muted">Crews do not log in. A shared station code stops strangers who find the link from submitting checks. Each device asks once. Changing the code makes every device ask again. Leave blank to remove the code.</p>
      <form class="flex" onsubmit="event.preventDefault();Admin.setCode()"><input id="newCode" class="grow" autocomplete="off" placeholder="New crew code (4+ characters)"><button class="primary">Set code</button></form></div>
      <div class="panel"><h2>Backup</h2><p class="muted">Downloads units, checklists, settings, issues, expirations and the check log as one file. Keep a copy monthly.</p><button onclick="Admin.backup()">Download backup</button></div>
      <div class="panel"><h2>Admin accounts</h2><div id="adminList" class="muted">Loading…</div>
      <form class="grid2" style="margin-top:10px" onsubmit="event.preventDefault();Admin.addAdmin()"><label>Email<input id="aEmail" type="email" required autocomplete="off"></label><label>Password (8+ characters)<input id="aPw" type="password" required minlength="8" autocomplete="new-password"></label><button class="primary">Add admin or reset password</button></form>
      <small style="margin-top:8px">To change your own password, enter your email with a new password.</small></div>
      ${API.mode === 'demo' ? '<div class="panel"><h2>Demo data</h2><button class="danger" onclick="if(confirm(\'Erase all demo data?\')){API.reset();location.reload()}">Reset demo</button></div>' : ''}`;
    listAdmins();
  }
  function backup() {
    const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), settings: S, units: data.units, templates: data.templates, issues: data.issues, expirations: data.exps, checks: data.checks }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'RigCheck_backup_' + U.today() + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  }
  async function listAdmins() {
    try { const a = await API.admins(), me = $('who').textContent;
      $('adminList').innerHTML = '<table><tbody>' + a.map(x => `<tr><td>${e(x.email)}${x.email === me ? ' <span class="tag">you</span>' : ''}</td><td><small>added ${U.when(x.added)}</small></td><td>${x.email === me ? '' : `<button class="danger" onclick="Admin.removeAdmin('${e(x.email)}')">Remove</button>`}</td></tr>`).join('') + '</tbody></table>';
    } catch (err) { $('adminList').textContent = err.message; }
  }
  async function addAdmin() {
    try { await API.addAdmin($('aEmail').value.trim(), $('aPw').value); $('aEmail').value = $('aPw').value = ''; U.toast('Admin saved'); listAdmins(); } catch (err) { U.toast(err.message, 1); }
  }
  async function removeAdmin(email) { if (!confirm('Remove admin ' + email + '?')) return; try { await API.removeAdmin(email); listAdmins(); } catch (err) { U.toast(err.message, 1); } }
  async function saveSettings() {
    const fd = new FormData($('sf')), d = { ...S };
    for (const [k, v] of fd) d[k] = k === 'orgName' ? v.trim() : Math.max(0, +v || 0);
    try { await API.saveSettings(d); U.toast('Saved'); go('settings'); } catch (err) { U.toast(err.message, 1); }
  }
  async function setCode() {
    const c = $('newCode').value.trim();
    if (c && c.length < 4) return U.toast('Use at least 4 characters.', 1);
    if (!c && !confirm('Remove the crew code? Anyone with the link could submit checks.')) return;
    try { await API.setCrewCode(c); $('newCode').value = ''; U.toast(c ? 'Crew code set. Share it with crews.' : 'Crew code removed'); } catch (err) { U.toast(err.message, 1); }
  }

  document.addEventListener('DOMContentLoaded', init);
  return { go, signIn, signOut, filter, f: setF, setIssue, noteIssue, printRestock, dropExp, showCheck, printCheck, editUnit, saveUnit,
    tplSet, tplMove, tplMoveG, tplDel, tplDelG, tplAdd, tplAddG, tplPick, tplNew, tplSave, tplDelete, saveSettings, setCode, addAdmin, removeAdmin, backup };
})();
