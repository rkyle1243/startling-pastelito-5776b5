// Crew check-off page. No login: pick a unit, check it, submit.
window.Crew = (() => {
  const { esc: e, has } = U, $ = id => document.getElementById(id);
  const CODE = 'rigcheck.code', QUEUE = 'rigcheck.queue', DRAFT = 'rigcheck.draft.';
  let code = localStorage.getItem(CODE) || '', settings = {}, units = [];
  let unit, tpl, groups = [], st = {}, known = [], mode = 'all', opened = new Set([0]);
  const fields = [['crew', 'Crew / initials', 'text', 1], ['shift_date', 'Shift date', 'date'], ['shift_time', 'Start time', 'time'], ['odometer', 'Odometer (mi)', 'number', 1],
    ['fuel', 'Fuel (%)', 'number'], ['o2_main', 'Main O₂ (psi)', 'number'], ['o2_portable', 'Portable O₂ (psi)', 'number']];

  // ---------- item status ----------
  const S = r => st.items[r.key] || (st.items[r.key] = {});
  const short = r => { const x = S(r); return has(x.qty) && has(r.par) && +x.qty < +r.par; };
  const expDays = r => r.exp && has(S(r).exp) ? U.daysUntil(S(r).exp) : null;
  const expired = r => { const d = expDays(r); return d !== null && d < 0; };
  const stat = r => { const x = S(r); return x.s === 'na' ? 'na' : short(r) || expired(r) || x.s === 'issue' ? 'issue' : x.s || ''; };
  const active = () => groups.flatMap(g => g.rows);
  function tally(a) { return [a.length, a.filter(r => !stat(r)).length, a.filter(r => stat(r) === 'issue').length, a.filter(r => stat(r) === 'na').length]; }

  // ---------- startup ----------
  async function init() {
    if (API.mode === 'demo') $('demo').classList.remove('hidden');
    window.addEventListener('online', flush);
    try {
      settings = await API.settings();
      if (settings.orgName) $('org').textContent = settings.orgName + ' · shift inspection';
      const a = await API.access(code);
      if (a.required && !a.ok) { $('codeBox').classList.remove('hidden'); if (code) $('codeErr').textContent = 'The crew code changed. Enter the new one.'; return; }
      await showUnits();
    } catch (err) { $('loadErr').innerHTML = '<div class="notice bad">Could not load units. ' + e(err.message) + ' <button onclick="location.reload()">Retry</button></div>'; }
    flush(); showQueue();
  }
  async function enterCode() {
    const c = $('code').value.trim(); $('codeErr').textContent = '';
    try { const a = await API.access(c); if (!a.ok) { $('codeErr').textContent = 'That code is not right.'; return; } }
    catch (err) { $('codeErr').textContent = err.message; return; }
    code = c; localStorage.setItem(CODE, c); $('codeBox').classList.add('hidden'); await showUnits(); flush();
  }
  async function showUnits() {
    units = await API.units();
    $('unitBox').classList.remove('hidden');
    $('units').innerHTML = units.map(u => {
      const d = localStorage.getItem(DRAFT + u.id);
      return `<button class="unitbtn ${u.out_of_service ? 'oos' : ''}" onclick="Crew.open('${e(u.id)}')">${e(u.id)}<small>${e(u.name && u.name !== u.id ? u.name : u.level)}${u.out_of_service ? ' · <span class="alerttext">Out of service</span>' : d ? ' · draft saved' : ''}</small></button>`;
    }).join('') || '<div class="panel">No units yet. An admin adds units in Admin › Units.</div>';
  }

  // ---------- open a unit ----------
  async function open(id) {
    unit = units.find(u => u.id === id);
    try {
      tpl = unit.template_id ? await API.template(unit.template_id) : null;
      if (!tpl) { U.toast('No checklist is assigned to this unit. Ask an admin.', 1); return; }
      const [iss, exps] = await Promise.all([API.openIssues(code, id).catch(() => []), API.unitExpirations(code, id).catch(() => [])]);
      known = iss;
      groups = (tpl.groups || []).map(g => ({ ...g, rows: g.rows.filter(r => !r.hide).map(r => ({ ...r, key: U.key(g.title, r) })) })).filter(g => g.rows.length);
      let d; try { d = JSON.parse(localStorage.getItem(DRAFT + id)); } catch {}
      st = d && d.items ? d : { meta: { shift_date: U.today(), shift_time: U.now() }, notes: '', items: {}, started: Date.now() };
      // Pre-fill last recorded expiration dates so crews only update what changed.
      for (const x of exps) { const it = st.items[x.item_key] || (st.items[x.item_key] = {}); if (!has(it.exp)) { it.exp = x.exp_date; it.onFile = true; } }
      $('draftNote').textContent = d ? 'Draft restored from this device. Submit or discard it when done.' : '';
    } catch (err) { U.toast(err.message, 1); return; }
    mode = 'all'; opened = new Set([0]); $('search').value = '';
    $('title').textContent = 'Unit ' + unit.id + (unit.name && unit.name !== unit.id ? ' · ' + unit.name : '');
    for (const s of ['pick', 'done']) $(s).classList.add('hidden');
    $('check').classList.remove('hidden'); $('progressWrap').classList.remove('hidden'); $('changeUnit').classList.remove('hidden');
    $('unitNotice').innerHTML = unit.out_of_service ? `<div class="notice bad"><b>Marked out of service by admin.</b> ${e(unit.oos_reason)}</div>` : '';
    meta(); renderKnown(); render(); window.scrollTo(0, 0);
  }
  function leave() {
    for (const s of ['check', 'done', 'progressWrap', 'changeUnit']) $(s).classList.add('hidden');
    $('pick').classList.remove('hidden'); $('title').textContent = 'Daily rig check'; unit = null; showUnits(); showQueue(); window.scrollTo(0, 0);
  }
  function save() { if (!unit) return; try { localStorage.setItem(DRAFT + unit.id, JSON.stringify(st)); } catch {} }

  // ---------- meta ----------
  function meta() {
    $('meta').innerHTML = fields.map(([k, n, t, req]) => `<label>${n}${req ? ' *' : ''}<input type="${t}" ${t === 'number' ? 'min="0" inputmode="numeric"' : ''} ${k === 'fuel' ? 'max="100"' : ''} value="${e(st.meta[k])}" oninput="Crew.setMeta('${k}',this.value)"></label>`).join('');
    $('notes').value = st.notes || ''; $('notes').oninput = ev => { st.notes = ev.target.value; save(); };
    metaWarn();
  }
  function setMeta(k, v) { st.meta[k] = v; save(); metaWarn(); }
  function metaWarn() {
    const m = st.meta, w = [];
    if (has(m.o2_main) && +m.o2_main < (settings.o2MainMin ?? 500)) w.push('Main O₂ below ' + (settings.o2MainMin ?? 500) + ' psi. Swap the cylinder.');
    if (has(m.o2_portable) && +m.o2_portable < (settings.o2PortableMin ?? 500)) w.push('Portable O₂ below ' + (settings.o2PortableMin ?? 500) + ' psi.');
    if (has(m.fuel) && +m.fuel < (settings.fuelMin ?? 50)) w.push('Fuel below ' + (settings.fuelMin ?? 50) + '%.');
    if (has(m.odometer) && unit.next_service_miles && +m.odometer >= unit.next_service_miles) w.push('Odometer is past the scheduled service mileage. Tell your supervisor.');
    $('metaWarn').textContent = w.join(' ');
  }

  // ---------- known issues ----------
  function knownFor(r) { return known.filter(k => k.item_key === r.key); }
  function renderKnown() {
    if (!known.length) { $('knownBox').innerHTML = ''; return; }
    $('knownBox').innerHTML = `<details class="sec"><summary><span class="sum alerttext">${known.length} open</span>Already reported on this unit</summary>
      <div style="padding:4px 16px 14px"><small style="margin-bottom:6px">No need to report these again unless something changed. Restock and expiration issues clear when you mark the item OK.</small>
      ${known.map(k => `<div style="padding:6px 0;border-top:1px solid #e2e9ed"><b>${e(k.item)}</b> <span class="tag">${e(U.CATS[k.category] || k.category)}</span>${k.status === 'in_progress' ? '<span class="tag warn">Being worked</span>' : ''}<small>${e([k.note, 'since ' + U.when(k.created_at), k.admin_note ? 'Admin: ' + k.admin_note : ''].filter(Boolean).join(' · '))}</small></div>`).join('')}</div></details>`;
  }

  // ---------- list ----------
  function totals() {
    const [n, p, f, z] = tally(active());
    $('bar').style.width = (n ? 100 * (n - p) / n : 0) + '%';
    $('progress').textContent = (n - p) + ' / ' + n + ' reviewed';
    $('status').textContent = p + ' pending · ' + f + ' issues · ' + z + ' N/A';
    $('v-flags').textContent = 'Issues ' + f; $('v-todo').textContent = 'Pending ' + p;
    groups.forEach((g, i) => { const a = $('sum' + i); if (!a) return; const [n, p, f] = tally(g.rows); a.textContent = (n - p) + '/' + n + (f ? ' · ' + f + ' flagged' : ''); a.className = 'sum' + (f ? ' alerttext' : ''); });
  }
  function shortage(r) { return short(r) && S(r).s !== 'na' ? 'Restock ' + (+r.par - +S(r).qty) + (r.name.includes('(mL)') ? ' mL' : '') : ''; }
  function row(r, i, j) {
    const x = S(r), s = stat(r), id = i + ',' + j, title = e(r.name), dd = expDays(r), kn = knownFor(r);
    const tags = [
      dd !== null ? (dd < 0 ? `<span class="tag bad">Expired ${U.date(x.exp)}</span>` : dd <= (settings.expWarnDays ?? 30) ? `<span class="tag warn">Expires in ${dd} day${dd === 1 ? '' : 's'}</span>` : '') : '',
      kn.length ? `<span class="tag bad">Reported ${U.when(kn[0].created_at)}</span>` : '',
    ].join('');
    return `<div class="row ${s === 'issue' ? 'issue' : ''}" id="r${i}_${j}"><div><strong>${title}</strong><small>${[e(r.detail), has(r.par) ? 'Target ' + e(r.par) : ''].filter(Boolean).join(' · ')}</small><span class="alerttext">${shortage(r)}</span>${tags}</div>
    <div class="btns">${r.check ? '' : `<input class="qty" type="number" min="0" step="1" inputmode="numeric" placeholder="Qty" aria-label="Count for ${title}" value="${e(x.qty)}" oninput="Crew.qty(${id},this)">`}
    ${r.exp ? `<input class="exp" type="date" aria-label="Earliest expiration for ${title}" title="Earliest expiration date in this bin" value="${e(x.exp)}" onchange="Crew.exp(${id},this)">` : ''}
    ${[['ok', 'OK', 'on'], ['issue', 'Issue', 'bad'], ['na', 'N/A', 'na']].map(([k, n, c]) => `<button aria-pressed="${s === k}" class="${s === k ? c : ''}" onclick="Crew.mark(${id},'${k}')">${n}</button>`).join('')}</div>
    ${s === 'issue' || x.note ? `<input class="wide" aria-label="Note for ${title}" placeholder="What is wrong, or action taken" value="${e(x.note)}" oninput="Crew.note(${id},this.value)">` : ''}</div>`;
  }
  function render() {
    const q = $('search').value.trim().toLowerCase();
    for (const b of ['all', 'todo', 'flags']) $('v-' + b).className = b === mode ? 'on' : '';
    $('list').innerHTML = groups.map((g, i) => {
      const rows = g.rows.map((r, j) => {
        if (mode === 'todo' && stat(r) || mode === 'flags' && stat(r) !== 'issue') return '';
        if (q && ![g.title, r.name, r.detail].join(' ').toLowerCase().includes(q)) return '';
        return row(r, i, j);
      }).join('');
      if (!rows) return '';
      return `<details class="sec" ${opened.has(i) || q || mode !== 'all' ? 'open' : ''} ontoggle="Crew.toggle(${i},this)"><summary><span class="sum" id="sum${i}"></span>${e(g.title)}</summary>${rows}</details>`;
    }).join('') || '<div class="panel">' + (q ? 'No matches.' : mode === 'flags' ? 'No issues recorded.' : 'No pending items. Ready to submit.') + '</div>';
    totals();
  }
  function patch(i, j) { // update one row without stealing focus from its input
    const node = $('r' + i + '_' + j); if (!node) return;
    const tmp = document.createElement('div'); tmp.innerHTML = row(groups[i].rows[j], i, j); const next = tmp.firstElementChild;
    node.className = next.className; node.firstElementChild.innerHTML = next.firstElementChild.innerHTML;
    const nb = next.querySelectorAll('button'); node.querySelectorAll('button').forEach((b, k) => { b.className = nb[k].className; b.setAttribute('aria-pressed', nb[k].getAttribute('aria-pressed')); });
    const note = node.querySelector('input.wide'), nn = next.querySelector('input.wide');
    if (!note && nn) node.append(nn); if (note && !nn && !note.value) note.remove();
  }
  function toggle(i, el) { if (!$('search').value && mode === 'all' && el.isConnected) el.open ? opened.add(i) : opened.delete(i); }
  function view(v) { mode = v; $('search').value = ''; render(); $('list').scrollIntoView({ block: 'start' }); }
  function mark(i, j, s) {
    const r = groups[i].rows[j], x = S(r);
    if (s === 'ok' && short(r)) return U.toast('Update the count first. It is below target.', 1);
    if (s === 'ok' && expired(r)) return U.toast('Swap the expired stock and enter the new date first.', 1);
    if (s === 'na' && has(x.qty) && !confirm('Clear this count and mark the item not applicable?')) return;
    if (s === 'na') delete x.qty;
    x.s = x.s === s ? '' : s; save(); render();
  }
  function qty(i, j, el) {
    const r = groups[i].rows[j], x = S(r);
    if (!el.validity.valid) { x.qty = ''; x.s = 'issue'; }
    else { x.qty = el.value; if (x.s !== 'issue') x.s = has(el.value) && has(r.par) && !short(r) && !expired(r) ? 'ok' : ''; }
    save(); patch(i, j); totals();
  }
  function exp(i, j, el) { const x = S(groups[i].rows[j]); x.exp = el.value; x.onFile = false; save(); patch(i, j); totals(); }
  function note(i, j, v) { S(groups[i].rows[j]).note = v; save(); }

  // ---------- submit ----------
  function category(g, r) { return g.kind === 'vehicle' ? 'vehicle' : g.kind === 'meds' ? 'medication' : r.check ? 'equipment' : 'restock'; }
  function build() {
    const m = st.meta, items = [], issues = [], cleared = [], expirations = [];
    for (const g of groups) for (const r of g.rows) {
      const x = S(r), s = stat(r), base = { key: r.key, section: g.title, item: r.name, detail: r.detail || '' };
      items.push({ section: g.title, name: r.name, detail: r.detail || '', par: r.par ?? '', qty: x.qty ?? '', s, note: x.note || '', exp: r.exp ? x.exp || '' : undefined, check: !!r.check, kind: g.kind || '' });
      if (r.exp && has(x.exp)) expirations.push({ ...base, exp_date: x.exp });
      if (s === 'issue') {
        let done = false;
        if (expired(r)) { issues.push({ ...base, category: 'expired', exp_date: x.exp, note: x.note || 'Expired ' + x.exp }); done = true; }
        if (short(r)) { issues.push({ ...base, category: 'restock', qty: String(x.qty), par: String(r.par), note: x.note || '' }); done = true; }
        if (!done) issues.push({ ...base, category: category(g, r), qty: has(x.qty) ? String(x.qty) : null, par: has(r.par) ? String(r.par) : null, note: x.note || '' });
      }
      if (s === 'ok') { cleared.push(r.key + '|restock', r.key + '|medication'); if (!expired(r)) cleared.push(r.key + '|expired'); }
      else if (s !== 'issue' && r.exp && has(x.exp) && !expired(r)) cleared.push(r.key + '|expired');
    }
    const [n, p, f, z] = tally(active());
    return { unit_id: unit.id, ...m, notes: st.notes || '', template_name: tpl.name, total: n, reviewed: n - p, flagged: f, na: z, items, issues, cleared, expirations };
  }
  async function submit() {
    const m = st.meta;
    if (!has(m.crew) || !has(m.odometer)) { U.toast('Enter crew initials and the odometer first.', 1); $('meta').scrollIntoView({ block: 'center' }); return; }
    const [n, p, f] = tally(active()), noNote = active().filter(r => S(r).s === 'issue' && !short(r) && !expired(r) && !S(r).note).length;
    const warn = [p ? p + ' item' + (p === 1 ? ' is' : 's are') + ' still pending.' : '', noNote ? noNote + ' issue' + (noNote === 1 ? ' has' : 's have') + ' no note. Admins will not know what is wrong.' : ''].filter(Boolean).join('\n');
    if (warn && !confirm(warn + '\n\nSubmit anyway?')) return;
    const payload = build(), btn = $('submitBtn'); btn.disabled = true; btn.textContent = 'Submitting…';
    try { await API.submit(code, payload); finish(payload, false); }
    catch (err) {
      if (/code/i.test(err.message)) { U.toast('The crew code changed. Enter the new code.', 1); localStorage.removeItem(CODE); code = ''; }
      else if (/fetch|network|reach|offline|load failed/i.test(err.message) || !navigator.onLine) { enqueue(payload); finish(payload, true); }
      else U.toast('Not submitted: ' + err.message, 1);
    } finally { btn.disabled = false; btn.textContent = 'Submit check'; }
  }
  function finish(p, queued) {
    localStorage.removeItem(DRAFT + p.unit_id);
    $('check').classList.add('hidden'); $('progressWrap').classList.add('hidden');
    const iss = p.issues;
    $('done').classList.remove('hidden');
    $('done').innerHTML = `<div class="notice ${queued ? '' : 'good'}"><b>${queued ? 'Saved on this device.' : 'Check submitted.'}</b> ${queued ? 'No connection. It sends automatically when you are back online. Keep this page open or reopen it later.' : 'Admins can see it now.'}</div>
      <div class="panel"><h2>Unit ${e(p.unit_id)} · ${p.reviewed} of ${p.total} reviewed</h2>
      ${iss.length ? '<b>' + iss.length + ' issue' + (iss.length === 1 ? '' : 's') + ' reported</b><ul>' + iss.map(i => `<li>${e(i.item)} <span class="tag">${U.CATS[i.category]}</span> ${e(i.note)}</li>`).join('') + '</ul>' : '<p>No issues reported.</p>'}
      <div class="flex"><button onclick="Crew.print(true)">Print this check</button><button class="primary" onclick="Crew.leave()">Done</button></div></div>`;
    window._last = p; window.scrollTo(0, 0);
  }

  // ---------- offline queue ----------
  function queue() { try { return JSON.parse(localStorage.getItem(QUEUE)) || []; } catch { return []; } }
  function enqueue(p) { const q = queue(); q.push({ code, payload: p, at: Date.now() }); localStorage.setItem(QUEUE, JSON.stringify(q)); }
  async function flush() {
    const q = queue(); if (!q.length || !navigator.onLine) return;
    const left = [];
    for (const it of q) { try { await API.submit(it.code || code, it.payload); } catch (err) { left.push(it); } }
    localStorage.setItem(QUEUE, JSON.stringify(left));
    if (left.length < q.length) U.toast((q.length - left.length) + ' saved check' + (q.length - left.length === 1 ? '' : 's') + ' sent.');
    showQueue();
  }
  function showQueue() {
    const q = queue();
    $('queue').innerHTML = q.length ? `<div class="notice">${q.length} check${q.length === 1 ? '' : 's'} waiting to send (${q.map(x => 'Unit ' + e(x.payload.unit_id)).join(', ')}). <button onclick="Crew.flush()">Send now</button></div>` : '';
  }

  function discard() { if (!confirm('Discard this check and clear everything you entered?')) return; localStorage.removeItem(DRAFT + unit.id); leave(); }

  // ---------- print ----------
  function print(last) {
    const p = last ? window._last : build(), by = {};
    for (const it of p.items) (by[it.section] = by[it.section] || []).push(it);
    $('paper').innerHTML = `<h1>Daily rig check · Unit ${e(p.unit_id)}</h1><p>${fields.map(([k, l]) => l + ': ' + e(p[k] || '—')).join(' · ')}</p>
      <b>${p.reviewed} of ${p.total} reviewed · ${p.total - p.reviewed} pending · ${p.flagged} flagged · ${p.na} N/A</b><p>Handoff: ${e(p.notes || '—')}</p>` +
      Object.entries(by).map(([sec, rows]) => `<h2>${e(sec)}</h2><table><thead><tr><th width="38%">Item</th><th>Target</th><th>Actual</th><th>Exp</th><th>Check</th><th width="26%">Follow-up</th></tr></thead><tbody>` +
        rows.map(r => `<tr><td>${e(r.name)}<small>${e(r.detail)}</small></td><td>${r.check ? '' : e(r.par || '—')}</td><td>${r.check ? '' : e(r.qty || '—')}</td><td>${e(r.exp || '')}</td><td>${({ ok: 'OK', na: 'N/A', issue: 'Issue' })[r.s] || 'Pending'}</td><td>${e(r.note)}</td></tr>`).join('') + '</tbody></table>').join('') +
      '<p>Checked by _______________________ Time __________</p>';
    window.print();
  }

  document.addEventListener('DOMContentLoaded', init);
  return { open, leave, enterCode, render, view, mark, qty, exp, note, toggle, setMeta, submit, discard, print, flush };
})();
