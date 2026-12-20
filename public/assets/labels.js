// Bin label generator (ported from the original single-file app). Settings and copies save in this browser.
window.Labels = (() => {
  const $ = id => document.getElementById(id), e = U.esc, KEY = 'rigcheck.labels.v1';
  let html = '', p = '', page = 0, ctx = document.createElement('canvas').getContext('2d');
  let L, rows = [], fmt = 2, sel = 'all', templates = [];
  function line(x, y, X, Y, c = '#99a5af', w = .16) { p += '<path d="M' + x + ' ' + y + 'L' + X + ' ' + Y + '" stroke="' + c + '" stroke-width="' + w + '"/>'; }
  function txt(x, y, s, f, m, c = '#101c28', a = 'start') { ctx.font = '100px Bar'; f = Math.min(f, m * 100 / Math.max(1, ctx.measureText(s).width)); p += '<text x="' + x + '" y="' + y + '" text-anchor="' + a + '" fill="' + c + '" font-family="Bar" font-size="' + f + '">' + e(s) + '</text>'; }
  function start(t) { p = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 215.9 279.4">'; txt(10, 12, t, 5.3, 158); txt(205.9, 12, 'ALS    /    ' + String(++page).padStart(2, '0'), 4, 30, '#316072', 'end'); }
  function end(note) { txt(10, 269, note, 3.35, 161, '#364d60'); line(179, 268, 204.4, 268, '#243849', .35); for (const x of [179, 204.4]) line(x, 267, x, 269, '#243849'); txt(191.7, 266.5, '1 INCH', 2.7, 20, '#243849', 'middle'); html += p + '</svg>'; }
  function label(r, x, y, w, h) {
    const [k, n, d, q] = r, z = k === 'ZONE';
    p += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="white" stroke="#919ba4" stroke-width=".17"/>';
    const l = x + 2.3;
    if (z || k === 'VOL') { txt(x + w / 2, y + h * .635, n, h * .41, w - 10, '#101c28', 'middle'); return; }
    const side = q.length > 8 ? 21 : q.length > 3 ? 16 : 12;
    line(x + w - side, y + 1.7, x + w - side, y + h - 1.7, '#53616a', .25);
    txt(l, y + h * (d ? .54 : .66), n, h * (d ? .455 : .51), w - side - 4.5);
    if (d) txt(l, y + h * .865, d, h * .28, w - side - 4.5, '#243342');
    if (q) txt(x + w - side / 2, y + h * .66, q, h * .49, side - 2, '#101c28', 'middle');
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(L)); } catch {} }

  async function init() {
    try { L = JSON.parse(localStorage.getItem(KEY)); } catch {}
    L = L || { dims: [[62, 12], [80, 12], [64, 20], [95, 30]], sheets: JSON.parse(JSON.stringify(window.LABEL_SHEETS)), custom: [], formats: {}, sel: 'all', copies: {} };
    try { templates = await API.templates(); } catch { templates = []; }
    if (!templates.length) templates = [{ id: 'default', name: window.DEFAULT_TEMPLATE.name, groups: window.DEFAULT_TEMPLATE.groups }];
    $('source').innerHTML = templates.map(t => `<option value="tpl:${e(t.id)}">Checklist: ${e(t.name)} · choose items</option>`).join('') +
      '<option value="custom">Custom labels</option><option value="all">All original sheets</option>' + L.sheets.map(([t], i) => `<option value="${i}">${e(t)}</option>`).join('');
    $('source').value = [...$('source').options].some(o => o.value === String(L.sel)) ? L.sel : 'all';
    await document.fonts.load('100px Bar'); change();
  }
  const isTpl = () => String(sel).startsWith('tpl:'), sheetIdx = () => /^\d+$/.test(sel) ? +sel : null;
  function change() {
    sel = L.sel = $('source').value; $('findLab').value = '';
    if (isTpl()) { const t = templates.find(x => 'tpl:' + x.id === sel); rows = t.groups.flatMap(g => g.rows.filter(r => !r.hide && !r.check).map(r => ({ r, section: g.title, key: U.key(g.title, r) }))); }
    else rows = sel === 'all' ? [] : (sel === 'custom' ? L.custom : L.sheets[sheetIdx()][1]).map(v => ({ v }));
    $('sourceNote').textContent = isTpl() ? 'Set copies above zero to pick items. Names and targets follow the checklist in Admin.' : sel === 'all' ? 'Previews all original sheets with your edits. Select one sheet to edit it.' : 'Edit wording, count and copies. Changes here affect only labels.';
    $('labBar').hidden = sel === 'all'; $('format').closest('details').hidden = sel === 'all';
    $('format').lastElementChild.hidden = sel !== '0';
    fmt = L.formats[sel] ?? (sel === '0' ? 4 : sel === '8' ? 3 : 2); $('format').value = fmt; dims(); list(); draw();
  }
  function dims() { $('dimensions').innerHTML = (fmt === 4 ? [0, 1] : [fmt]).map(k => '<b>' + ['Red', 'Blue', 'Supply', 'Case'][k] + ' (mm)</b><div class="dim">' + L.dims[k].map((v, j) => '<label>' + ['Width', 'Height'][j] + '<input type="number" step="0.1" min="' + [38, 9][j] + '" max="' + [180, 55][j] + '" value="' + v + '" onchange="Labels.size(' + k + ',' + j + ',this)"></label>').join('') + '</div>').join(''); }
  function size(k, j, x) { L.dims[k][j] = Math.max(+x.min, Math.min(+x.max, +x.value)); dims(); draw(); }
  function format(v) { fmt = L.formats[sel] = +v; dims(); draw(); }
  function value(o) { return o.v || ['INV', o.r.name, o.r.detail || '', String(o.r.par || ''), L.copies[o.key] || 0]; }
  function matches(o) { return [o.section, ...value(o).slice(1, 3)].join(' ').toLowerCase().includes($('findLab').value.trim().toLowerCase()); }
  function list() {
    $('pickers').innerHTML = rows.map((o, i) => {
      if (!matches(o)) return ''; const v = value(o);
      return '<article><div class="flex"><b>' + e(v[1]) + '</b><label>Copies<input class="smallN" min="0" max="99" type="number" value="' + v[4] + '" oninput="Labels.edit(' + i + ',4,this)"></label></div>' +
        (o.r ? '<small>' + [o.section, v[2], v[3] ? 'Target ' + v[3] : ''].filter(Boolean).map(e).join(' · ') + '</small>'
          : [1, 2, 3].map(j => '<input aria-label="' + ['', 'Item', 'Detail', 'Count'][j] + '" placeholder="' + ['', 'Item', 'Detail', 'Count'][j] + '" value="' + e(v[j]) + '" oninput="Labels.edit(' + i + ',' + j + ',this)">').join('')) + '</article>';
    }).join('') || (sel === 'custom' ? 'Use + Custom to create a label.' : sel === 'all' ? '' : 'No matches.');
  }
  function edit(i, j, x) { const o = rows[i], v = j === 4 ? Math.min(99, Math.max(0, Math.floor(+x.value || 0))) : x.value; if (j === 4 && x.value !== '' && +x.value !== v) x.value = v; if (o.r) L.copies[o.key] = v; else o.v[j] = v; draw(); }
  function batch(n) { rows.filter(matches).forEach(o => { if (o.r) L.copies[o.key] = n; else o.v[4] = n; }); list(); draw(); }
  function add() {
    if (isTpl() || sel === 'all') { $('source').value = 'custom'; sel = 'custom'; }
    (sel === 'custom' ? L.custom : L.sheets[sheetIdx()][1]).push([sel === '0' ? 'B' : 'CUSTOM', 'New label', '', '', 1]); change();
    const x = $('pickers').lastElementChild.querySelector('[aria-label="Item"]'); x.focus(); x.select();
  }
  function draw() {
    page = 0; html = ''; let count = 0;
    function sheet(title, A, type) {
      let y = 999, started = false;
      for (const k of type === 4 ? [0, 1] : [type]) {
        const [w, h] = L.dims[k], cols = Math.floor(196 / w), items = A.filter(r => type !== 4 || +(r[0][0] === 'B') === k).flatMap(r => Array(+r[4] || 0).fill(r));
        count += items.length; if (type === 4 && k === 1) y += 4;
        for (let j = 0; j < items.length; j += cols) {
          if (y + h > 262) { if (started) end('Letter   /   100% scale'); start(title); started = true; y = 17; }
          items.slice(j, j + cols).forEach((r, b) => label([k === 3 ? 'ZONE' : r[0] === 'VOL' ? 'VOL' : 'ITEM', ...r.slice(1)], (215.9 - cols * w) / 2 + b * w, y, w, h)); y += h;
        }
      }
      if (started && type === 4 && A.length === 30 && A.every(r => r[4] === 1) && y <= 169) { txt(15, y + 9, 'Spare write-in labels', 3.5, 140); for (let z = 0; z < 18; z++) label(['ITEM', '', '', ''], 15 + 62 * (z % 3), y + 12 + 12 * Math.floor(z / 3), 62, 12); count += 18; }
      if (started) end('Letter   /   100% scale');
    }
    if (sel === 'all') L.sheets.forEach(([title, A], i) => sheet(title, A, L.formats[i] ?? (i === 0 ? 4 : i === 8 ? 3 : 2)));
    else sheet(isTpl() ? 'Rig inventory' : sel === 'custom' ? 'Custom labels' : L.sheets[sheetIdx()][0], rows.map(value), fmt);
    $('stickers').innerHTML = html || '<div class="panel"><h2>Choose labels to print</h2>Set copies to 1 or more for each item, or select an existing sheet.</div>';
    $('printLabels').disabled = !count; save();
    $('sheetCount').textContent = count + ' labels · ' + page + (page === 1 ? ' sheet' : ' sheets');
  }
  document.addEventListener('DOMContentLoaded', init);
  return { change, fmt: format, size, list, batch, edit, add, print() { if (page) window.print(); } };
})();
