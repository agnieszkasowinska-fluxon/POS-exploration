(function () {
  'use strict';

  // ---- Config (prototype assumptions, see README) ----
  const MIN = 60000;
  const UNCOLLECTED_AFTER_MIN = 15; // ready this long without pickup -> Uncollected
  const AMBER_WITHIN_MIN = 5;       // ETA timer turns amber at or under this
  const UPCOMING_WINDOW_MIN = 30;   // "Upcoming demand" window
  const BUSY_QUEUE_AT = 15;         // pending count that flips queue to "Busy"
  const MAX_DELAYS = 1;
  const DELAY_REASONS = window.KDS_DATA.DELAY_REASONS;
  const CANCEL_REASONS = ['Out of stock', 'Station closed', 'Customer request', 'Duplicate order'];

  const STATUS = {
    placed: { label: 'Placed', icon: '📥' },
    prep: { label: 'In Prep', icon: '🍳' },
    ready: { label: 'Ready for Pickup', icon: '🔔' },
    completed: { label: 'Completed', icon: '✅' },
    cancelled: { label: 'Cancelled', icon: '✖️' },
  };
  const NEXT = {
    placed: { to: 'prep', label: 'Start Prep', icon: '🍳', log: 'Prep started' },
    prep: { to: 'ready', label: 'Mark Ready', icon: '🔔', log: 'Marked ready' },
    ready: { to: 'completed', label: 'Mark Picked Up', icon: '✅', log: 'Picked up' },
  };
  const TABS = [
    ['all', 'All', ''], ['placed', 'Placed', '📥'], ['prep', 'In Prep', '🍳'],
    ['ready', 'Ready for Pickup', '🔔'], ['delayed', 'Delayed', '⏱️'],
    ['completed', 'Completed', '✅'], ['uncollected', 'Uncollected', '⚠️'],
  ];

  // ---- State ----
  let orders = window.KDS_DATA.seed(new Date());
  const BOARD_COLS = ['placed', 'prep', 'ready', 'completed'];
  const VIEW_KEY = 'kds-view';
  let savedView = 'table';
  try { savedView = localStorage.getItem(VIEW_KEY) === 'board' ? 'board' : 'table'; } catch (e) { /* storage blocked */ }
  const state = { tab: 'all', q: '', openId: null, menuId: null, flash: new Set(), view: savedView, dragId: null };

  // ---- Variant B (ticket rail) state ----
  const VARIANT = document.body.dataset.variant || 'a';
  const CFG_KEY = 'kds-b-cfg';
  const cfg = { cols: 5, yellow: 10, red: 15, colorBy: 'elapsed', allDay: true };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(CFG_KEY) || '{}')); } catch (e) { /* storage blocked */ }
  const saveCfg = () => { try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (e) { /* storage blocked */ } };
  const bState = { tab: 'open', highlight: null };

  // ---- Helpers ----
  const $ = (sel) => document.querySelector(sel);
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const minsFrom = (later, earlier) => Math.round((later - earlier) / MIN);
  const ago = (d, now) => { const m = minsFrom(now, d); return m <= 0 ? 'just now' : `${m}m ago`; };
  const byId = (id) => orders.find((o) => o.id === id);
  const itemCount = (o) => o.items.reduce((n, i) => n + i.qty, 0);
  const initials = (name) => name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  const isActive = (o) => o.status === 'placed' || o.status === 'prep';
  const isDelayed = (o, now) => isActive(o) && now > o.eta;
  const isUncollected = (o, now) => o.status === 'ready' && now - o.readyAt > UNCOLLECTED_AFTER_MIN * MIN;
  const delaysUsed = (o) => (o.delay ? 1 : 0);

  function inTab(o, tab, now) {
    if (tab === 'all') return true;
    if (tab === 'delayed') return isDelayed(o, now);
    if (tab === 'uncollected') return isUncollected(o, now);
    return o.status === tab;
  }
  function matches(o, q) {
    if (!q) return true;
    const hay = [`#${o.id}`, String(o.id), o.host, ...o.group, ...o.items.map((i) => i.name),
      o.cafe, o.station, `pickup bay ${o.bay}`, `bay ${o.bay}`].join(' | ').toLowerCase();
    return hay.includes(q.toLowerCase().trim());
  }
  function sortOrders(list) {
    const rank = { placed: 0, prep: 0, ready: 0, completed: 1, cancelled: 1 };
    return list.slice().sort((a, b) => rank[a.status] - rank[b.status] ||
      (rank[a.status] === 0 ? a.eta - b.eta : b.placedAt - a.placedAt));
  }

  // ---- Render: KPIs ----
  function renderKPIs(now) {
    const pending = orders.filter((o) => o.status === 'placed').length;
    const prep = orders.filter((o) => o.status === 'prep').length;
    const trays = orders.filter((o) => isActive(o) && o.eta - now <= UPCOMING_WINDOW_MIN * MIN)
      .reduce((n, o) => n + o.trays, 0);
    const delayed = orders.filter((o) => isDelayed(o, now)).length;
    const uncollected = orders.filter((o) => isUncollected(o, now)).length;
    const busy = pending >= BUSY_QUEUE_AT;
    const attention = delayed + uncollected > 0;
    const card = (label, value, hint, tone, tab) => `
      <button class="kpi tone-${tone}" type="button" data-tab="${tab}" aria-label="${esc(label)}: ${esc(value)}. Show ${esc(tab)} orders">
        <span class="kpi-label">${label}</span>
        <span class="kpi-value">${value}</span>
        <span class="kpi-hint">${hint}</span>
      </button>`;
    $('#kpis').innerHTML =
      card('Pending orders', pending, busy ? '🟠 Busy Queue' : '🟢 Normal Queue', busy ? 'amber' : 'green', 'placed') +
      card('In prep', prep, '🍳 Active Line', 'neutral', 'prep') +
      card('Upcoming demand', `${trays} Trays`, `🍱 Next ${UPCOMING_WINDOW_MIN} Mins`, 'neutral', 'all') +
      card('Action required', `${delayed} Delayed`,
        uncollected ? `⚠️ Attention · ${uncollected} uncollected` : (attention ? '⚠️ Attention' : '✓ All on track'),
        attention ? 'red' : 'green', delayed ? 'delayed' : (uncollected ? 'uncollected' : 'all'));
  }

  // ---- Render: tabs ----
  function renderTabs(now) {
    $('#tabs').innerHTML = TABS.map(([key, label, icon]) => {
      const count = orders.filter((o) => inTab(o, key, now)).length;
      const sel = state.tab === key;
      const warn = (key === 'delayed' || key === 'uncollected') && count > 0;
      return `<button role="tab" type="button" class="tab${sel ? ' is-active' : ''}${warn ? ' warn' : ''}" aria-selected="${sel}" data-tab="${key}">
        ${icon ? `<span aria-hidden="true">${icon}</span>` : ''}${label}<span class="count">${count}</span></button>`;
    }).join('');
  }

  // ---- Render: table ----
  function etaHTML(o, now) {
    const delayNote = o.delay ? `<div class="sub delay-note">+${o.delay.mins}m · ${esc(o.delay.reason)}</div>` : '';
    if (o.status === 'cancelled') return `<div class="muted">—</div>`;
    if (o.status === 'completed') return `<div>${fmt(o.eta)}</div><div class="sub">Picked up ${fmt(o.completedAt)}</div>`;
    if (o.status === 'ready') {
      const unc = isUncollected(o, now);
      return `<div>${fmt(o.eta)}</div><span class="timer ${unc ? 't-red' : 't-blue'}">${unc ? '⚠️' : '🔔'} Ready ${ago(o.readyAt, now)}</span>${delayNote}`;
    }
    const m = minsFrom(o.eta, now);
    let cls = 't-green', txt = `In ${m} min${m === 1 ? '' : 's'}`, dot = '🟢';
    if (m < 0 || now > o.eta) { cls = 't-red'; txt = `Late ${Math.max(1, -m)} min`; dot = '🔴'; }
    else if (m <= AMBER_WITHIN_MIN) { cls = 't-amber'; dot = '🟠'; if (m === 0) txt = 'Due now'; }
    return `<div>${fmt(o.eta)}</div><span class="timer ${cls}">${dot} ${txt}</span>${delayNote}`;
  }

  function avatarsHTML(o) {
    if (!o.group.length) return '<span class="sub">Individual order</span>';
    const people = [o.host, ...o.group];
    const shown = people.slice(0, 2).map((p) => `<span class="avatar" title="${esc(p)}">${esc(initials(p))}</span>`).join('');
    const more = people.length > 2 ? `<span class="avatar more" title="${people.length - 2} more">+${people.length - 2}</span>` : '';
    return `<span class="avatars">${shown}${more}</span>`;
  }

  function statusHTML(o, now, big) {
    const s = STATUS[o.status];
    const flags = [];
    if (isDelayed(o, now)) flags.push('<span class="flag f-red">⏱️ Delayed</span>');
    if (isUncollected(o, now)) flags.push('<span class="flag f-red">⚠️ Uncollected</span>');
    const nx = NEXT[o.status];
    const btn = nx ? `<button class="btn act act-${nx.to}${big ? ' big' : ''}" type="button" data-act="advance" data-id="${o.id}">${nx.icon} ${nx.label} <span aria-hidden="true">➔</span></button>` : '';
    return `<div class="status-line"><span class="pill s-${o.status}">${s.icon} ${s.label}</span>${flags.join('')}</div>${btn}`;
  }

  function rowHTML(o, now) {
    const names = o.items.map((i) => i.name);
    const preview = [...new Set(names)].slice(0, 2).join(', ') + (new Set(names).size > 2 ? ', ...' : '');
    const cls = ['row', `r-${o.status}`];
    if (isDelayed(o, now) || isUncollected(o, now)) cls.push('r-alert');
    if (state.flash.has(o.id)) cls.push('r-new');
    if (state.openId === o.id) cls.push('r-open');
    return `<tr class="${cls.join(' ')}" data-id="${o.id}" tabindex="0" aria-label="Order ${o.id}, ${esc(o.host)}. Press Enter for details">
      <td><div class="oid">#${o.id}</div><div class="sub">${fmt(o.placedAt)} (${ago(o.placedAt, now)})</div></td>
      <td><div class="host">${esc(o.host)}${o.group.length ? ' <span class="tag">Group Lead</span>' : ''}</div>${avatarsHTML(o)}</td>
      <td><div class="strong">${itemCount(o)} Item${itemCount(o) === 1 ? '' : 's'} · ${o.trays} Tray${o.trays === 1 ? '' : 's'}</div>
        <div class="sub ellip">${esc(preview)}</div>
        ${o.notes ? `<div class="note-chip" title="${esc(o.notes)}">📝 ${esc(o.notes)}</div>` : ''}</td>
      <td class="eta-cell">${etaHTML(o, now)}</td>
      <td class="status-cell">${statusHTML(o, now)}</td>
      <td class="col-menu"><button class="icon-btn" type="button" data-act="menu" data-id="${o.id}" aria-haspopup="menu" aria-label="More actions for order ${o.id}">···</button></td>
    </tr>`;
  }

  // ---- Render: board (kanban) ----
  function cardHTML(o, now) {
    const names = [...new Set(o.items.map((i) => i.name))];
    const cls = ['card', `c-${o.status}`];
    if (isDelayed(o, now) || isUncollected(o, now)) cls.push('c-alert');
    if (state.flash.has(o.id)) cls.push('r-new');
    if (state.openId === o.id) cls.push('c-open');
    const flags = [];
    if (isDelayed(o, now)) flags.push('<span class="flag f-red">⏱️ Delayed</span>');
    if (isUncollected(o, now)) flags.push('<span class="flag f-red">⚠️ Uncollected</span>');
    const nx = NEXT[o.status];
    return `<article class="${cls.join(' ')}" data-id="${o.id}" draggable="true" tabindex="0" aria-label="Order ${o.id}, ${esc(o.host)}. Press Enter for details">
      <div class="card-top">
        <span class="oid">#${o.id}</span>
        <button class="icon-btn" type="button" data-act="menu" data-id="${o.id}" aria-haspopup="menu" aria-label="More actions for order ${o.id}">···</button>
      </div>
      <div class="host">${esc(o.host)}${o.group.length ? ` <span class="tag">+${o.group.length}</span>` : ''}</div>
      <div class="sub">${o.station} · Bay ${o.bay}</div>
      <div class="card-eta">${etaHTML(o, now)}</div>
      <div class="card-items"><span class="strong">${itemCount(o)} Item${itemCount(o) === 1 ? '' : 's'} · ${o.trays} Tray${o.trays === 1 ? '' : 's'}</span>
        <div class="sub ellip">${esc(names.slice(0, 3).join(', '))}${names.length > 3 ? ', ...' : ''}</div></div>
      ${o.notes ? `<div class="note-chip" title="${esc(o.notes)}">📝 ${esc(o.notes)}</div>` : ''}
      ${flags.length ? `<div class="status-line">${flags.join('')}</div>` : ''}
      ${nx ? `<button class="btn act act-${nx.to}" type="button" data-act="advance" data-id="${o.id}">${nx.icon} ${nx.label} <span aria-hidden="true">➔</span></button>` : ''}
    </article>`;
  }

  function renderBoard(now) {
    const visible = orders.filter((o) => inTab(o, state.tab, now) && matches(o, state.q));
    const cancelled = visible.filter((o) => o.status === 'cancelled').length;
    $('#board').innerHTML = BOARD_COLS.map((st) => {
      const list = sortOrders(visible.filter((o) => o.status === st));
      const trays = list.reduce((n, o) => n + o.trays, 0);
      const s = STATUS[st];
      return `<section class="col col-${st}" data-col="${st}" aria-label="${s.label}">
        <header class="col-head"><span class="pill s-${st}">${s.icon} ${s.label}</span>
          <span class="col-count">${list.length}</span><span class="sub">${trays} tray${trays === 1 ? '' : 's'}</span></header>
        <div class="col-body">${list.length ? list.map((o) => cardHTML(o, now)).join('') : '<p class="col-empty">No orders</p>'}</div>
      </section>`;
    }).join('') + (cancelled ? `<p class="board-foot sub">${cancelled} cancelled order${cancelled === 1 ? '' : 's'} hidden on the board. Switch to Table to see them.</p>` : '');
  }

  function renderView() {
    const board = state.view === 'board';
    $('#board').hidden = !board;
    $('#table-wrap').hidden = board;
    document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === state.view)));
  }

  function renderTable(now) {
    const list = sortOrders(orders.filter((o) => inTab(o, state.tab, now) && matches(o, state.q)));
    $('#rows').innerHTML = list.map((o) => rowHTML(o, now)).join('');
    $('#empty').hidden = list.length > 0;
  }

  // ---- Render: drawer ----
  function renderDrawer(now) {
    const d = $('#drawer');
    const o = state.openId != null ? byId(state.openId) : null;
    const open = !!o;
    d.classList.toggle('is-open', open);
    d.setAttribute('aria-hidden', String(!open));
    $('#scrim').hidden = !open;
    if (!o) { d.innerHTML = ''; return; }
    const byMember = {};
    o.items.forEach((i) => { (byMember[i.member] = byMember[i.member] || []).push(i); });
    const members = [o.host, ...o.group];
    d.innerHTML = `
      <header class="drawer-head">
        <div><h2>Order #${o.id}</h2><p class="sub">Placed ${fmt(o.placedAt)} (${ago(o.placedAt, now)})</p></div>
        <div class="drawer-head-actions">
          <button class="icon-btn" type="button" data-act="menu" data-id="${o.id}" aria-haspopup="menu" aria-label="More actions">···</button>
          <button class="icon-btn" type="button" data-act="close-drawer" aria-label="Close details">✕</button>
        </div>
      </header>
      <div class="drawer-body">
        <section class="d-sec d-status">${statusHTML(o, now, true)}
          ${o.status === 'cancelled' ? `<p class="cancel-note">Reason: ${esc(o.cancelNote)}</p>` : ''}</section>
        <section class="d-sec grid2">
          <div><h3>Location &amp; Pickup</h3><p class="strong">${esc(o.cafe)}</p><p>${esc(o.station)} · Pickup Bay ${o.bay}</p></div>
          <div><h3>Pickup Time</h3>${etaHTML(o, now)}
            <p class="sub">${delaysUsed(o) >= MAX_DELAYS ? 'Delay already used for this order' : 'No delay used yet (max 1)'}</p></div>
        </section>
        <section class="d-sec grid2">
          <div><h3>Serving Style</h3><p>${o.serving === 'Reusable' ? '♻️' : '🥡'} ${esc(o.serving)}</p></div>
          <div><h3>Trays</h3><p>${o.trays} tray${o.trays === 1 ? '' : 's'} · ${itemCount(o)} items</p></div>
        </section>
        <section class="d-sec">
          <h3>Notes</h3>${o.notes ? `<p class="note-block">“${esc(o.notes)}”</p>` : '<p class="muted">No notes</p>'}
        </section>
        <section class="d-sec">
          <h3>${o.group.length ? `Group (${members.length} people)` : 'Customer'}</h3>
          ${members.map((m, idx) => `
            <div class="member">
              <div class="member-head"><span class="avatar">${esc(initials(m))}</span>
                <span class="strong">${esc(m)}</span>${idx === 0 && o.group.length ? '<span class="tag">Group Lead</span>' : ''}
                <span class="sub">Tray ${idx + 1}</span></div>
              <ul class="items">${(byMember[m] || []).map((i) => `<li><span class="qty">${i.qty}×</span> ${esc(i.name)}</li>`).join('')}</ul>
            </div>`).join('')}
        </section>
        <section class="d-sec">
          <h3>Activity</h3>
          <ol class="timeline">${o.history.slice().sort((a, b) => a.at - b.at).map((h) => `<li><span class="sub">${fmt(h.at)}</span> ${esc(h.text)}</li>`).join('')}</ol>
        </section>
      </div>`;
  }

  function renderAll() {
    const now = new Date();
    $('#clock').textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
    if (VARIANT === 'b') { renderB(now); renderDrawer(now); return; }
    renderKPIs(now);
    renderTabs(now);
    renderView();
    if (state.view === 'board') renderBoard(now); else renderTable(now);
    renderDrawer(now);
  }

  // ---- Render: variant B ----
  const BANNER_NEXT = { placed: 'Tap to start prep', prep: 'Tap to mark ready', ready: 'Tap when picked up' };
  function tone(o, now) {
    if (o.status === 'completed') return 'done';
    if (o.status === 'cancelled') return 'void';
    if (o.status === 'ready') return isUncollected(o, now) ? 'red' : 'ready';
    if (cfg.colorBy === 'eta') {
      const m = (o.eta - now) / MIN;
      return m < 0 ? 'red' : m <= AMBER_WITHIN_MIN ? 'yellow' : 'green';
    }
    const e = (now - o.placedAt) / MIN;
    return e >= cfg.red ? 'red' : e >= cfg.yellow ? 'yellow' : 'green';
  }
  function clockText(o, now) {
    if (o.status === 'completed') return fmt(o.completedAt);
    if (o.status === 'cancelled') return 'Void';
    if (cfg.colorBy === 'eta' && o.status !== 'ready') {
      const sec = Math.round((o.eta - now) / 1000);
      const a = Math.abs(sec);
      return `${sec < 0 ? '-' : ''}${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`;
    }
    const sec = Math.max(0, Math.floor((now - o.placedAt) / 1000));
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }

  function ticketHTML(o, now) {
    const t = tone(o, now);
    const open = o.status !== 'completed' && o.status !== 'cancelled';
    const byMember = {};
    o.items.forEach((it, idx) => { (byMember[it.member] = byMember[it.member] || []).push([it, idx]); });
    const members = [o.host, ...o.group];
    const hl = bState.highlight && o.items.some((i) => i.name === bState.highlight && !i.done);
    const flags = [];
    if (isDelayed(o, now)) flags.push('<span class="flag f-red">⏱️ Delayed</span>');
    if (isUncollected(o, now)) flags.push('<span class="flag f-red">⚠️ Uncollected</span>');
    if (o.delay) flags.push(`<span class="flag f-muted">+${o.delay.mins}m ${esc(o.delay.reason)}</span>`);
    const left = o.items.filter((i) => !i.done).length;
    return `<article class="ticket tone-${t}${hl ? ' hl' : ''}${state.flash.has(o.id) ? ' r-new' : ''}" data-id="${o.id}">
      <button class="banner" type="button" ${open ? `data-bump data-id="${o.id}"` : 'disabled'} aria-label="Order ${o.id}. ${open ? BANNER_NEXT[o.status] : STATUS[o.status].label}">
        <span class="b-row"><span class="b-name">${esc(o.host)}${o.group.length ? ` +${o.group.length}` : ''}</span>
          <span class="b-timer" data-timer="${o.id}">${clockText(o, now)}</span></span>
        <span class="b-row b-sub"><span>#${o.id} · Pickup · ${o.trays} tray${o.trays === 1 ? '' : 's'}</span>
          <span>Bay ${o.bay} · ${fmt(o.eta)}</span></span>
      </button>
      <div class="t-stage">
        <span class="pill s-${o.status}">${STATUS[o.status].icon} ${STATUS[o.status].label}</span>${flags.join('')}
        <button class="icon-btn" type="button" data-act="menu" data-id="${o.id}" aria-haspopup="menu" aria-label="More actions for order ${o.id}">···</button>
      </div>
      ${o.notes ? `<div class="t-note">${esc(o.notes)}</div>` : ''}
      ${o.status === 'cancelled' ? `<div class="t-note t-void">Cancelled: ${esc(o.cancelNote)}</div>` : ''}
      <div class="t-items">${members.map((m) => `
        ${o.group.length ? `<div class="t-seat">${esc(m)}</div>` : ''}
        ${(byMember[m] || []).map(([it, idx]) => `<button type="button" class="t-item${it.done ? ' is-done' : ''}" ${open ? `data-item="${idx}" data-id="${o.id}"` : 'disabled'} aria-pressed="${!!it.done}">
          <span class="t-qty">${it.qty}</span><span class="t-name">${esc(it.name)}</span></button>`).join('')}`).join('')}
      </div>
      <footer class="t-foot">${open
        ? `<span>${left} of ${o.items.length} left · ${o.serving}</span><span class="sub">${BANNER_NEXT[o.status]}</span>`
        : (o.status === 'completed' ? `<span>Picked up ${fmt(o.completedAt)}</span><button type="button" class="btn sm" data-recall data-id="${o.id}">↩ Recall</button>` : '<span>Cancelled</span>')}</footer>
    </article>`;
  }

  function renderB(now) {
    const openList = orders.filter((o) => o.status !== 'completed' && o.status !== 'cancelled')
      .sort((a, b) => a.placedAt - b.placedAt);
    const doneList = orders.filter((o) => o.status === 'completed' || o.status === 'cancelled')
      .sort((a, b) => (b.completedAt || b.placedAt) - (a.completedAt || a.placedAt));
    $('#cnt-open').textContent = openList.length;
    $('#cnt-done').textContent = doneList.length;
    document.querySelectorAll('[data-btab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.btab === bState.tab)));
    const list = bState.tab === 'open' ? openList : doneList;
    const rail = $('#rail');
    rail.style.setProperty('--cols', cfg.cols);
    rail.innerHTML = list.length ? list.map((o) => ticketHTML(o, now)).join('')
      : `<p class="rail-empty">${bState.tab === 'open' ? 'All caught up. No open tickets.' : 'No completed tickets yet.'}</p>`;

    $('#legend').innerHTML = cfg.colorBy === 'eta'
      ? `<span class="lg tone-green">On time</span><span class="lg tone-yellow">≤ ${AMBER_WITHIN_MIN}m to ETA</span><span class="lg tone-red">Past ETA</span><span class="lg tone-ready">Ready</span>`
      : `<span class="lg tone-green">&lt; ${cfg.yellow}m</span><span class="lg tone-yellow">${cfg.yellow}m+</span><span class="lg tone-red">${cfg.red}m+</span><span class="lg tone-ready">Ready</span>`;

    // All Day: items still to make on placed + in-prep tickets
    const counts = {};
    orders.filter(isActive).forEach((o) => o.items.forEach((i) => { if (!i.done) counts[i.name] = (counts[i.name] || 0) + i.qty; }));
    const rows = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const ad = $('#allday');
    ad.hidden = !cfg.allDay;
    document.querySelector('[data-allday-toggle]').setAttribute('aria-pressed', String(cfg.allDay));
    ad.innerHTML = `<header><h2>All Day</h2><span class="sub">Placed + In Prep</span></header>
      <ul>${rows.map(([name, n]) => `<li><button type="button" data-highlight="${esc(name)}" aria-pressed="${bState.highlight === name}" class="${bState.highlight === name ? 'is-on' : ''}">
        <span class="ad-n">${n}</span><span>${esc(name)}</span></button></li>`).join('') || '<li class="sub">Nothing left to make</li>'}</ul>
      ${bState.highlight ? '<button type="button" class="btn ghost sm" data-highlight="">Clear highlight</button>' : ''}`;
  }

  function tickB(now) {
    document.querySelectorAll('[data-timer]').forEach((el) => {
      const o = byId(+el.dataset.timer);
      if (!o) return;
      el.textContent = clockText(o, now);
      const card = el.closest('.ticket');
      const t = tone(o, now);
      if (!card.classList.contains(`tone-${t}`)) {
        card.className = card.className.replace(/tone-\S+/, `tone-${t}`);
      }
    });
  }

  function settingsModal() {
    openModal(`
      <form method="dialog" class="modal-body">
        <h2>Display settings</h2>
        <fieldset><legend>Columns</legend><div class="chips">${[4, 5, 6].map((n) => `<label class="chip"><input type="radio" name="cols" value="${n}" ${cfg.cols === n ? 'checked' : ''}/> ${n}</label>`).join('')}</div></fieldset>
        <fieldset><legend>Ticket color based on</legend><div class="chips">
          <label class="chip"><input type="radio" name="colorBy" value="elapsed" ${cfg.colorBy === 'elapsed' ? 'checked' : ''}/> Time since placed</label>
          <label class="chip"><input type="radio" name="colorBy" value="eta" ${cfg.colorBy === 'eta' ? 'checked' : ''}/> Time to pickup ETA</label></div></fieldset>
        <fieldset><legend>Timers (time since placed)</legend><div class="chips">
          <label class="chip">Yellow after <input class="num" type="number" name="yellow" min="1" max="60" value="${cfg.yellow}"/> min</label>
          <label class="chip">Red after <input class="num" type="number" name="red" min="2" max="90" value="${cfg.red}"/> min</label></div></fieldset>
        <footer><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Save</button></footer>
      </form>`, (dlg) => {
      const form = dlg.querySelector('form');
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const y = Math.max(1, +form.yellow.value || 10);
        const r = Math.max(y + 1, +form.red.value || 15);
        Object.assign(cfg, { cols: +form.cols.value, colorBy: form.colorBy.value, yellow: y, red: r });
        saveCfg();
        closeModal();
        renderAll();
      });
    });
  }

  function recall(id) {
    const o = byId(id);
    if (!o || o.status !== 'completed') return;
    const snap = snapshot(o);
    o.status = 'ready';
    delete o.completedAt;
    o.readyAt = new Date();
    o.history.push({ at: new Date(), text: 'Recalled to Ready' });
    renderAll();
    toast(`#${o.id} recalled`, () => restore(snap));
  }

  // ---- Toasts ----
  function toast(msg, undo) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button" class="btn ghost sm">Undo</button>' : ''}`;
    $('#toasts').appendChild(el);
    const kill = () => el.remove();
    if (undo) el.querySelector('button').addEventListener('click', () => { undo(); kill(); });
    setTimeout(kill, undo ? 6000 : 3500);
  }

  const snapshot = (o) => JSON.parse(JSON.stringify(o), (k, v) =>
    (['placedAt', 'eta', 'readyAt', 'completedAt', 'at'].includes(k) && v ? new Date(v) : v));
  function restore(snap) {
    const i = orders.findIndex((o) => o.id === snap.id);
    if (i > -1) orders[i] = snap;
    renderAll();
  }

  // ---- Actions ----
  function advance(id) {
    const o = byId(id);
    const nx = o && NEXT[o.status];
    if (!nx) return;
    const snap = snapshot(o);
    const now = new Date();
    o.status = nx.to;
    if (nx.to === 'ready') o.readyAt = now;
    if (nx.to === 'completed') o.completedAt = now;
    o.history.push({ at: now, text: nx.log });
    renderAll();
    toast(`#${o.id} → ${STATUS[nx.to].label}`, () => restore(snap));
  }

  const STEP_LOG = { placed: 'Moved back to Placed', prep: 'Prep started', ready: 'Marked ready', completed: 'Picked up' };
  function moveTo(id, to) {
    const o = byId(id);
    if (!o || o.status === to || o.status === 'cancelled' || !BOARD_COLS.includes(to)) return;
    const snap = snapshot(o);
    const now = new Date();
    const back = BOARD_COLS.indexOf(to) < BOARD_COLS.indexOf(o.status);
    o.status = to;
    if (to === 'ready' || to === 'completed') o.readyAt = o.readyAt || now;
    else delete o.readyAt;
    if (to === 'completed') o.completedAt = now; else delete o.completedAt;
    o.history.push({ at: now, text: back ? `Moved back to ${STATUS[to].label}` : STEP_LOG[to] });
    renderAll();
    toast(`#${o.id} → ${STATUS[to].label}`, () => restore(snap));
  }

  function simulateOrder() {
    const now = new Date();
    const id = Math.max(...orders.map((o) => o.id)) + 1;
    const o = window.KDS_DATA.makeOrder(+now, id, { placedAgo: 0 });
    orders.push(o);
    state.flash.add(id);
    setTimeout(() => { state.flash.delete(id); renderAll(); }, 4000);
    renderAll();
    toast(`New order #${id} from ${o.host}`);
  }

  // ---- Context menu ----
  function openMenu(id, anchor) {
    const o = byId(id);
    const m = $('#menu');
    const canDelay = isActive(o) && delaysUsed(o) < MAX_DELAYS;
    const delayHint = !isActive(o) ? 'Only before ready' : (canDelay ? '+5m / +10m' : 'Already used (max 1)');
    const canCancel = o.status !== 'completed' && o.status !== 'cancelled';
    m.innerHTML = `${VARIANT === 'b' ? '<button role="menuitem" type="button" data-menu="details">📋 Order details</button>' : ''}
      <button role="menuitem" type="button" data-menu="contact">💬 Contact Customer</button>
      <button role="menuitem" type="button" data-menu="delay" ${canDelay ? '' : 'disabled'}>⏱️ Push ETA Delay <span class="sub">${delayHint}</span></button>
      <button role="menuitem" type="button" data-menu="print">🏷️ Print Order Label</button>
      <hr />
      <button role="menuitem" type="button" class="danger" data-menu="cancel" ${canCancel ? '' : 'disabled'}>🛑 Cancel Order with Note</button>`;
    m.hidden = false;
    state.menuId = id;
    const r = anchor.getBoundingClientRect();
    const w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = `${Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8))}px`;
    m.style.top = `${r.bottom + h + 8 > window.innerHeight ? r.top - h - 4 : r.bottom + 4}px`;
    m.querySelector('button:not([disabled])').focus();
  }
  function closeMenu() { $('#menu').hidden = true; state.menuId = null; }

  // ---- Modals ----
  function openModal(html, onReady) {
    const dlg = $('#modal');
    dlg.innerHTML = html;
    dlg.showModal();
    onReady && onReady(dlg);
  }
  const closeModal = () => $('#modal').close();

  function delayModal(o) {
    openModal(`
      <form method="dialog" class="modal-body" id="delay-form">
        <h2>Push ETA for #${o.id}</h2>
        <p class="sub">Current ETA ${fmt(o.eta)}. Each order can be delayed once, and the customer will see the new time.</p>
        <fieldset><legend>Reason <span class="req">(required)</span></legend>
          <div class="chips">${DELAY_REASONS.map((r) => `<label class="chip"><input type="radio" name="reason" value="${esc(r)}" /> ${esc(r)}</label>`).join('')}</div>
        </fieldset>
        <fieldset><legend>Delay by</legend>
          <div class="chips">${[5, 10].map((m) => `<label class="chip"><input type="radio" name="mins" value="${m}" ${m === 5 ? 'checked' : ''} /> +${m} min</label>`).join('')}</div>
        </fieldset>
        <p class="preview" id="delay-preview"></p>
        <footer><button type="button" class="btn ghost" data-close>Cancel</button>
          <button type="submit" class="btn primary" id="delay-submit" disabled>Push ETA</button></footer>
      </form>`, (dlg) => {
      const form = dlg.querySelector('form');
      const sync = () => {
        const reason = form.reason.value, mins = +form.mins.value;
        dlg.querySelector('#delay-submit').disabled = !reason;
        dlg.querySelector('#delay-preview').textContent = reason
          ? `New ETA: ${fmt(new Date(+o.eta + mins * MIN))} (${reason})` : 'Pick a reason to continue.';
      };
      form.addEventListener('change', sync);
      sync();
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!form.reason.value || delaysUsed(o) >= MAX_DELAYS) return;
        const snap = snapshot(o);
        const mins = +form.mins.value;
        o.eta = new Date(+o.eta + mins * MIN);
        o.delay = { mins, reason: form.reason.value };
        o.history.push({ at: new Date(), text: `ETA pushed +${mins}m (${o.delay.reason})` });
        closeModal();
        renderAll();
        toast(`#${o.id} ETA pushed to ${fmt(o.eta)}`, () => restore(snap));
      });
    });
  }

  function cancelModal(o) {
    openModal(`
      <form method="dialog" class="modal-body">
        <h2>Cancel order #${o.id}?</h2>
        <p class="sub">${esc(o.host)}${o.group.length ? ` and ${o.group.length} others` : ''} will be notified with your note.</p>
        <div class="chips">${CANCEL_REASONS.map((r) => `<button type="button" class="chip" data-fill="${esc(r)}">${esc(r)}</button>`).join('')}</div>
        <label class="field"><span>Note to customer <span class="req">(required)</span></span>
          <textarea name="note" rows="3" placeholder="e.g. Out of stock: Miso Salmon"></textarea></label>
        <footer><button type="button" class="btn ghost" data-close>Keep order</button>
          <button type="submit" class="btn danger" id="cancel-submit" disabled>Cancel order</button></footer>
      </form>`, (dlg) => {
      const form = dlg.querySelector('form');
      const ta = form.note;
      const sync = () => { dlg.querySelector('#cancel-submit').disabled = !ta.value.trim(); };
      ta.addEventListener('input', sync);
      dlg.querySelectorAll('[data-fill]').forEach((b) => b.addEventListener('click', () => { ta.value = `${b.dataset.fill}: `; ta.focus(); sync(); }));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const note = ta.value.trim();
        if (!note) return;
        const snap = snapshot(o);
        o.status = 'cancelled';
        o.cancelNote = note;
        o.history.push({ at: new Date(), text: `Cancelled: ${note}` });
        closeModal();
        renderAll();
        toast(`#${o.id} cancelled`, () => restore(snap));
      });
      ta.focus();
    });
  }

  function labelModal(o) {
    openModal(`
      <div class="modal-body">
        <h2>Print order label</h2>
        <div class="label-preview">
          <div class="label-id">#${o.id}</div>
          <div class="strong">${esc(o.host)}${o.group.length ? ` +${o.group.length}` : ''}</div>
          <div>${esc(o.cafe)}</div>
          <div>${esc(o.station)} · Pickup Bay ${o.bay}</div>
          <div>ETA ${fmt(o.eta)} · ${o.trays} tray${o.trays === 1 ? '' : 's'} · ${esc(o.serving)}</div>
          ${o.notes ? `<div class="label-note">${esc(o.notes)}</div>` : ''}
        </div>
        <footer><button type="button" class="btn ghost" data-close>Close</button>
          <button type="button" class="btn primary" data-print>🖨️ Print</button></footer>
      </div>`, (dlg) => {
      dlg.querySelector('[data-print]').addEventListener('click', () => { closeModal(); toast(`Label for #${o.id} sent to printer (prototype)`); });
    });
  }

  function contactModal(o) {
    openModal(`
      <form method="dialog" class="modal-body">
        <h2>Contact ${esc(o.host)}</h2>
        <p class="sub">Order #${o.id}. The message goes to the host's app notifications.</p>
        <div class="chips">${['Your order is running a few minutes behind.', 'Your order is ready at Pickup Bay ' + o.bay + '.', 'Please confirm your pickup time.']
          .map((t) => `<button type="button" class="chip" data-fill="${esc(t)}">${esc(t)}</button>`).join('')}</div>
        <label class="field"><span>Message</span><textarea name="msg" rows="3"></textarea></label>
        <footer><button type="button" class="btn ghost" data-close>Cancel</button>
          <button type="submit" class="btn primary">Send</button></footer>
      </form>`, (dlg) => {
      const form = dlg.querySelector('form');
      dlg.querySelectorAll('[data-fill]').forEach((b) => b.addEventListener('click', () => { form.msg.value = b.dataset.fill; }));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!form.msg.value.trim()) return;
        o.history.push({ at: new Date(), text: `Message sent: “${form.msg.value.trim()}”` });
        closeModal();
        renderAll();
        toast(`Message sent to ${o.host} (prototype, nothing is sent)`);
      });
    });
  }

  // ---- Events ----
  document.addEventListener('click', (e) => {
    const t = e.target;
    const menuItem = t.closest('[data-menu]');
    if (menuItem) {
      const o = byId(state.menuId);
      closeMenu();
      if (menuItem.dataset.menu === 'details') { state.openId = o.id; renderAll(); return; }
      ({ contact: contactModal, delay: delayModal, print: labelModal, cancel: cancelModal })[menuItem.dataset.menu](o);
      return;
    }
    if (!t.closest('#menu')) closeMenu();

    if (VARIANT === 'b') {
      const bump = t.closest('[data-bump]');
      if (bump) { advance(+bump.dataset.id); return; }
      const item = t.closest('[data-item]');
      if (item) { const it = byId(+item.dataset.id).items[+item.dataset.item]; it.done = !it.done; renderAll(); return; }
      const rc = t.closest('[data-recall]');
      if (rc) { recall(+rc.dataset.id); return; }
      const bt = t.closest('[data-btab]');
      if (bt) { bState.tab = bt.dataset.btab; renderAll(); return; }
      if (t.closest('[data-allday-toggle]')) { cfg.allDay = !cfg.allDay; saveCfg(); renderAll(); return; }
      if (t.closest('[data-settings]')) { settingsModal(); return; }
      const hl = t.closest('[data-highlight]');
      if (hl) { bState.highlight = hl.dataset.highlight && hl.dataset.highlight !== bState.highlight ? hl.dataset.highlight : null; renderAll(); return; }
    }
    const act = t.closest('[data-act]');
    if (act) {
      const id = +act.dataset.id;
      if (act.dataset.act === 'advance') advance(id);
      else if (act.dataset.act === 'menu') { if (state.menuId === id) closeMenu(); else openMenu(id, act); }
      else if (act.dataset.act === 'close-drawer') { state.openId = null; renderAll(); }
      return;
    }
    const tab = t.closest('[data-tab]');
    if (tab) { state.tab = tab.dataset.tab; renderAll(); return; }
    if (t.closest('[data-close]')) { closeModal(); return; }
    if (t.id === 'scrim') { state.openId = null; renderAll(); return; }
    const view = t.closest('[data-view]');
    if (view) {
      state.view = view.dataset.view;
      try { localStorage.setItem(VIEW_KEY, state.view); } catch (err) { /* storage blocked */ }
      renderAll();
      return;
    }
    const row = t.closest('tr.row, .card');
    if (row) { state.openId = +row.dataset.id; renderAll(); }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('#menu').hidden) { closeMenu(); return; }
      if (state.openId != null && !$('#modal').open) { state.openId = null; renderAll(); }
    }
    if (e.key === 'Enter' && e.target.matches('tr.row, .card')) { state.openId = +e.target.dataset.id; renderAll(); }
  });

  // Drag and drop on the board
  const board = $('#board') || document.createElement('div');
  board.addEventListener('dragstart', (e) => {
    const card = e.target.closest && e.target.closest('.card');
    if (!card) return;
    state.dragId = +card.dataset.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', card.dataset.id);
    card.classList.add('dragging');
  });
  board.addEventListener('dragend', () => {
    state.dragId = null;
    board.querySelectorAll('.dragging, .drop-ok').forEach((el) => el.classList.remove('dragging', 'drop-ok'));
  });
  board.addEventListener('dragover', (e) => {
    const col = e.target.closest('.col');
    if (!col || state.dragId == null) return;
    e.preventDefault();
    board.querySelectorAll('.drop-ok').forEach((el) => el !== col && el.classList.remove('drop-ok'));
    col.classList.add('drop-ok');
  });
  board.addEventListener('drop', (e) => {
    const col = e.target.closest('.col');
    if (!col || state.dragId == null) return;
    e.preventDefault();
    const id = state.dragId;
    state.dragId = null;
    moveTo(id, col.dataset.col);
  });

  $('#search')?.addEventListener('input', (e) => { state.q = e.target.value; renderAll(); });
  $('#btn-sim').addEventListener('click', simulateOrder);
  $('#btn-reset')?.addEventListener('click', () => {
    orders = window.KDS_DATA.seed(new Date());
    Object.assign(state, { tab: 'all', q: '', openId: null });
    if ($('#search')) $('#search').value = '';
    closeMenu();
    renderAll();
    toast('Demo data reset');
  });

  // Live timers. Skip re-render while a menu or modal is open so it doesn't jump.
  setInterval(() => {
    if (!$('#menu').hidden || $('#modal').open || state.dragId != null) return;
    renderAll();
  }, 15000);
  setInterval(() => {
    const now = new Date();
    $('#clock').textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
    if (VARIANT === 'b') tickB(now);
  }, 1000);

  renderAll();
})();
