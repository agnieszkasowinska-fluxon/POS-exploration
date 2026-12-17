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

  // ---- Variant C (expo / prep stations) state ----
  const STATIONS = ['Station A', 'Station B', 'Station C'];
  const C_WARN_MIN = 8, C_LATE_MIN = 12, C_RECENT_MIN = 30;
  const cState = { screen: 'expo', sel: null, selItem: null, recent: false, allDay: false, recallStack: [] };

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
      <td><div class="strong">${itemCount(o)} Item${itemCount(o) === 1 ? '' : 's'} · ${o.trays} Tray${o.trays === 1 ? '' : 's'}${removedCount(o) ? ` <span class="rm-tag">${removedCount(o)} removed</span>` : ''}</div>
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
      <div class="card-items"><span class="strong">${itemCount(o)} Item${itemCount(o) === 1 ? '' : 's'} · ${o.trays} Tray${o.trays === 1 ? '' : 's'}</span>${removedCount(o) ? ` <span class="rm-tag">${removedCount(o)} removed</span>` : ''}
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
              <ul class="items">${(byMember[m] || []).map((i) => `<li><span class="qty">${i.qty}×</span> ${esc(i.name)}</li>`).join('')}${removedOf(o, m).map((r) => `<li class="rm-item"><span class="qty">${r.qty}×</span> <s>${esc(r.name)}</s> <span class="rm-tag">Removed · ${esc(r.reason)}</span></li>`).join('')}</ul>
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
    if (VARIANT === 'c') { renderC(now); renderDrawer(now); return; }
    if (VARIANT === 'd') { renderD(now); renderDrawer(now); return; }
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

  // Prototype E: a bar under the banner that drains from full (just placed) to empty (red timer).
  const IS_E = document.body.classList.contains('ve');
  const TIMED = new Set(['placed', 'prep']);
  const barPct = (o, now) => Math.max(0, Math.min(100, 100 - ((now - o.placedAt) / MIN / cfg.red) * 100));
  function barHTML(o, now) {
    if (!IS_E || !TIMED.has(o.status)) return '';
    return `<span class="b-bar" aria-hidden="true"><span class="b-bar-fill" data-bar="${o.id}" style="width:${barPct(o, now).toFixed(1)}%"></span></span>`;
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
        ${barHTML(o, now)}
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
          <span class="t-qty">${it.qty}</span><span class="t-name">${esc(it.name)}</span></button>`).join('')}
        ${removedOf(o, m).map((r) => `<div class="t-item t-removed"><span class="t-qty">${r.qty}</span><span class="t-name">${esc(r.name)}</span><span class="rm-tag">Removed</span></div>`).join('')}`).join('')}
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

    // Prototype E has no legend in the header; its colour key lives in Settings instead.
    const lgEl = $('#legend');
    if (lgEl) lgEl.innerHTML = legendHTML(cfg);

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
    document.querySelectorAll('[data-bar]').forEach((el) => {
      const o = byId(+el.dataset.bar);
      if (o) el.style.width = `${barPct(o, now).toFixed(1)}%`;
    });
  }

  const legendHTML = (c) => (c.colorBy === 'eta'
    ? `<span class="lg tone-green">On time</span><span class="lg tone-yellow">≤ ${AMBER_WITHIN_MIN}m to ETA</span><span class="lg tone-red">Past ETA</span><span class="lg tone-ready">Ready</span>`
    : `<span class="lg tone-green">&lt; ${c.yellow}m</span><span class="lg tone-yellow">${c.yellow}m+</span><span class="lg tone-red">${c.red}m+</span><span class="lg tone-ready">Ready</span>`);

  function settingsModal() {
    openModal(`
      <form method="dialog" class="modal-body">
        <h2>Display settings</h2>
        <fieldset><legend>Columns</legend><div class="chips">${[4, 5, 6].map((n) => `<label class="chip"><input type="radio" name="cols" value="${n}" ${cfg.cols === n ? 'checked' : ''}/> ${n}</label>`).join('')}</div></fieldset>
        <fieldset><legend>Ticket color based on</legend><div class="chips">
          <label class="chip"><input type="radio" name="colorBy" value="elapsed" ${cfg.colorBy === 'elapsed' ? 'checked' : ''}/> Time since placed</label>
          <label class="chip"><input type="radio" name="colorBy" value="eta" ${cfg.colorBy === 'eta' ? 'checked' : ''}/> Time to pickup ETA</label></div></fieldset>
        <fieldset><legend>Timers (time since placed)</legend>
          ${$('#legend') ? '' : `<div class="vb-legend set-key" data-legend-preview aria-live="polite" aria-label="Ticket colour key">${legendHTML(cfg)}</div>`}
          <div class="chips">
          <label class="chip">Yellow after <input class="num" type="number" name="yellow" min="1" max="60" value="${cfg.yellow}"/> min</label>
          <label class="chip">Red after <input class="num" type="number" name="red" min="2" max="90" value="${cfg.red}"/> min</label></div></fieldset>
        <footer><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Save</button></footer>
      </form>`, (dlg) => {
      const form = dlg.querySelector('form');
      const prev = dlg.querySelector('[data-legend-preview]');
      if (prev) form.addEventListener('input', () => {
        const y = Math.max(1, +form.yellow.value || 10);
        prev.innerHTML = legendHTML({ colorBy: form.colorBy.value, yellow: y, red: Math.max(y + 1, +form.red.value || 15) });
      });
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

  // ---- Render: variant C ----
  const isExpo = () => cState.screen === 'expo';
  const recentAt = (o) => (isExpo() ? o.completedAt : o.readyAt);
  function cAge(o, now) {
    if (o.status === 'completed') return 'done';
    if (o.status === 'ready') return isExpo() ? (isUncollected(o, now) ? 'late' : 'ready') : 'done';
    const e = (now - o.placedAt) / MIN;
    return e >= C_LATE_MIN ? 'late' : e >= C_WARN_MIN ? 'warn' : 'ok';
  }
  function cAgeText(o, now) {
    const sec = Math.max(0, Math.floor((now - o.placedAt) / 1000));
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }
  function cTickets(now) {
    const recentOk = (o) => { const t = recentAt(o); return t && now - t <= C_RECENT_MIN * MIN; };
    let list;
    if (isExpo()) {
      list = orders.filter((o) => ['placed', 'prep', 'ready'].includes(o.status) || (cState.recent && o.status === 'completed' && recentOk(o)));
    } else {
      list = orders.filter((o) => o.station === cState.screen &&
        (isActive(o) || (cState.recent && o.status === 'ready' && recentOk(o))));
    }
    const rank = (o) => (o.status === 'completed' || (!isExpo() && o.status === 'ready') ? 1 : 0);
    return list.sort((a, b) => rank(a) - rank(b) || a.placedAt - b.placedAt);
  }
  function cFulfillLabel(o) {
    if (isExpo()) return o.status === 'ready' ? 'Fulfill (picked up)' : null;
    return isActive(o) ? 'Fulfill (mark ready)' : null;
  }

  function cTicketHTML(o, now) {
    const age = cAge(o, now);
    const fulfilled = o.status === 'completed' || (!isExpo() && o.status === 'ready');
    const sel = cState.sel === o.id;
    const byMember = {};
    o.items.forEach((it, idx) => { (byMember[it.member] = byMember[it.member] || []).push([it, idx]); });
    const members = [o.host, ...o.group];
    const done = o.items.filter((i) => i.done).length;
    const badges = [];
    if (isDelayed(o, now)) badges.push('<span class="flag f-red">⏱️ Delayed</span>');
    if (isUncollected(o, now)) badges.push('<span class="flag f-red">⚠️ Uncollected</span>');
    if (o.delay) badges.push(`<span class="ct-badge">ETA +${o.delay.mins}m · ${esc(o.delay.reason)}</span>`);
    let foot = '';
    if (isExpo()) {
      foot = o.status === 'ready' ? `<footer class="ct-foot ok">✓ Ready · Pickup Bay ${o.bay}</footer>`
        : o.status === 'completed' ? `<footer class="ct-foot">Picked up ${fmt(o.completedAt)}</footer>`
          : `<footer class="ct-foot">In kitchen · ${esc(o.station)} · ${done}/${o.items.length} items done</footer>`;
    } else if (fulfilled) {
      foot = `<footer class="ct-foot">Fulfilled ${fmt(o.readyAt)}</footer>`;
    }
    return `<article class="ct age-${age}${sel ? ' sel' : ''}${fulfilled ? ' fulfilled' : ''}${state.flash.has(o.id) ? ' r-new' : ''}" data-cid="${o.id}" tabindex="0"
        aria-label="Order ${o.id}, ${esc(o.host)}. Tap to select, double tap to fulfill" aria-selected="${sel}">
      <header class="ct-head">
        <div class="ct-row"><span class="ct-num">#${o.id}</span><span class="ct-age" data-ctimer="${o.id}">${fulfilled ? 'Done' : cAgeText(o, now)}</span></div>
        <div class="ct-row ct-sub"><span>Pickup · ${esc(o.host)}${o.group.length ? ` +${o.group.length}` : ''}</span><span>Due ${fmt(o.eta)}</span></div>
      </header>
      ${badges.length ? `<div class="ct-badges">${badges.join('')}</div>` : ''}
      ${o.notes ? `<div class="ct-note">${esc(o.notes)}</div>` : ''}
      <ul class="ct-items">${members.map((m) => `
        ${o.group.length ? `<li class="ct-seat">${esc(m)}</li>` : ''}
        ${(byMember[m] || []).map(([it, idx]) => `<li><button type="button" class="ct-item${it.done ? ' is-done' : ''}${sel && cState.selItem === idx ? ' is-sel' : ''}" data-citem="${idx}" data-id="${o.id}">
          <span class="ct-check" aria-hidden="true">${it.done ? '✓' : ''}</span><span class="t-qty">${it.qty}</span><span>${esc(it.name)}</span></button></li>`).join('')}
        ${removedOf(o, m).map((r) => `<li class="ct-removed"><span class="ct-check" aria-hidden="true">✕</span><span class="t-qty">${r.qty}</span><s>${esc(r.name)}</s><span class="rm-tag">Removed</span></li>`).join('')}`).join('')}
      </ul>
      ${foot}
    </article>`;
  }

  function renderC(now) {
    $('#stations').innerHTML = [['expo', 'Expo'], ...STATIONS.map((st) => [st, st])].map(([key, label]) => {
      const n = key === 'expo' ? orders.filter((o) => ['placed', 'prep', 'ready'].includes(o.status)).length
        : orders.filter((o) => o.station === key && isActive(o)).length;
      return `<button role="tab" type="button" data-screen="${esc(key)}" aria-selected="${cState.screen === key}">${label}<span class="count">${n}</span></button>`;
    }).join('');
    document.querySelector('[data-recent]').setAttribute('aria-pressed', String(cState.recent));
    document.querySelector('[data-cview]').setAttribute('aria-pressed', String(cState.allDay));
    document.querySelector('[data-recall-last]').disabled = !cState.recallStack.length;
    $('#hint').textContent = cState.allDay
      ? `All Day: items still to make on ${isExpo() ? 'all stations' : cState.screen}. Tap a dish to see its tickets.`
      : isExpo()
        ? 'Expo: tickets turn green when the station marks them ready. Double tap a ready ticket to fulfill it as picked up.'
        : `${cState.screen}: tap an item to select it, double tap a ticket to fulfill it (mark ready).`;
    const grid = $('#cgrid');
    if (cState.allDay) {
      const counts = {};
      orders.filter((o) => isActive(o) && (isExpo() || o.station === cState.screen))
        .forEach((o) => o.items.forEach((i) => { if (!i.done) counts[i.name] = (counts[i.name] || 0) + i.qty; }));
      const rows = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      grid.className = 'vc-grid vc-allday';
      grid.innerHTML = rows.length ? rows.map(([name, n]) => `<button type="button" class="ad-tile" data-adfilter="${esc(name)}"><span class="ad-big">${n}</span><span>${esc(name)}</span></button>`).join('')
        : '<p class="rail-empty">Nothing left to make.</p>';
    } else {
      const list = cTickets(now);
      grid.className = 'vc-grid';
      grid.innerHTML = list.length ? list.map((o) => cTicketHTML(o, now)).join('') : '<p class="rail-empty">No tickets on this screen.</p>';
    }
    renderCBar();
  }

  function renderCBar() {
    const bar = $('#cbar');
    const o = cState.sel != null ? byId(cState.sel) : null;
    if (!o || cState.allDay) { bar.hidden = true; bar.innerHTML = ''; return; }
    const label = cFulfillLabel(o);
    const it = cState.selItem != null ? o.items[cState.selItem] : null;
    const canItem = !isExpo() && isActive(o) && it && !it.done;
    const canUnfulfill = o.status === 'completed' || (!isExpo() && o.status === 'ready');
    bar.hidden = false;
    bar.innerHTML = `
      <span class="cb-title">#${o.id}${it ? ` · ${esc(it.name)}` : ''}</span>
      ${label ? `<button type="button" class="btn primary" data-cfulfill="${o.id}">✓ ${label}</button>` : ''}
      ${!isExpo() && isActive(o) ? `<button type="button" class="btn" data-citemfulfill="${o.id}" ${canItem ? '' : 'disabled'}>Fulfill item</button>` : ''}
      ${!isExpo() && o.status === 'placed' ? `<button type="button" class="btn" data-cstart="${o.id}">Start prep</button>` : ''}
      ${canUnfulfill ? `<button type="button" class="btn" data-cunfulfill="${o.id}">↩ Unfulfill</button>` : ''}
      ${isExpo() && isActive(o) ? '<span class="sub">Waiting on station</span>' : ''}
      <button type="button" class="btn" data-cdetails="${o.id}">Order details</button>
      <button type="button" class="btn" data-act="menu" data-id="${o.id}" aria-haspopup="menu">··· More</button>
      <button type="button" class="btn ghost" data-cdeselect>✕</button>`;
  }

  function cFulfill(id) {
    const o = byId(id);
    if (!o || !cFulfillLabel(o)) return;
    const snap = snapshot(o);
    const now = new Date();
    if (isExpo()) {
      o.status = 'completed'; o.completedAt = now;
      o.history.push({ at: now, text: 'Fulfilled at Expo (picked up)' });
    } else {
      o.status = 'ready'; o.readyAt = now;
      o.items.forEach((i) => { i.done = true; });
      o.history.push({ at: now, text: `Fulfilled at ${o.station} (ready)` });
    }
    cState.recallStack.push(o.id);
    cState.sel = null; cState.selItem = null;
    renderAll();
    toast(`#${o.id} fulfilled`, () => { restore(snap); cState.recallStack = cState.recallStack.filter((x) => x !== o.id); renderAll(); });
  }

  function cFulfillItem(id) {
    const o = byId(id);
    const it = o && o.items[cState.selItem];
    if (!it || it.done || !isActive(o)) return;
    const now = new Date();
    it.done = true;
    if (o.status === 'placed') { o.status = 'prep'; o.history.push({ at: now, text: 'Prep started' }); }
    if (o.items.every((i) => i.done)) { cFulfill(id); return; }
    const next = o.items.findIndex((i) => !i.done);
    cState.selItem = next > -1 ? next : null;
    renderAll();
  }

  function cUnfulfill(id) {
    const o = byId(id);
    if (!o) return;
    const now = new Date();
    if (o.status === 'completed') { o.status = 'ready'; delete o.completedAt; o.readyAt = o.readyAt || now; o.history.push({ at: now, text: 'Unfulfilled at Expo (back to ready)' }); }
    else if (o.status === 'ready') { o.status = 'prep'; delete o.readyAt; o.history.push({ at: now, text: `Unfulfilled at ${o.station} (back to prep)` }); }
    else return;
    cState.recallStack = cState.recallStack.filter((x) => x !== id);
    renderAll();
    toast(`#${o.id} back on the screen`);
  }

  function tickC(now) {
    document.querySelectorAll('[data-ctimer]').forEach((el) => {
      const o = byId(+el.dataset.ctimer);
      if (!o || el.textContent === 'Done') return;
      el.textContent = cAgeText(o, now);
      const card = el.closest('.ct');
      const a = cAge(o, now);
      if (!card.classList.contains(`age-${a}`)) card.className = card.className.replace(/age-\S+/, `age-${a}`);
    });
  }

  // ---- Render: variant D (Clover-inspired: paged tickets, levels, item routing, bump bar) ----
  const D_PER_PAGE = 8, D_LATE_MIN = 12;
  const D_LEVELS = [['prep', 'Level 1 · Prep'], ['expo', 'Level 2 · Expo']];
  const D_STATUS = { placed: 'New', prep: 'Preparing', ready: 'Ready', completed: 'Picked up', cancelled: 'Void' };
  const dState = { level: 'prep', route: 'all', page: 0, sel: 0, bumped: [] };
  const routeOf = (name) => (window.KDS_DATA.MENU_INFO[name] || {}).station || 'Station A';
  const routed = (it) => dState.route === 'all' || routeOf(it.name) === dState.route;
  function dTone(o, now) {
    if (o.status === 'completed') return 'done';
    if (o.status === 'ready') return dState.level === 'expo' && isUncollected(o, now) ? 'late' : 'ready';
    if (now - o.placedAt >= D_LATE_MIN * MIN || now > o.eta) return 'late';
    return o.status === 'placed' ? 'new' : 'cook';
  }
  function dTickets() {
    const list = dState.level === 'prep'
      ? orders.filter((o) => isActive(o) && o.items.some(routed))
      : orders.filter((o) => ['placed', 'prep', 'ready'].includes(o.status));
    return list.sort((a, b) => a.placedAt - b.placedAt);
  }
  function dPageList() {
    const all = dTickets();
    const pages = Math.max(1, Math.ceil(all.length / D_PER_PAGE));
    dState.page = Math.min(dState.page, pages - 1);
    const list = all.slice(dState.page * D_PER_PAGE, (dState.page + 1) * D_PER_PAGE);
    dState.sel = Math.max(0, Math.min(dState.sel, list.length - 1));
    return { all, list, pages };
  }
  function dAction(o) {
    if (dState.level === 'prep') return o.status === 'placed' ? 'Start' : o.status === 'prep' ? 'Bump · Ready' : null;
    return o.status === 'ready' ? 'Bump · Picked up' : null;
  }
  function dTicketHTML(o, pos, now) {
    const tone = dTone(o, now);
    const sel = pos === dState.sel;
    const shown = [], hidden = [];
    o.items.forEach((it, idx) => (routed(it) || dState.level === 'expo' ? shown : hidden).push([it, idx]));
    const act = dAction(o);
    const canItem = dState.level === 'prep' && isActive(o);
    const progress = dState.level === 'expo' ? STATIONS.map((st) => {
      const its = o.items.filter((i) => routeOf(i.name) === st);
      if (!its.length) return '';
      const d = o.status === 'ready' ? its.length : its.filter((i) => i.done).length;
      return `<span class="dt-prog${d === its.length ? ' ok' : ''}">${esc(st.replace('Station ', ''))} ${d}/${its.length}</span>`;
    }).join('') : '';
    return `<article class="dt tone-${tone}${sel ? ' sel' : ''}${state.flash.has(o.id) ? ' r-new' : ''}" data-did="${o.id}" data-pos="${pos}"
        aria-label="Ticket ${pos + 1}, order ${o.id}, ${D_STATUS[o.status]}" aria-current="${sel}">
      <header class="dt-head">
        <span class="dt-pos" aria-hidden="true">${pos + 1}</span>
        <span class="dt-num">#${o.id}</span>
        <span class="dt-time" data-dtimer="${o.id}">${cAgeText(o, now)}</span>
        <span class="dt-sub">${esc(o.host)}${o.group.length ? ` +${o.group.length}` : ''} · Pickup Bay ${o.bay}</span>
        <span class="dt-state">${D_STATUS[o.status]}</span>
      </header>
      ${o.notes ? `<div class="dt-note">${esc(o.notes)}</div>` : ''}
      ${o.delay ? `<div class="dt-note muted">ETA +${o.delay.mins}m · ${esc(o.delay.reason)}</div>` : ''}
      ${progress ? `<div class="dt-progs">${progress}</div>` : ''}
      <ul class="dt-items">${shown.map(([it, idx]) => `<li><button type="button" class="dt-item${it.done ? ' is-done' : ''}" ${canItem ? `data-ditem="${idx}" data-id="${o.id}"` : 'disabled'} aria-pressed="${!!it.done}">
          <span class="t-qty">${it.qty}</span><span class="dt-name">${esc(it.name)}</span>${dState.route === 'all' ? `<span class="dt-rt">${esc(routeOf(it.name).replace('Station ', ''))}</span>` : ''}</button></li>`).join('')}
        ${(o.removed || []).map((r) => `<li class="dt-removed"><span class="t-qty">${r.qty}</span><s>${esc(r.name)}</s><span class="rm-tag">Removed</span></li>`).join('')}
        ${hidden.length ? `<li class="dt-other">+${hidden.reduce((n, [i]) => n + i.qty, 0)} item${hidden.length === 1 && hidden[0][0].qty === 1 ? '' : 's'} at other stations</li>` : ''}
      </ul>
      <footer class="dt-foot">${act ? `<button type="button" class="dt-bump" data-dbump="${o.id}">${act}</button>` : `<span>${o.status === 'ready' ? 'Waiting for expo' : 'Waiting on kitchen'}</span>`}
        <button type="button" class="dt-more" data-act="menu" data-id="${o.id}" aria-haspopup="menu" aria-label="More actions for order ${o.id}">···</button></footer>
    </article>`;
  }
  function renderD(now) {
    const { all, list, pages } = dPageList();
    $('#levels').innerHTML = D_LEVELS.map(([k, label]) => {
      const n = k === 'prep' ? orders.filter(isActive).length : orders.filter((o) => o.status === 'ready').length;
      return `<button role="tab" type="button" data-level="${k}" aria-selected="${dState.level === k}">${label}<span class="count">${n}${k === 'expo' ? ' ready' : ''}</span></button>`;
    }).join('');
    const routes = $('#routes');
    routes.hidden = dState.level !== 'prep';
    routes.innerHTML = '<span class="vd-lbl">Items for</span>' + [['all', 'All stations'], ...STATIONS.map((s) => [s, s])].map(([k, label]) =>
      `<button type="button" data-route="${esc(k)}" aria-pressed="${dState.route === k}">${label}</button>`).join('');

    const doneToday = orders.filter((o) => o.readyAt);
    const avg = doneToday.length ? doneToday.reduce((n, o) => n + (o.readyAt - o.placedAt), 0) / doneToday.length / MIN : 0;
    const onTime = doneToday.length ? Math.round(100 * doneToday.filter((o) => o.readyAt <= o.eta).length / doneToday.length) : 100;
    const late = orders.filter((o) => isActive(o) && dTone(o, now) === 'late').length;
    $('#stats').innerHTML = `
      <div class="st"><span>Open</span><b>${orders.filter(isActive).length}</b></div>
      <div class="st${late ? ' bad' : ''}"><span>Late</span><b>${late}</b></div>
      <div class="st"><span>Avg prep time</span><b>${avg.toFixed(1)} min</b></div>
      <div class="st"><span>Ready on time</span><b>${onTime}%</b></div>
      <div class="st"><span>Picked up</span><b>${orders.filter((o) => o.status === 'completed').length}</b></div>
      <div class="vd-legend"><span class="lg tone-new">New</span><span class="lg tone-cook">Preparing</span><span class="lg tone-ready">Ready</span><span class="lg tone-late">Late (${D_LATE_MIN}m+ or past ETA)</span></div>`;

    $('#dgrid').innerHTML = list.length ? list.map((o, i) => dTicketHTML(o, i, now)).join('')
      : `<p class="rail-empty">${dState.level === 'prep' ? 'No open tickets for this station.' : 'Nothing at expo yet.'}</p>`;

    const o = list[dState.sel];
    const act = o && dAction(o);
    const k = (key, label, attrs, extra = '') => `<button type="button" class="bk ${extra}" ${attrs}><kbd>${key}</kbd><span>${label}</span></button>`;
    $('#bumpbar').innerHTML =
      k('←', 'Prev', `data-dnav="-1" ${list.length ? '' : 'disabled'}`) +
      k('→', 'Next', `data-dnav="1" ${list.length ? '' : 'disabled'}`) +
      k('Enter', act || 'Bump', `${act ? `data-dbump="${o.id}"` : 'disabled'}`, 'bk-bump') +
      k('R', 'Recall', `data-drecall ${dState.bumped.some((b) => b.level === dState.level) ? '' : 'disabled'}`) +
      k('D', 'Details', `${o ? `data-ddetails="${o.id}"` : 'disabled'}`) +
      `<span class="bk-page">Page ${dState.page + 1} of ${pages} · ${all.length} ticket${all.length === 1 ? '' : 's'}</span>` +
      k('PgUp', 'Page', `data-dpage="-1" ${dState.page > 0 ? '' : 'disabled'}`) +
      k('PgDn', 'Page', `data-dpage="1" ${dState.page < pages - 1 ? '' : 'disabled'}`);
  }
  function dBump(id) {
    const o = byId(id);
    if (!o || !dAction(o)) return;
    if (o.status !== 'placed') dState.bumped.push({ id, level: dState.level });
    advance(id);
  }
  function dRecall() {
    let i = -1;
    for (let j = dState.bumped.length - 1; j >= 0; j--) if (dState.bumped[j].level === dState.level) { i = j; break; }
    if (i < 0) { toast('Nothing to recall on this level'); return; }
    const { id } = dState.bumped.splice(i, 1)[0];
    const o = byId(id);
    if (!o) return;
    if (dState.level === 'expo') {
      // Keep the original ready time so prep metrics are not skewed by a recall.
      if (o.status !== 'completed') { toast(`#${id} has already moved on`); return; }
      const snap = snapshot(o);
      o.status = 'ready';
      delete o.completedAt;
      o.history.push({ at: new Date(), text: 'Recalled to Ready' });
      renderAll();
      toast(`#${o.id} recalled to Ready`, () => restore(snap));
      return;
    }
    if (o.status !== 'ready') { toast(`#${id} has already moved on`); return; }
    const snap = snapshot(o);
    o.status = 'prep';
    delete o.readyAt;
    o.history.push({ at: new Date(), text: 'Recalled to Preparing' });
    renderAll();
    toast(`#${o.id} recalled to Preparing`, () => restore(snap));
  }
  function dNav(step) {
    const { list, pages } = dPageList();
    const n = dState.sel + step;
    if (n >= list.length && dState.page < pages - 1) { dState.page++; dState.sel = 0; }
    else if (n < 0 && dState.page > 0) { dState.page--; dState.sel = D_PER_PAGE - 1; }
    else dState.sel = Math.max(0, Math.min(n, list.length - 1));
    renderAll();
  }
  function tickD(now) {
    document.querySelectorAll('[data-dtimer]').forEach((el) => {
      const o = byId(+el.dataset.dtimer);
      if (!o) return;
      el.textContent = cAgeText(o, now);
      const card = el.closest('.dt'), t = dTone(o, now);
      if (!card.classList.contains(`tone-${t}`)) card.className = card.className.replace(/tone-\S+/, `tone-${t}`);
    });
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
    if (pause) { toast('New orders are paused. Resume to receive orders again.'); return; }
    const now = new Date();
    const id = Math.max(...orders.map((o) => o.id)) + 1;
    const o = window.KDS_DATA.makeOrder(+now, id, { placedAgo: 0, avoid: window.KDS_DATA.soldOut() });
    orders.push(o);
    state.flash.add(id);
    setTimeout(() => { state.flash.delete(id); renderAll(); }, 4000);
    renderAll();
    toast(`New order #${id} from ${o.host}`);
  }

  // ---- Pause new orders ----
  // Shared across variants through localStorage, so pausing in A also shows as paused in B and C.
  const PAUSE_KEY = 'kds-pause';
  const PAUSE_REASONS = ['Kitchen at capacity', 'Out of key ingredients', 'Short-staffed', 'Equipment issue'];
  let pause = null; // { since, until (ms or null = until resumed), reason }
  const loadPause = () => {
    try { pause = JSON.parse(localStorage.getItem(PAUSE_KEY) || 'null'); } catch (e) { pause = null; }
    if (pause && pause.until && pause.until <= Date.now()) pause = null;
  };
  const savePause = () => {
    try { pause ? localStorage.setItem(PAUSE_KEY, JSON.stringify(pause)) : localStorage.removeItem(PAUSE_KEY); } catch (e) { /* storage blocked */ }
  };
  const mmss = (ms) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
  function renderPause(now = Date.now()) {
    const on = !!pause;
    document.querySelectorAll('[data-pause]').forEach((b) => b.setAttribute('aria-checked', String(on)));
    const banner = $('#pause-banner');
    banner.hidden = !on;
    const sim = $('#btn-sim');
    sim.disabled = on;
    sim.title = on ? 'New orders are paused' : '';
    if (!on) return;
    const why = pause.reason ? ` · ${pause.reason}` : '';
    $('#pause-text').textContent = pause.until
      ? `New orders paused${why}. Resumes at ${fmt(new Date(pause.until))} (${mmss(pause.until - now)} left). Orders already in the queue are not affected.`
      : `New orders paused${why}, until you resume. Orders already in the queue are not affected.`;
  }
  function resumeOrders(auto) {
    if (!pause) return;
    pause = null;
    savePause();
    renderPause();
    toast(auto ? 'Pause ended. New orders are coming in again.' : 'New orders resumed');
  }
  function pauseModal() {
    openModal(`
      <form method="dialog" class="modal-body" id="pause-form">
        <h2>Pause new orders?</h2>
        <p class="sub">Customers can't place new orders while paused. Orders already in the queue stay on screen and can be worked as usual.</p>
        <fieldset><legend>Pause for</legend>
          <div class="chips">${[[15, '15 min'], [30, '30 min'], [60, '1 hour'], [0, 'Until I resume']].map(([v, l]) =>
            `<label class="chip"><input type="radio" name="mins" value="${v}" ${v === 30 ? 'checked' : ''} /> ${l}</label>`).join('')}</div>
        </fieldset>
        <fieldset><legend>Reason <span class="sub">(optional)</span></legend>
          <div class="chips">${PAUSE_REASONS.map((r) => `<label class="chip"><input type="radio" name="reason" value="${esc(r)}" /> ${esc(r)}</label>`).join('')}</div>
        </fieldset>
        <p class="preview" id="pause-preview"></p>
        <footer><button type="button" class="btn ghost" data-close>Keep accepting</button>
          <button type="submit" class="btn primary">Pause orders</button></footer>
      </form>`, (dlg) => {
      const form = dlg.querySelector('form');
      const sync = () => {
        const mins = +form.mins.value;
        dlg.querySelector('#pause-preview').textContent = mins
          ? `Orders resume automatically at ${fmt(new Date(Date.now() + mins * MIN))}.`
          : 'Orders stay paused until someone taps Resume.';
      };
      form.addEventListener('change', sync);
      sync();
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const mins = +form.mins.value;
        pause = { since: Date.now(), until: mins ? Date.now() + mins * MIN : null, reason: form.reason.value || '' };
        savePause();
        closeModal();
        renderPause();
        toast(mins ? `New orders paused for ${mins >= 60 ? '1 hour' : mins + ' min'}` : 'New orders paused until you resume');
      });
    });
  }
  document.querySelectorAll('[data-pause]').forEach((b) => b.addEventListener('click', () => (pause ? resumeOrders(false) : pauseModal())));
  $('#pause-banner [data-resume]').addEventListener('click', () => resumeOrders(false));
  window.addEventListener('storage', (e) => { if (e.key === PAUSE_KEY) { loadPause(); renderPause(); } });
  loadPause();

  // ---- Context menu ----
  function openMenu(id, anchor) {
    const o = byId(id);
    const m = $('#menu');
    const canDelay = isActive(o) && delaysUsed(o) < MAX_DELAYS;
    const delayHint = !isActive(o) ? 'Only before ready' : (canDelay ? '+5m / +10m' : 'Already used (max 1)');
    const canCancel = o.status !== 'completed' && o.status !== 'cancelled';
    m.innerHTML = `${VARIANT !== 'a' ? '<button role="menuitem" type="button" data-menu="details">📋 Order details</button>' : ''}
      <button role="menuitem" type="button" data-menu="contact">💬 Contact Customer</button>
      <button role="menuitem" type="button" data-menu="delay" ${canDelay ? '' : 'disabled'}>⏱️ Push ETA Delay <span class="sub">${delayHint}</span></button>
      <button role="menuitem" type="button" data-menu="print">🏷️ Print Order Label</button>
      <hr />
      <button role="menuitem" type="button" data-menu="remove" ${canCancel && itemCount(o) > 1 ? '' : 'disabled'}>✂️ Remove Items <span class="sub">${!canCancel ? 'Order is closed' : itemCount(o) > 1 ? 'Partial cancel' : 'Only 1 item left, cancel instead'}</span></button>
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

  // ---- Remove items (partial cancel) ----
  const removedOf = (o, m) => (o.removed || []).filter((r) => r.member === m);
  const removedCount = (o) => (o.removed || []).reduce((n, r) => n + r.qty, 0);
  function removeModal(o) {
    const members = [o.host, ...o.group];
    const rows = o.items.map((it, idx) => [it, idx]);
    openModal(`
      <form method="dialog" class="modal-body" id="remove-form">
        <h2>Remove items from #${o.id}</h2>
        <p class="sub">The rest of the order stays as it is. To remove everything, use Cancel Order instead.</p>
        <fieldset><legend>Items to remove</legend>
          <div class="rm-list">${members.map((m) => {
            const mine = rows.filter(([it]) => it.member === m);
            if (!mine.length) return '';
            return `${o.group.length ? `<div class="rm-seat">${esc(m)}</div>` : ''}${mine.map(([it, idx]) => `
              <label class="rm-row"><input type="checkbox" name="rm" value="${idx}" />
                <span class="rm-name">${it.qty > 1 ? `${it.qty}× ` : ''}${esc(it.name)}</span>
                ${it.qty > 1 ? `<select name="rmqty-${idx}" aria-label="How many ${esc(it.name)} to remove">${Array.from({ length: it.qty }, (_, k) => `<option value="${k + 1}" ${k + 1 === it.qty ? 'selected' : ''}>Remove ${k + 1}</option>`).join('')}</select>` : ''}
              </label>`).join('')}`;
          }).join('')}</div>
        </fieldset>
        <fieldset><legend>Reason <span class="req">(required)</span></legend>
          <div class="chips">${CANCEL_REASONS.filter((r) => r !== 'Duplicate order').map((r) => `<label class="chip"><input type="radio" name="reason" value="${esc(r)}" /> ${esc(r)}</label>`).join('')}</div>
        </fieldset>
        <p class="preview" id="remove-preview"></p>
        <footer><button type="button" class="btn ghost" data-close>Keep items</button>
          <button type="submit" class="btn danger" id="remove-submit" disabled>Remove items</button></footer>
      </form>`, (dlg) => {
      const form = dlg.querySelector('form');
      const picked = () => [...form.querySelectorAll('input[name=rm]:checked')].map((c) => {
        const idx = +c.value, sel = form.querySelector(`[name="rmqty-${idx}"]`);
        return { idx, qty: sel ? +sel.value : o.items[idx].qty };
      });
      const sync = () => {
        const p = picked(), n = p.reduce((a, x) => a + x.qty, 0), left = itemCount(o) - n;
        const reason = form.querySelector('input[name=reason]:checked');
        dlg.querySelector('#remove-submit').disabled = !n || !left || !reason;
        dlg.querySelector('#remove-preview').textContent = !n ? 'Pick the items to remove.'
          : !left ? 'That is every item. Use Cancel Order to cancel the whole order.'
            : `Removing ${n} item${n === 1 ? '' : 's'}, ${left} stay${left === 1 ? 's' : ''} on the order.${reason ? '' : ' Pick a reason to continue.'}`;
      };
      form.addEventListener('change', sync);
      sync();
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const p = picked(), reason = form.querySelector('input[name=reason]:checked');
        const n = p.reduce((a, x) => a + x.qty, 0);
        if (!n || !reason || n >= itemCount(o)) return;
        const snap = snapshot(o);
        const now = new Date();
        o.removed = o.removed || [];
        p.sort((a, b) => b.idx - a.idx).forEach(({ idx, qty }) => {
          const it = o.items[idx];
          o.removed.push({ name: it.name, member: it.member, qty, reason: reason.value, at: now });
          if (qty >= it.qty) o.items.splice(idx, 1); else it.qty -= qty;
        });
        o.trays = new Set(o.items.map((i) => i.member)).size;
        o.history.push({ at: now, text: `Removed ${n} item${n === 1 ? '' : 's'}: ${o.removed.slice(-p.length).map((r) => `${r.qty}× ${r.name}`).join(', ')} (${reason.value})` });
        if (VARIANT === 'c' && cState.sel === o.id) cState.selItem = null;
        closeModal();
        renderAll();
        toast(`#${o.id}: removed ${n} item${n === 1 ? '' : 's'}`, () => restore(snap));
      });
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
      ({ contact: contactModal, delay: delayModal, print: labelModal, cancel: cancelModal, remove: removeModal })[menuItem.dataset.menu](o);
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
    if (VARIANT === 'c') {
      const g = (sel) => t.closest(sel);
      let el;
      if ((el = g('[data-screen]'))) { cState.screen = el.dataset.screen; cState.sel = null; cState.selItem = null; renderAll(); return; }
      if (g('[data-recent]')) { cState.recent = !cState.recent; renderAll(); return; }
      if (g('[data-cview]')) { cState.allDay = !cState.allDay; renderAll(); return; }
      if (g('[data-recall-last]')) { const id = cState.recallStack.pop(); if (id != null) { const o = byId(id); if (o && (isExpo() ? o.status !== 'completed' : o.station !== cState.screen)) cState.screen = o.status === 'completed' ? 'expo' : o.station; cUnfulfill(id); } return; }
      if ((el = g('[data-adfilter]'))) { cState.allDay = false; renderAll(); const name = el.dataset.adfilter;
        document.querySelectorAll('.ct').forEach((c) => { const o = byId(+c.dataset.cid); if (o.items.some((i) => i.name === name && !i.done)) c.classList.add('hl'); }); return; }
      if ((el = g('[data-cfulfill]'))) { cFulfill(+el.dataset.cfulfill); return; }
      if ((el = g('[data-citemfulfill]'))) { cFulfillItem(+el.dataset.citemfulfill); return; }
      if ((el = g('[data-cstart]'))) { advance(+el.dataset.cstart); return; }
      if ((el = g('[data-cunfulfill]'))) { cUnfulfill(+el.dataset.cunfulfill); cState.sel = null; renderAll(); return; }
      if ((el = g('[data-cdetails]'))) { state.openId = +el.dataset.cdetails; renderAll(); return; }
      if (g('[data-cdeselect]')) { cState.sel = null; cState.selItem = null; renderAll(); return; }
      if ((el = g('[data-citem]'))) { cState.sel = +el.dataset.id; cState.selItem = +el.dataset.citem; renderAll(); return; }
      if ((el = g('.ct'))) { const id = +el.dataset.cid; if (cState.sel !== id) { cState.sel = id; cState.selItem = null; renderAll(); } return; }
    }
    if (VARIANT === 'd') {
      let el;
      if ((el = t.closest('[data-level]'))) { dState.level = el.dataset.level; dState.page = 0; dState.sel = 0; renderAll(); return; }
      if ((el = t.closest('[data-route]'))) { dState.route = el.dataset.route; dState.page = 0; dState.sel = 0; renderAll(); return; }
      if ((el = t.closest('[data-dbump]'))) { dBump(+el.dataset.dbump); return; }
      if ((el = t.closest('[data-ditem]'))) { const it = byId(+el.dataset.id).items[+el.dataset.ditem]; it.done = !it.done; renderAll(); return; }
      if ((el = t.closest('[data-dnav]'))) { dNav(+el.dataset.dnav); return; }
      if ((el = t.closest('[data-dpage]'))) { dState.page += +el.dataset.dpage; dState.sel = 0; renderAll(); return; }
      if (t.closest('[data-drecall]')) { dRecall(); return; }
      if ((el = t.closest('[data-ddetails]'))) { state.openId = +el.dataset.ddetails; renderAll(); return; }
      if (!t.closest('[data-act]') && (el = t.closest('.dt'))) { dState.sel = +el.dataset.pos; renderAll(); return; }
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

  document.addEventListener('dblclick', (e) => {
    if (VARIANT !== 'c') return;
    const card = e.target.closest('.ct');
    if (card) cFulfill(+card.dataset.cid);
  });

  document.addEventListener('keydown', (e) => {
    if (VARIANT === 'c' && e.target.matches && e.target.matches('.ct')) {
      if (e.key === 'Enter') { cState.sel = +e.target.dataset.cid; cState.selItem = null; renderAll(); return; }
    }
    if (VARIANT === 'c' && e.key === 'Escape' && cState.sel != null && $('#menu').hidden && !$('#modal').open && state.openId == null) {
      cState.sel = null; cState.selItem = null; renderAll(); return;
    }
    if (VARIANT === 'd' && $('#menu').hidden && !$('#modal').open && state.openId == null && !e.metaKey && !e.ctrlKey && !e.altKey
        && !(e.target.closest && e.target.closest('input, textarea, select, button, a, [role=menu]'))) {
      const { list } = dPageList();
      const o = list[dState.sel];
      const k = e.key;
      if (k === 'ArrowRight' || k === 'ArrowLeft') { e.preventDefault(); dNav(k === 'ArrowRight' ? 1 : -1); return; }
      if ((k === 'Enter' || k === ' ') && o) { e.preventDefault(); dBump(o.id); return; }
      if (k === 'r' || k === 'R') { dRecall(); return; }
      if ((k === 'd' || k === 'D') && o) { state.openId = o.id; renderAll(); return; }
      if (k === 'PageDown' || k === 'PageUp') { e.preventDefault(); dState.page = Math.max(0, dState.page + (k === 'PageDown' ? 1 : -1)); dState.sel = 0; renderAll(); return; }
      if (/^[1-8]$/.test(k) && +k <= list.length) { dState.sel = +k - 1; renderAll(); return; }
    }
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
    if (VARIANT === 'c') tickC(now);
    if (VARIANT === 'd') tickD(now);
    if (pause && pause.until && +now >= pause.until) resumeOrders(true);
    else if (pause) renderPause(+now);
  }, 1000);

  renderAll();
  renderPause();
})();
