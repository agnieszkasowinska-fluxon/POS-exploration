// Menu view: Square-style item library. Browse by category, search, open an item,
// and mark it sold out. Sold-out items are skipped by "Simulate new order" in A, B and C.
(function () {
  const D = window.KDS_DATA;
  const $ = (sel) => document.querySelector(sel);
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const catOf = (id) => D.CATEGORIES.find((c) => c.id === id);
  const abbr = (name) => name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

  // "Ordered today" and "In open orders" come from the same seeded demo orders the KDS pages start with.
  const demo = D.seed(new Date());
  const today = {}, open = {};
  demo.filter((o) => o.status !== 'cancelled').forEach((o) => o.items.forEach((i) => {
    today[i.name] = (today[i.name] || 0) + i.qty;
    if (['placed', 'prep'].includes(o.status)) open[i.name] = (open[i.name] || 0) + i.qty;
  }));

  const state = { cat: 'all', avail: 'all', q: '', sel: null };
  let sold = D.soldOut();

  const items = () => D.MENU.map((name) => ({ name, ...D.MENU_INFO[name], sold: sold.includes(name) }));
  const visible = () => items().filter((it) =>
    (state.cat === 'all' || it.cat === state.cat)
    && (state.avail === 'all' || (state.avail === 'sold') === it.sold)
    && (!state.q || it.name.toLowerCase().includes(state.q.toLowerCase())));

  function renderAvail() {
    const n = sold.length;
    const opts = [['all', 'All'], ['available', 'Available'], ['sold', `Sold out${n ? ` (${n})` : ''}`]];
    $('#avail').innerHTML = opts.map(([id, label]) =>
      `<button role="tab" type="button" data-avail="${id}" aria-selected="${state.avail === id}">${label}</button>`).join('');
  }

  function renderCats() {
    const all = items();
    const row = (id, name, color, count) => `<button type="button" data-cat="${id}" aria-current="${state.cat === id}">
      ${color ? `<span class="dot" style="background:${color}"></span>` : '<span class="dot all"></span>'}
      <span class="cat-name">${esc(name)}</span><span class="cat-count">${count}</span></button>`;
    $('#cats').innerHTML = `<h2>Categories</h2>${row('all', 'All items', '', all.length)}${D.CATEGORIES.map((c) =>
      row(c.id, c.name, c.color, all.filter((it) => it.cat === c.id).length)).join('')}`;
  }

  function tileHTML(it) {
    const c = catOf(it.cat);
    return `<button type="button" class="tile${it.sold ? ' is-sold' : ''}${state.sel === it.name ? ' is-sel' : ''}" data-item="${esc(it.name)}"
        aria-pressed="${state.sel === it.name}" aria-label="${esc(it.name)}${it.sold ? ', sold out' : ''}">
      <span class="tile-art" style="background:${c.color}"><span>${abbr(it.name)}</span>
        ${it.sold ? '<span class="sold-pill">Sold out</span>' : ''}</span>
      <span class="tile-name">${esc(it.name)}</span>
      <span class="tile-sub">${esc(it.station)} · ~${it.prep} min</span>
    </button>`;
  }

  function renderGrid() {
    const list = visible();
    const head = state.cat === 'all' ? 'All items' : catOf(state.cat).name;
    $('#grid').innerHTML = `<div class="grid-head"><h2>${esc(head)}</h2><span class="sub">${list.length} item${list.length === 1 ? '' : 's'}</span></div>
      ${list.length ? `<div class="tiles">${list.map(tileHTML).join('')}</div>`
        : '<p class="empty">No items match. Try another category or clear the search.</p>'}`;
  }

  function renderDetail() {
    const el = $('#detail');
    const it = state.sel && items().find((i) => i.name === state.sel);
    if (!it) {
      el.innerHTML = `<div class="detail-empty"><span aria-hidden="true">🍽️</span><p>Select an item to see its details.</p>
        ${sold.length ? `<p class="sub">${sold.length} item${sold.length === 1 ? ' is' : 's are'} sold out.</p>
          <button type="button" class="btn sm" data-restock-all>Mark all available</button>` : ''}</div>`;
      return;
    }
    const c = catOf(it.cat);
    el.innerHTML = `
      <div class="d-art" style="background:${c.color}"><span>${abbr(it.name)}</span></div>
      <div class="d-main">
        <p class="d-cat"><span class="dot" style="background:${c.color}"></span>${esc(c.name)}</p>
        <h2>${esc(it.name)}</h2>
        <p class="d-desc">${esc(it.desc)}</p>
      </div>
      <div class="d-avail${it.sold ? ' is-sold' : ''}">
        <div><p class="strong">${it.sold ? 'Sold out' : 'Available'}</p>
          <p class="sub">${it.sold ? 'New orders won\'t include this item.' : 'Customers can order this item.'}</p></div>
        <button type="button" class="vm-switch" role="switch" aria-checked="${!it.sold}" aria-label="Available" data-toggle="${esc(it.name)}">
          <span class="track" aria-hidden="true"><span class="knob"></span></span></button>
      </div>
      ${it.sold && open[it.name] ? `<p class="d-warn">⚠️ ${open[it.name]} already in open orders. Orders placed before it sold out are not changed: use Remove Items on those orders if needed.</p>` : ''}
      <dl class="d-facts">
        <div><dt>Station</dt><dd>${esc(it.station)}</dd></div>
        <div><dt>Prep time</dt><dd>~${it.prep} min</dd></div>
        <div><dt>Ordered today</dt><dd>${today[it.name] || 0}</dd></div>
        <div><dt>In open orders</dt><dd>${open[it.name] || 0}</dd></div>
      </dl>
      <div class="d-tags"><h3>Dietary</h3>${it.tags.length ? it.tags.map((t) => `<span class="d-tag">${esc(t)}</span>`).join('') : '<span class="sub">No tags</span>'}</div>
      <p class="sub d-foot">Demo data. Counts come from the prototype's fake orders.</p>`;
  }

  function renderAll() { renderAvail(); renderCats(); renderGrid(); renderDetail(); }

  function toast(msg, undo) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button" class="btn ghost sm">Undo</button>' : ''}`;
    $('#toasts').appendChild(el);
    const kill = () => el.remove();
    if (undo) el.querySelector('button').addEventListener('click', () => { undo(); kill(); });
    setTimeout(kill, undo ? 6000 : 3500);
  }

  function save(next) { sold = next; D.setSoldOut(sold); renderAll(); }
  function toggle(name) {
    const before = sold.slice();
    const isSold = sold.includes(name);
    save(isSold ? sold.filter((n) => n !== name) : [...sold, name]);
    toast(isSold ? `${name} is available again` : `${name} marked sold out`, () => save(before));
  }

  document.addEventListener('click', (e) => {
    const t = e.target;
    const tile = t.closest('[data-item]');
    if (tile) { state.sel = state.sel === tile.dataset.item ? null : tile.dataset.item; renderGrid(); renderDetail(); return; }
    const cat = t.closest('[data-cat]');
    if (cat) { state.cat = cat.dataset.cat; renderCats(); renderGrid(); return; }
    const av = t.closest('[data-avail]');
    if (av) { state.avail = av.dataset.avail; renderAvail(); renderGrid(); return; }
    const tg = t.closest('[data-toggle]');
    if (tg) { toggle(tg.dataset.toggle); $(`[data-toggle="${CSS.escape(tg.dataset.toggle)}"]`)?.focus(); return; }
    if (t.closest('[data-restock-all]')) { const before = sold.slice(); save([]); toast('All items marked available', () => save(before)); }
  });
  $('#q').addEventListener('input', (e) => { state.q = e.target.value; renderGrid(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.sel && !e.target.closest('.proto-switch')) { state.sel = null; renderGrid(); renderDetail(); }
  });
  // Another tab (for example a KDS page) may change the sold-out list.
  window.addEventListener('storage', (e) => { if (e.key === D.SOLDOUT_KEY) { sold = D.soldOut(); renderAll(); } });

  renderAll();
})();
