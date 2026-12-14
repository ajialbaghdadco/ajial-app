// Ajyal Baghdad app: screens and interaction. Business rules live in logic.js,
// data access in api.js, words in strings.js.
import S, { LANG_KEY } from './strings.js';
import * as L from './logic.js';
import { api, todayIso } from './api.js';
import { startScan, stopScan, cameraSupported } from './scanner.js';
import { drawReceipt, receiptFileName } from './receipt.js';
import { morph } from './morph.js';
import * as feel from './feel.js';

const root = document.getElementById('root');
document.documentElement.lang = S.lang;
L.setLang(S.lang);
document.documentElement.dir = S.dir;

const TABS = ['home', 'scan', 'sell', 'stock', 'debts', 'cash'];
const LAST_STATE = 'ajyal.lastState';

const app = {
  state: null,
  loading: true,
  error: '',
  offline: false,
  signIn: false,
  route: 'home',
  param: '',
  lastRoute: '',
  nav: 'tab',           // how the last screen change moved: tab (fade), push (deeper), pop (back)
  navUntil: 0,
  refreshing: false,
  toast: '',
  sheet: null,
  busy: false,
  sell: { items: [], customerId: 'WALKIN', pay: 'Cash', disc: 0, custQuery: '', walkInName: '' },
  scan: { code: '', productId: '', notFound: '', camera: 'off', cameraError: '' },
  recv: { productId: '', qty: '', price: '', ship: '', expiry: '', date: '', invoice: '', sell: '', tried: false, markup: null },
  cash: { float: '', counted: '' },
  pay: { amount: '', currency: 'IQD', rate: '', method: 'Cash', notes: '' },
  rec: { tab: '', data: null, loading: false, form: {} },
  setForm: {},
  mform: { amount: '', currency: 'IQD', rate: '', method: 'Cash', date: '', notes: '' },
  nprod: {},
  stmt: { id: '', data: null },
  pform: { price: '', ship: '', sell: '' },
  remindLang: localStorage.getItem('ajyal.remindLang') || 'ar',
  rcpt: { id: '', data: null, url: '', file: null },
  activity: { data: null, who: '' },
  count: {}, countNotes: ''
};

// ---------- Helpers ----------
const e = (v) => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const iqd = (n) => L.iqd(n);
const fmt = (n) => L.fmt(n);
const role = () => app.state ? app.state.me.role : 'Staff';
const isStaff = () => role() === 'Staff';
const can = (a) => L.can(role(), a);
const prod = (id) => (app.state.products || []).find(p => p.id === id);
const cust = (id) => (app.state.customers || []).find(c => c.id === id);
const plural = (unit, n) => !unit ? '' : (n === 1 ? unit.toLowerCase() : unit.toLowerCase() + (/x$|s$/i.test(unit) ? 'es' : 's'));
// Unit word for a count: from strings (e.g. Arabic) when given, else English plural.
// A person's name as written in the chosen language (names in the Sheet stay as typed).
const person = (n) => (S.people && S.people[n]) || n;
// The name of whoever holds a role (Goran, Diar, Mustafa). Role titles are never shown: Goran's wish, 12 Dec 2026.
const nameOfRole = (r) => {
  if (r === 'Owner' && app.state && app.state.me.realRole === 'Owner') return person(app.state.me.name);   // each owner sees their own name
  const t = app.state && (app.state.team || []).find(x => x.role === r && x.name);
  return person(t ? t.name : (S.demoPeople[r] || r));
};
const unitWord = (unit, n) => (S.units && S.units[unit]) || plural(unit, n);
// Products sold in boxes and single pieces: quantities are pieces; show them as "2 boxes + 3 pieces".
const packOf = (p) => ({ perPack: (p && p.perPack) || 1, unit: p ? p.unit : '', small: (p && p.small) || 'Piece' });
const isPacked = (p) => !!p && p.perPack > 1;
const qtyOf = (p, n) => L.qtyWords(n, packOf(p));

function fmtDate(iso, long) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(S.locale, long ? { weekday: 'long', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: y !== new Date().getFullYear() ? 'numeric' : undefined });
}
function fmtMonth(iso) {
  if (!iso) return '';
  const [y, m] = iso.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(S.locale, { month: 'short', year: 'numeric' });
}
// A person's title: their own from the Users tab Title column (Karokh = Owner), else Management or Staff.
const titleOf = (t) => (t.title ? ((S.titles && S.titles[t.title]) || t.title) : (S.roles[t.role] || t.role));

function initials(name) {
  const known = { Goran: 'GK', Diar: 'DR', Mustafa: 'MS', Karokh: 'KS' };
  if (known[name]) return known[name];
  const parts = String(name || '?').trim().split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2)).toUpperCase();   // Karokh Shwan -> KS
}

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z"></path>',
  scan: '<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M7 12h10"></path>',
  sell: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"></path>',
  stock: '<path d="M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10"></path>',
  debts: '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 3"></path>',
  cash: '<rect x="3" y="6" width="18" height="12" rx="2"></rect><circle cx="12" cy="12" r="3"></circle>',
  chev: '<path d="M9 6l6 6-6 6"></path>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"></rect><path d="M8 11V7a4 4 0 0 1 8 0v4"></path>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"></path>',
  x: '<path d="M6 6l12 12M18 6 6 18"></path>',
  plus: '<path d="M12 5v14M5 12h14"></path>',
  back: '<path d="M15 6l-6 6 6 6"></path>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"></path>',
  chat: '<path d="M4 20l1.5-4A8 8 0 1 1 9 19.5z"></path>'
};
function icon(name, size = 22, extra = '') {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${ICONS[name]}</svg>`;
}

let toastTimer = null;
function toast(msg) {
  app.toast = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { app.toast = ''; render(); }, 2800);
  render();
}

// ---------- Data ----------
function savedState() {
  if (api.mock) return null;
  try { return JSON.parse(localStorage.getItem(LAST_STATE + ':' + api.email) || 'null'); } catch (e) { return null; }
}
function useState(state) {
  app.state = state; app.error = ''; app.offline = false; app.signIn = false;
  if (!api.mock) localStorage.setItem(LAST_STATE + ':' + api.email, JSON.stringify(state));
}

async function load(quiet) {
  // Show the last screen at once while the Sheet is read; it is replaced as soon as the new one arrives.
  if (!app.state) { const saved = savedState(); if (saved) { app.state = saved; quiet = true; app.loading = false; render(); } }
  if (!quiet) { app.loading = true; render(); }
  try {
    const r = await api.state();
    if (r && r.ok) {
      useState(r.state);
    } else if (r && (r.code === 'auth' || r.code === 'notlisted')) {
      app.signIn = true; app.error = r.code === 'notlisted' ? S.signInNotListed : '';
    } else {
      app.error = (r && r.error) || S.errorLoad;
    }
  } catch (err) {
    const cached = savedState();
    if (cached) { app.state = cached; app.offline = true; }
    else app.error = err.message || S.errorLoad;
  }
  app.loading = false;
  render();
}

async function act(action, payload, okMsg) {
  if (app.busy) return null;
  app.busy = true; render();
  let r;
  try { r = await api.call(action, payload); } catch (err) { r = { ok: false, error: err.message }; }
  app.busy = false;
  if (r && r.ok) {
    if (r.state) { useState(r.state); render(); }   // the server sends the new screen with the save
    else await load(true);
    if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg);
  } else {
    if (r && r.code === 'auth') { app.signIn = true; }
    toast((r && r.error) || S.errorLoad);
  }
  return r;
}

// ---------- Routing ----------
function readRoute() {
  const h = location.hash.replace(/^#\/?/, '');
  const [r, p] = h.split('/');
  const known = TABS.concat(['approvals', 'menu', 'records', 'settings', 'money', 'baghdad', 'customers', 'customer', 'receipt', 'activity', 'count']);
  app.route = known.includes(r) ? r : 'home';
  app.param = p ? decodeURIComponent(p) : '';
}
function go(route, param) {
  location.hash = '#/' + route + (param ? '/' + encodeURIComponent(param) : '');
}
// Screen history, to know whether a change goes deeper (slide in), back (slide back) or across tabs (fade),
// and to put each screen back where it was scrolled when you come back to it.
const navStack = [];
const scrollMemory = {};
window.addEventListener('hashchange', async () => {
  const before = app.route;
  const beforeKey = app.route + '/' + app.param;
  scrollMemory[beforeKey] = window.scrollY;
  readRoute();
  const key = app.route + '/' + app.param;
  if (navStack.length && navStack[navStack.length - 1] === key) { app.nav = 'pop'; navStack.pop(); }
  else if (TABS.includes(app.route)) { app.nav = 'tab'; navStack.length = 0; }
  else { app.nav = 'push'; navStack.push(beforeKey); }
  if (before === 'scan' && app.route !== 'scan') { await stopScan(); app.scan.camera = 'off'; }
  routeData();
  render();
  window.scrollTo(0, app.nav === 'pop' ? (scrollMemory[key] || 0) : 0);
});

// Screens that load extra data when opened.
function routeData() {
  if (app.route === 'records') loadRecords(app.param);
  if (app.route === 'customers') loadRecords('Customers');
  if (app.route === 'customer') loadStatement(app.param);
  if (app.route === 'receipt') loadReceipt(app.param);
  if (app.route === 'activity') loadActivity();
}

// ---------- Shell ----------
function render() {
  // Keep focus and caret in the field being typed into.
  const a = document.activeElement;
  const focusId = a && a.id ? a.id : '';
  const sel = a && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : null;

  if (app.signIn && !api.mock) { root.innerHTML = signInView(); mountSignIn(); return; }

  const enter = app.lastRoute !== app.route + '/' + app.param;
  app.lastRoute = app.route + '/' + app.param;
  // The screen-change animation class stays for its length, so a quick data update doesn't cut it off.
  if (enter) app.navUntil = Date.now() + 360;
  const navClass = Date.now() < app.navUntil ? 'nav-' + app.nav : '';
  const working = app.busy || app.refreshing || (app.loading && !!app.state);

  morph(root, `
  <div class="shell">
    <div class="progress${working ? ' on' : ''}" aria-hidden="true"></div>
    ${topbar()}
    ${api.mock ? `<div class="demo-band" role="note">${e(S.demoBand)}</div>${roleStrip()}` : ''}
    ${app.offline ? `<div class="demo-band" role="note">${e(S.offline)}</div>` : ''}
    <main id="main" class="${navClass}" aria-busy="${app.loading}">
      ${body()}
      ${app.state ? `<footer class="credit" lang="${e(S.lang)}">${e(S.creditLine)}</footer>` : ''}
    </main>
    ${tabbar()}
    ${app.toast ? `<div class="toast" role="status" aria-live="polite">${e(app.toast)}</div>` : '<div class="sr-only" role="status" aria-live="polite"></div>'}
    ${app.sheet ? sheetView() : ''}
  </div>`);
  if (enter) feel.restartAnimation(document.getElementById('main'));
  feel.syncLock(!!app.sheet);

  if (app.route === 'scan') mountVideo();
  if (enter && !app.sheet && app.state && document.activeElement === document.body) {
    const h = document.querySelector('main h1');
    if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  }
  if (focusId) {
    const el = document.getElementById(focusId);
    if (el) { el.focus({ preventScroll: true }); if (sel && el.setSelectionRange && el.type !== 'number') { try { el.setSelectionRange(sel[0], sel[1]); } catch (x) { /* not a text field */ } } }
  }
  if (app.sheet && app.sheetJustOpened) {
    app.sheetJustOpened = false;
    // On a phone, don't pop the keyboard up the moment a panel opens (iPhone apps don't);
    // move focus to the panel itself so VoiceOver still reads it.
    const panel = document.querySelector('.sheet');
    const first = document.querySelector('.sheet input, .sheet button:not(.sheet-x), .sheet a');
    if (feel.touch && panel) { panel.setAttribute('tabindex', '-1'); panel.focus({ preventScroll: true }); }
    else if (first) first.focus();
  }
}

function topbar() {
  const me = app.state ? app.state.me : null;
  return `<header class="topbar">
    <div class="brand">
      <img class="brand-mark" src="img/mark-white.png" alt="" width="44" height="33">
      <span class="brand-text">
      <span class="brand-name">${e(S.brand)}</span>
      <span class="brand-sub">${e(S.branch)} · <span lang="${e(S.brandAltLang)}" dir="${S.brandAltLang === 'ar' ? 'rtl' : 'ltr'}" class="${S.brandAltLang === 'ar' ? 'ar' : ''}">${e(S.brandAlt)}</span></span>
      </span>
    </div>
    ${me ? `<div class="top-actions">
      ${me.realRole === 'Owner' ? `<span class="role-chip">${e(nameOfRole(me.role))}</span>` : ''}
      <span class="avatar" aria-hidden="true">${e(initials(me.name))}</span>
      <button type="button" class="icon-btn" data-act="go" data-arg="menu" aria-label="${e(S.menu)}">${icon('menu', 22)}</button>
    </div>` : ''}
  </header>`;
}

function roleStrip() {
  const cur = api.mockPerson();
  const people = S.demoPeople;
  const demo = [['Owner', people.Owner, 'Owner'], ['Owner|Karokh', person('Karokh'), 'Owner', 'Owner'], ['Partner', people.Partner, 'Partner'], ['Staff', people.Staff, 'Staff']];
  return `<div class="role-strip">
    <div class="role-strip-head"><span class="eyebrow">${e(S.viewAs)}</span><span class="small">${e(S.sampleData)}</span></div>
    <div class="role-btns" role="group" aria-label="${e(S.viewAs)}">
      ${demo.map(([k, name, r, title]) => `<button type="button" class="role-btn" aria-pressed="${cur === k}" data-act="mockRole" data-arg="${k}">
        <span class="role-btn-title">${e(name)}</span><span class="role-btn-name">${e(titleOf({ role: r, title }))}</span></button>`).join('')}
    </div>
  </div>`;
}

function tabbar() {
  if (!app.state) return '';
  return `<nav class="tabbar" aria-label="${e(S.mainNav)}">
    ${TABS.map(t => `<a class="tab" href="#/${t}" ${app.route === t ? 'aria-current="page"' : ''}>${icon(t)}<span>${e(t === 'stock' && !isStaff() ? S.tabs.stock : S.tabs[t])}</span></a>`).join('')}
  </nav>`;
}

function body() {
  if (app.loading && !app.state) return skeleton();
  if (app.error && !app.state) return `<div class="empty"><p>${e(app.error)}</p><button type="button" class="btn primary" data-act="reload">${e(S.retry)}</button></div>`;
  switch (app.route) {
    case 'scan': return scanView();
    case 'sell': return sellView();
    case 'stock': return stockView();
    case 'debts': return debtsView();
    case 'cash': return cashView();
    case 'approvals': return approvalsView();
    case 'menu': return menuView();
    case 'records': return recordsView();
    case 'settings': return settingsView();
    case 'money': return app.state.money ? moneyView() : homeStaff();
    case 'baghdad': return app.state.baghdad ? baghdadView() : homeStaff();
    case 'customers': return customersView();
    case 'customer': return customerView();
    case 'receipt': return receiptView();
    case 'activity': return activityView();
    case 'count': return countView();
    default: return isStaff() ? homeStaff() : homeMgr();
  }
}

function skeleton() {
  const bar = (w, h = 14) => `<div class="sk" style="width:${w};height:${h}px"></div>`;
  return `<div class="stack" aria-label="${e(S.loading)}">
    ${bar('60%', 24)}${bar('40%')}
    <div class="grid2">${[1, 2, 3, 4].map(() => `<div class="card kpi">${bar('50%', 12)}${bar('80%', 22)}${bar('40%', 12)}</div>`).join('')}</div>
    <div class="card">${bar('35%', 16)}${bar('90%')}${bar('75%')}${bar('85%')}</div>
  </div>`;
}

function header(title, sub, backTo) {
  return `<div class="screen-head">
    ${backTo ? `<button type="button" class="back-btn" data-act="go" data-arg="${backTo}">${icon('back', 20)}<span>${e(S.back)}</span></button>` : ''}
    <h1 class="title">${e(title)}</h1>
    ${sub ? `<p class="subtitle">${e(sub)}</p>` : ''}
  </div>`;
}

// ---------- Home ----------
function greeting() {
  const h = new Date().getHours();
  return h < 12 ? S.goodMorning : h < 17 ? S.goodAfternoon : S.goodEvening;
}

function kpi(label, value, sub, cls = '') {
  return `<div class="card kpi"><span class="k-label">${e(label)}</span><span class="k-value ${cls}">${e(value)}</span><span class="k-sub">${e(sub)}</span></div>`;
}

function alerts() {
  const st = app.state, d = st.dashboard, out = [];
  if (st.pending.length && can('approveCredit')) out.push({ title: S.alertPending(st.pending.length), sub: S.alertPendingSub, dot: 'var(--accent)', to: 'approvals' });
  st.customers.filter(c => c.overdue > 0).sort((a, b) => b.overdueDays - a.overdueDays || b.overdue - a.overdue)
    .forEach(c => out.push({ title: c.name, sub: S.alertOverdue(iqd(c.overdue), c.overdueDays) + (c.overLimit ? ' · ' + S.alertOverLimit.toLowerCase() : ''), dot: 'var(--bad)', to: 'debts' }));
  d.lowStock.forEach(p => out.push({ title: p.status === 'OUT' ? S.alertOut(p.name) : S.alertLow(p.name), sub: p.reason === 'rate' ? S.alertLowDays(p.inStock > 0 ? qtyOf(prod(p.id), p.inStock) : '', p.daysLeft) : S.alertLowSub(p.inStock, p.minStock), dot: 'var(--accent)', to: 'stock' }));
  (st.countReview || []).forEach(x => out.push({ title: S.alertCountDiff(x.name), sub: S.alertCountSub(x.diff, qtyOf(prod(x.productId), Math.abs(x.diff))), dot: 'var(--bad)', to: 'count' }));
  (st.needsPrice || []).forEach(b => out.push({ title: S.alertNeedsPrice(b.id, b.product), sub: S.alertNeedsPriceSub(isPacked(prod(b.productId)) ? qtyOf(prod(b.productId), b.qty) : b.qty, person(b.by)), dot: 'var(--accent)', to: 'stock' }));
  d.expiring.forEach(x => out.push({ title: S.alertExpiring(x.batchId, x.productName), sub: S.alertExpiringSub(x.days, qtyOf(prod(x.productId), x.remaining)), dot: x.expired ? 'var(--bad)' : 'var(--warn)', to: 'stock' }));
  if (!st.cash.closedToday) out.push({ title: S.alertCashNotClosed, sub: S.cashTitle, dot: 'var(--muted)', to: 'cash' });
  return out;
}

function homeMgr() {
  const st = app.state, d = st.dashboard;
  const list = alerts();
  return `<div class="stack">
    <div>
      <h1 class="title">${e(S.greet(greeting(), person(st.me.name)))}</h1>
      <p class="subtitle">${e(fmtDate(st.today, true))} · ${e(S.salesSoFar(d.countToday))}</p>
    </div>
    <div class="grid2 kpis">
      ${kpi(S.kpiSalesToday, fmt(d.salesToday), S.salesCount(d.countToday))}
      ${kpi(S.kpiSalesMonth, fmt(d.salesMonth), S.currency)}
      ${kpi(S.kpiProfitMonth, fmt(d.netProfitMonth), S.kpiProfitSub, 'good')}
      ${kpi(S.kpiStockValue, fmt(d.stockValueCost), S.kpiStockSub)}
      ${kpi(S.kpiOwed, fmt(d.owed), S.overdueCount(d.overdueCount), d.owed > 0 ? 'bad' : '')}
      ${kpi(S.kpiOverdue, fmt(d.overdue), S.overdueCustomers(d.overdueCount), d.overdue > 0 ? 'bad' : '')}
    </div>
    ${moneyCards()}
    <section class="card" aria-labelledby="att">
      <h2 class="card-title" id="att">${e(S.needsAttention)}</h2>
      ${list.length ? list.map(a => `<a class="alert-btn" href="#/${a.to}">
        <span class="dot" style="background:${a.dot}"></span>
        <span class="alert-text"><span class="alert-title">${e(a.title)}</span><span class="alert-sub">${e(a.sub)}</span></span>
        ${icon('chev', 16, 'class="chev flip"')}</a>`).join('') : `<p class="small">${e(S.allClear)}</p>`}
    </section>
    ${st.me.realRole === 'Owner' ? `<a class="card dark card-link" href="#/settings">
      <span class="row-start">${icon('lock', 18)}<h2 class="card-title">${e(S.ownerControls)}</h2></span>
      <span class="row"><span class="muted">${e(S.markupNew)}</span><span class="strong">${e(st.settings.defaultMarkupPct)}%</span></span>
      <span class="row"><span class="muted">${e(S.staffDiscountCap)}</span><span class="strong">${e(st.settings.staffMaxDiscountPct)}%</span></span>
      ${st.team.filter(t => t.role !== 'Owner').map(t => `<span class="row"><span class="muted">${e(person(t.name))}</span><span class="strong">${e(S.teamLine[t.role] || t.role)}</span></span>`).join('')}
      <span class="small muted">${e(S.onlyYou)}</span>
    </a>` : ''}
  </div>`;
}

function homeStaff() {
  const st = app.state, c = st.cash;
  const taken = c.cashSales + c.cashPayments - c.cashExpenses;
  const overdue = st.customers.filter(x => x.overdue > 0);
  const mine = st.pending.length;
  return `<div class="stack">
    <div>
      <h1 class="title">${e(S.greet(S.hello, person(st.me.name)))}</h1>
      <p class="subtitle">${e(fmtDate(st.today, true))}</p>
    </div>
    <div class="card row-card">
      <div class="stack-xs"><span class="small">${e(S.salesToday)}</span><span class="num big">${e(st.dashboard.countToday)}</span></div>
      <div class="stack-xs end"><span class="small">${e(S.cashExpected)}</span><span class="num big">${e(iqd(taken))}</span></div>
    </div>
    <div class="grid2">
      <a class="btn primary tall" href="#/sell">${e(S.newSale)}</a>
      <a class="btn ghost tall" href="#/scan">${e(S.scanProduct)}</a>
      <a class="btn ghost tall" href="#/stock">${e(S.checkStock)}</a>
      <a class="btn ghost tall" href="#/cash">${e(S.closeCash)}</a>
    </div>
    <section class="card" aria-labelledby="rem">
      <h2 class="card-title" id="rem">${e(S.reminders)}</h2>
      ${mine ? `<a class="alert-btn" href="#/approvals"><span class="dot" style="background:var(--accent)"></span><span class="alert-text"><span class="alert-title">${e(S.myPending)}</span><span class="alert-sub">${e(S.alertPending(mine))}</span></span>${icon('chev', 16, 'class="chev flip"')}</a>` : ''}
      ${overdue.map(x => `<p class="para">${e(S.remindOverdue(x.name))}</p>`).join('')}
      ${(st.needsPrice || []).length ? `<a class="alert-btn" href="#/stock"><span class="dot" style="background:var(--accent)"></span><span class="alert-text"><span class="alert-title">${e(S.remindWaiting(st.needsPrice.length))}</span></span>${icon('chev', 16, 'class="chev flip"')}</a>` : ''}
      ${st.dashboard.expiring.map(x => `<a class="alert-btn" href="#/stock"><span class="dot" style="background:${x.expired ? 'var(--bad)' : 'var(--warn)'}"></span><span class="alert-text"><span class="alert-title">${e(S.alertExpiring(x.batchId, x.productName))}</span><span class="alert-sub">${e(S.alertExpiringSub(x.days, qtyOf(prod(x.productId), x.remaining)))}</span></span>${icon('chev', 16, 'class="chev flip"')}</a>`).join('')}
      ${c.closedToday ? '' : `<p class="para">${e(S.remindClose)}</p>`}
    </section>
    <p class="note">${e(S.staffHidden)}</p>
  </div>`;
}

// ---------- Scan ----------
let videoEl = null;
function mountVideo() {
  const slot = document.getElementById('video-slot');
  if (!slot) return;
  if (!videoEl) { videoEl = document.createElement('video'); videoEl.muted = true; videoEl.setAttribute('playsinline', ''); videoEl.setAttribute('aria-hidden', 'true'); }
  slot.appendChild(videoEl);
}

async function cameraOn() {
  app.scan.camera = 'starting'; app.scan.cameraError = ''; render();
  try {
    await startScan(videoEl, async (code) => { await stopScan(); app.scan.camera = 'off'; lookup(code); });
    app.scan.camera = 'on';
  } catch (err) {
    app.scan.camera = 'off'; app.scan.cameraError = S.cameraBlocked;
  }
  render();
}

function lookup(code) {
  const c = String(code || '').trim();
  app.scan.code = c;
  const p = L.findByBarcode(app.state.products, c);
  app.scan.productId = p ? p.id : '';
  app.scan.notFound = p ? '' : c;
  feel.haptic();
  render();
}

function scanView() {
  const sc = app.scan;
  const p = sc.productId ? prod(sc.productId) : null;
  if (p) return productCard(p);
  const camLabel = sc.camera === 'on' ? S.stopCamera : sc.camera === 'starting' ? S.cameraStarting : S.startCamera;
  return `<div class="stack">
    ${header(S.scanTitle)}
    <div class="scan-box ${sc.camera === 'on' ? 'live' : ''}">
      <div id="video-slot" class="video-slot" data-keep></div>
      <svg class="frame" width="160" height="120" viewBox="0 0 160 120" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round" aria-hidden="true"><path d="M4 30V4h30M126 4h30v26M156 90v26h-30M34 116H4V90"></path><path d="M20 60h120" stroke="var(--accent)" stroke-width="3"></path></svg>
      <span class="scan-msg">${e(sc.cameraError || S.pointCamera)}</span>
    </div>
    ${cameraSupported() ? `<button type="button" class="btn primary" data-act="camera" ${sc.camera === 'starting' ? 'disabled' : ''}>${e(camLabel)}</button>` : ''}
    <form class="inline-form" data-form="lookup">
      <div class="field grow"><label for="code">${e(S.typeCode)}</label><input id="code" class="input" inputmode="numeric" autocomplete="off" data-model="scan.code" value="${e(sc.code)}"></div>
      <button type="submit" class="btn ghost">${e(S.find)}</button>
    </form>
    ${sc.notFound ? `<div class="banner bad" role="alert">${e(S.notFound(sc.notFound))}</div>
      ${can('setBarcode') ? `<section class="card"><h2 class="card-title">${e(S.linkBarcode)}</h2>
        ${app.state.products.map(x => `<button type="button" class="list-btn" data-act="linkBarcode" data-arg="${e(x.id)}"><span>${e(S.linkTo(x.name))}</span>${icon('chev', 16, 'class="chev flip"')}</button>`).join('')}
      </section>` : ''}` : ''}
    <section class="card" aria-labelledby="pick">
      <h2 class="card-title" id="pick">${e(S.orPick)}</h2>
      ${productList('pickScan')}
    </section>
  </div>`;
}

function productList(actName, onlyInStock) {
  const ps = app.state.products.slice().sort((a, b) => (b.inStock > 0) - (a.inStock > 0) || a.name.localeCompare(b.name));
  if (!ps.length) return `<p class="small">${e(S.noRecords)}</p>`;
  return ps.map(p => {
    const dis = onlyInStock && p.inStock <= 0;
    return `<button type="button" class="list-btn" data-act="${actName}" data-arg="${e(p.id)}" ${dis ? 'disabled' : ''}>
      <span class="alert-text"><span class="alert-title">${e(p.name)}</span>
      <span class="alert-sub">${p.inStock > 0 ? e(qtyOf(p, p.inStock) + ' · ' + (p.priceNow ? (isPacked(p) ? S.packPrices(iqd(p.priceNow * p.perPack), unitWord(p.unit, 1), iqd(p.priceNow), unitWord(p.small, 1)) : iqd(p.priceNow)) : S.pricePending)) : e(S.noStock)}</span></span>
      ${icon('chev', 16, 'class="chev flip"')}</button>`;
  }).join('');
}

function productCard(p) {
  const mgr = can('seeCosts');
  const first = p.batches[0];
  const margin = mgr && first ? L.actualMarkupPct(first.landedCost, first.sellingPrice) : null;
  const next = p.batches[1];
  const nextMargin = mgr && next ? L.actualMarkupPct(next.landedCost, next.sellingPrice) : null;
  return `<div class="stack">
    ${header(S.scanTitle)}
    <div class="card">
      <div>
        <span class="small">${e([p.category, p.unit ? S.soldBy(S.units[p.unit] || p.unit) : ''].filter(Boolean).join(' · '))}</span>
        <h2 class="title" style="margin-top:2px">${e(p.name)}</h2>
      </div>
      <div class="grid2">
        <div class="tile"><span class="small">${e(S.priceNow)}</span><span class="t-value">${p.priceNow ? e(iqd(p.priceNow * (isPacked(p) ? p.perPack : 1))) : '–'}</span>${isPacked(p) && p.priceNow ? `<span class="small">${e(S.packPrices('', unitWord(p.unit, 1), iqd(p.priceNow), unitWord(p.small, 1)).replace(/^\s*·?\s*/, ''))}</span>` : ''}${p.priceNext ? `<span class="small">${e(S.nextBatch(fmt(p.priceNext)))}</span>` : ''}</div>
        <div class="tile"><span class="small">${e(S.inStock)}</span><span class="t-value ${p.status !== 'OK' ? 'bad' : ''}">${e(qtyOf(p, p.inStock))}</span></div>
      </div>
      ${p.batches.length ? `<div class="stack-s">
        <span class="label">${e(S.batchesOldest)}</span>
        ${p.batches.map(b => `<div class="batch-line"><span class="b-code">${e(b.id)}${b.sample ? ` <span class="tag">${e(S.sampleBadge)}</span>` : ''}</span>
          <span class="b-info">${e(mgr ? S.batchLineMgr(b.remaining, b.landedCost ? fmt(b.landedCost) : '–', b.sellingPrice ? fmt(b.sellingPrice) : S.pricePending) : S.batchLineStaff(isPacked(p) ? qtyOf(p, b.remaining) : b.remaining, isPacked(p) ? '' : unitWord(p.unit, b.remaining), b.sellingPrice ? fmt(b.sellingPrice) : S.pricePending, fmtMonth(b.expiry)))}</span></div>`).join('')}
        ${margin !== null ? `<span class="good strong small-text">${e(S.marginNow(margin + '%') + (nextMargin !== null ? ' · next batch: ' + nextMargin + '%' : ''))}</span>` : ''}
      </div>` : ''}
      ${p.useNotes ? `<p class="small">${e(p.useNotes)}</p>` : ''}
      ${p.dataSheetUrl ? `<a href="${e(p.dataSheetUrl)}" target="_blank" rel="noopener" class="strong">${e(S.dataSheet)}</a><p class="small">${e(S.dataSheetHint)}</p>` : ''}
    </div>
    <div class="btn-row">
      <button type="button" class="btn primary" data-act="sellThis" data-arg="${e(p.id)}" ${p.inStock > 0 ? '' : 'disabled'}>${e(S.sellThis)}</button>
      <button type="button" class="btn ghost" data-act="scanAgain">${e(S.scanAnother)}</button>
    </div>
  </div>`;
}

// ---------- Sell ----------
// Price the basket from the state the server sent, with the same rules the server uses (logic.js).
function priceFromState(items, disc) {
  const stock = [];
  app.state.products.forEach(p => p.batches.forEach((b, i) => stock.push({ id: b.id, productId: p.id, received: String(i).padStart(4, '0'), remaining: b.remaining, sellingPrice: b.sellingPrice, landedCost: b.landedCost || 0, sample: b.sample })));
  const db = { Products: app.state.products.map(p => ({ ProductID: p.id, ProductName: p.name, Unit: p.unit, UnitsPerPack: p.perPack, SmallUnit: p.small })) };
  const r = L.priceBasket(db, items.map(i => ({ productId: i.productId, qty: Number(i.qty) || 0, pack: i.pack, price: i.price })), disc, stock);
  const problems = r.problems.map(x => x.text);
  const typed = L.typedPriceProblem(r, app.state.me, app.state.settings);
  if (typed) problems.push(typed);
  return {
    lines: r.lines.map(l => ({ productId: l.productId, name: l.productName, batchId: l.batchId, qty: l.qty, unitPrice: l.unitPrice, gross: l.gross, total: l.lineTotal, sample: l.sample, priceSet: l.priceSet })),
    items: r.items, subtotal: r.subtotal, discount: r.discount, total: r.total, profit: r.profit, problems
  };
}

function sellView() {
  const st = app.state, s = app.sell;
  const walkIn = s.customerId === 'WALKIN';
  const payType = walkIn ? 'Cash' : s.pay;
  const priced = priceFromState(s.items, s.disc);
  const c = walkIn ? null : cust(s.customerId);
  const check = L.creditCheck(c, payType, priced.total);
  const warn = priced.problems[0] || (check.needsApproval ? check.reasons.map(r => r.text).join(' ') : '');
  const blocked = priced.problems.length > 0 || !s.items.length;
  const discs = L.discountOptions(role(), st.settings);
  const custs = st.customers.slice().sort((a, b) => a.name.localeCompare(b.name));
  const q = s.custQuery.trim().toLowerCase();
  const shown = custs.filter(x => !q || x.name.toLowerCase().includes(q));
  const pill = (on, act, arg, label, extra = '') => `<button type="button" class="pill" aria-pressed="${on}" data-act="${act}" data-arg="${e(arg)}" ${extra}>${e(label)}</button>`;

  let saveBtn;
  if (check.needsApproval && !blocked) {
    saveBtn = can('approveCredit')
      ? `<button type="button" class="btn dark" data-act="saveSale" ${app.busy ? 'disabled' : ''}>${e(S.saveWithApproval)}</button>`
      : `<button type="button" class="btn dark" data-act="saveSale" ${app.busy ? 'disabled' : ''}>${e(S.askApproval)}</button>`;
  } else {
    saveBtn = `<button type="button" class="btn primary" data-act="saveSale" ${blocked || app.busy ? 'disabled' : ''}>${e(S.saveSale)}</button>`;
  }

  return `<div class="stack">
    ${header(S.sellTitle)}
    ${s.items.length ? s.items.map((it, i) => {
      const p = prod(it.productId);
      const first = p.batches[0];
      const asPack = isPacked(p) && it.pack !== 'single';
      const mult = asPack ? p.perPack : 1;
      const listPer = p.priceNow * mult;
      return `<div class="card cart-item stack-s">
        <div class="cart-row">
        <div class="stack-xs grow"><span class="strong">${e(p.name)}</span>
          <span class="small">${e(isPacked(p) ? S.cartSubPack(fmt(p.priceNow), unitWord(p.small, 1), fmt(p.priceNow * p.perPack), unitWord(p.unit, 1), qtyOf(p, p.inStock)) : S.cartSub(fmt(p.priceNow), first ? first.remaining : 0, p.priceNext ? fmt(p.priceNext) : '', p.inStock))}</span></div>
        <div class="stepper">
          <button type="button" class="step-btn" aria-label="${e(S.oneLess(p.name))}" data-act="qty" data-arg="${i}:-1">−</button>
          <input id="qty-${i}" class="step-val" inputmode="numeric" aria-label="${e(S.qtyLabel(p.name))}" data-model="sell.items.${i}.qty" data-int value="${e(it.qty)}">
          <button type="button" class="step-btn" aria-label="${e(S.oneMore(p.name))}" data-act="qty" data-arg="${i}:1">+</button>
        </div>
        <button type="button" class="icon-btn muted-btn" aria-label="${e(S.remove(p.name))}" data-act="removeItem" data-arg="${i}">${icon('x', 18)}</button>
        </div>
        ${isPacked(p) ? `<div class="pills fill" role="group" aria-label="${e(S.sellAs)}">
          <button type="button" class="pill" aria-pressed="${asPack}" data-act="itemPack" data-arg="${i}:pack">${e(S.byPack(unitWord(p.unit, 1), p.perPack))}</button>
          <button type="button" class="pill" aria-pressed="${!asPack}" data-act="itemPack" data-arg="${i}:single">${e(S.bySingle(unitWord(p.small, 1)))}</button></div>
          ${asPack && !s.items.some(x => x.productId === p.id && x.pack === 'single') ? `<button type="button" class="btn small ghost" data-act="addSingle" data-arg="${e(p.id)}">${icon('plus', 16)}${e(S.addLoose(unitWord(p.small, 2)))}</button>` : ''}` : ''}
        <div class="field"><label for="price-${i}">${e(S.yourPrice(unitWord(asPack ? p.unit : (isPacked(p) ? p.small : p.unit), 1) || S.unitWordFallback))}</label>
          <input id="price-${i}" class="input" inputmode="numeric" data-int placeholder="${e(S.appPrice(fmt(listPer)))}" data-model="sell.items.${i}.price" value="${e(it.price || '')}">
          ${it.price ? `<span class="small">${e(S.typedNote)}</span>` : ''}</div>
      </div>`;
    }).join('') : `<div class="empty small-empty"><p>${e(S.emptyCart)}</p></div>`}
    <div class="btn-row">
      <button type="button" class="btn ghost" data-act="openSheet" data-arg="addProduct">${icon('plus', 18)}${e(S.addProduct)}</button>
      <a class="btn ghost" href="#/scan">${icon('scan', 18)}${e(S.scanProduct)}</a>
    </div>

    <div class="stack-s">
      <span class="label" id="cust-label">${e(S.customer)}</span>
      ${custs.length > 8 ? `<input id="cust-q" class="input" type="search" placeholder="${e(S.findCustomer)}" aria-label="${e(S.findCustomer)}" data-model="sell.custQuery" value="${e(s.custQuery)}">` : ''}
      <div class="pills" role="group" aria-labelledby="cust-label">
        ${pill(walkIn, 'pickCust', 'WALKIN', S.walkIn)}
        ${shown.map(x => pill(s.customerId === x.id, 'pickCust', x.id, x.name)).join('')}
      </div>
      ${walkIn ? `<div class="field"><label for="walkin-name">${e(S.walkInNameLabel)}</label>
        <input id="walkin-name" class="input" dir="auto" autocomplete="off" maxlength="80" placeholder="${e(S.walkInNameHint)}" data-model="sell.walkInName" value="${e(s.walkInName || '')}"></div>` : ''}
    </div>

    <div class="${discs.length > 2 ? 'stack' : 'grid2'}">
      <div class="stack-s"><span class="label" id="pay-label">${e(S.payment)}</span>
        <div class="pills fill" role="group" aria-labelledby="pay-label">${pill(payType === 'Cash', 'pickPay', 'Cash', S.cash)}${pill(payType === 'Credit', 'pickPay', 'Credit', S.credit)}</div></div>
      <div class="stack-s"><span class="label" id="disc-label">${e(S.discount)}</span>
        <div class="pills fill" role="group" aria-labelledby="disc-label">${discs.map(d => pill(s.disc === d, 'pickDisc', d, d + '%')).join('')}</div></div>
    </div>
    ${isStaff() ? `<span class="small">${e(S.staffDiscountNote(st.settings.staffMaxDiscountPct))}</span>` : ''}

    ${priced.lines.length ? `<div class="card totals">
      ${priced.lines.map(l => { const p = prod(l.productId); return `<div class="row"><span class="muted">${e(isPacked(p) ? S.batchPart(qtyOf(p, l.qty), l.batchId) : S.priceLine(l.qty, fmt(l.unitPrice), l.batchId))}${l.sample ? ` <span class="tag">${e(S.sampleBadge)}</span>` : ''}${l.priceSet ? ` <span class="tag">${e(S.yourPriceTag)}</span>` : ''}</span><span>${e(iqd(l.priceSet ? l.total : l.gross))}</span></div>`; }).join('')}
      <div class="row ruled"><span class="muted">${e(S.subtotal)}</span><span>${e(iqd(priced.subtotal))}</span></div>
      ${priced.lines.some(l => l.priceSet) ? '' : `<div class="row"><span class="muted">${e(S.discount)}</span><span>− ${e(iqd(priced.discount))}</span></div>`}
      ${priced.lines.some(l => l.priceSet) && priced.discount ? `<div class="row"><span class="muted">${e(priced.discount > 0 ? S.belowList : S.aboveList)}</span><span>${priced.discount > 0 ? '− ' : '+ '}${e(iqd(Math.abs(priced.discount)))}</span></div>` : ''}
      <div class="row total"><span>${e(S.total)}</span><span>${e(iqd(priced.total))}</span></div>
      ${can('seeCosts') ? `<div class="row good strong"><span>${e(S.profitFifo)}</span><span>${e(iqd(priced.profit))}</span></div>` : ''}
    </div>` : ''}

    ${warn ? `<div class="banner bad" role="alert">${e(warn)}</div>` : ''}
    ${saveBtn}
    ${(st.todaySales || []).length ? `<section class="card" aria-labelledby="ts"><h2 class="card-title" id="ts">${e(S.todaysSales)}</h2>
      ${st.todaySales.map(x => `<a class="list-btn" href="#/receipt/${encodeURIComponent(x.id)}"><span class="grow stack-xs"><span>${e(x.customer || S.walkInName)}</span><span class="small">${e(x.id + ' · ' + (x.pay === 'Credit' ? S.credit : S.cash))}</span></span><span class="strong">${e(iqd(x.total))}</span><span class="small-link">${e(S.receipt)}</span></a>`).join('')}
    </section>` : ''}
  </div>`;
}

async function saveSale() {
  const s = app.sell;
  const walkIn = s.customerId === 'WALKIN';
  const payload = { customerId: s.customerId, walkInName: walkIn ? (s.walkInName || '') : '', paymentType: walkIn ? 'Cash' : s.pay, discountPct: s.disc, items: s.items.map(i => ({ productId: i.productId, qty: Number(i.qty) || 0, pack: i.pack, price: i.price || '' })) };
  const priced = priceFromState(s.items, s.disc);
  const r = await act('sale', payload);
  if (r && r.ok) {
    const c = walkIn ? null : cust(s.customerId);
    app.sheet = { type: 'receipt', saleId: r.saleId, pending: r.pending, approvedBy: r.approvedBy, customer: c ? { name: c.name, phone: c.phone } : null, priced, pay: payload.paymentType };
    app.sheetJustOpened = true;
    app.sell = { items: [], customerId: 'WALKIN', pay: 'Cash', disc: 0, custQuery: '', walkInName: '' };
    toast(r.pending ? S.sentForApproval : r.approvedBy ? S.savedWithApproval(r.approvedBy) : S.saleSaved);
  }
}

// ---------- Stock ----------
function stockLevels() {
  const ps = app.state.products, lc = app.state.lastCount;
  return `<section class="card" aria-labelledby="lv">
    <h2 class="card-title" id="lv">${e(S.stockLevels)}</h2>
    ${ps.length ? ps.map(p => `<div class="row ruled top"><span class="stack-xs"><span>${e(p.name)}</span>${p.daysLeft !== null && p.inStock > 0 ? `<span class="small">${e(S.lastsAbout(p.daysLeft) + ' · ' + S.perWeek(p.perWeek))}</span>` : ''}</span>
      <span class="strong nowrap ${p.status !== 'OK' ? 'bad' : ''}">${e(qtyOf(p, p.inStock))}${p.status === 'LOW' ? ' · ' + e(p.lowReason === 'rate' ? S.reorderSoon : S.low) : p.status === 'OUT' ? ' · ' + e(S.out) : ''}</span></div>`).join('') : `<p class="small">${e(S.noRecords)}</p>`}
    <a class="btn ghost" href="#/count">${e(S.countStock)}</a>
    <span class="small">${e(lc ? S.lastCounted(fmtDate(lc.date), person(lc.by)) : S.neverCounted)}</span>
  </section>`;
}

function expiringCard() {
  const st = app.state, list = st.dashboard.expiring;
  return `<section class="card" aria-labelledby="ex">
    <h2 class="card-title" id="ex">${e(S.expiringTitle)}${list.length ? ` <span class="badge">${list.length}</span>` : ''}</h2>
    ${list.length ? list.map(x => `<div class="ledger-row">
      <div class="stack-xs grow"><span class="strong">${e(x.productName)} · ${e(x.batchId)}</span>
        <span class="small">${e(S.expiryLine(fmtDate(x.expiry), qtyOf(prod(x.productId), x.remaining)))}</span></div>
      <span class="chip ${x.expired || x.days <= 30 ? 'late' : 'warn'}">${e(x.expired ? S.expiredChip : S.daysChip(x.days))}</span>
    </div>`).join('') + `<p class="small">${e(S.sellFirst)}</p>` : `<p class="small">${e(S.expiringNone(st.settings.expiryWarnDays))}</p>`}
  </section>`;
}

// Quantity fields for receiving: boxes plus loose pieces for products sold both ways.
function qtyFields(p, strong) {
  const r = app.recv;
  if (!isPacked(p)) return `<div class="field ${strong ? 'strong-label' : ''}"><label for="r-qty">${e(S.qtyReceived(unitWord(p ? p.unit : '', 2)))}</label><input id="r-qty" class="input" inputmode="numeric" data-int data-model="recv.qty" value="${e(r.qty)}" required></div>`;
  return `<div class="field ${strong ? 'strong-label' : ''}"><label for="r-qty">${e(S.qtyReceived(unitWord(p.unit, 2)))}</label><input id="r-qty" class="input" inputmode="numeric" data-int data-model="recv.qty" value="${e(r.qty)}" required>
      <span class="small">${e(S.packNote(p.perPack, unitWord(p.small, p.perPack), unitWord(p.unit, 1)))}</span></div>
    <div class="field"><label for="r-loose">${e(S.looseReceived(unitWord(p.small, 2)))}</label><input id="r-loose" class="input" inputmode="numeric" data-int data-model="recv.loose" value="${e(r.loose || '')}"></div>`;
}
const recvPieces = (p) => isPacked(p) ? L.num(app.recv.qty) * p.perPack + L.num(app.recv.loose) : L.num(app.recv.qty);

function deliveryForm() {
  const st = app.state, r = app.recv;
  if (!r.productId && st.products.length) r.productId = st.products[0].id;
  const p = prod(r.productId);
  return `<form class="card" data-form="delivery" novalidate>
      <div class="field"><label for="r-prod">${e(S.product)}</label>
        <select id="r-prod" class="input" data-model="recv.productId">${st.products.map(x => `<option value="${e(x.id)}" ${x.id === r.productId ? 'selected' : ''}>${e(x.name)}</option>`).join('')}</select></div>
      <div class="grid2">
        ${qtyFields(p, true)}
        <div class="field"><label for="r-exp">${e(S.expiry)}</label><input id="r-exp" class="input" type="date" data-model="recv.expiry" value="${e(r.expiry)}"></div>
        <div class="field"><label for="r-date">${e(S.dateReceived)}</label><input id="r-date" class="input" type="date" max="${e(st.today)}" data-model="recv.date" value="${e(r.date || st.today)}"></div>
        <div class="field"><label for="r-inv">${e(S.invoiceNo)}</label><input id="r-inv" class="input" data-model="recv.invoice" value="${e(r.invoice)}"></div>
      </div>
      <div class="field"><label for="r-notes">${e(S.notes)}</label><input id="r-notes" class="input" data-model="recv.notes" value="${e(r.notes || '')}"></div>
      <p class="small">${e(S.deliveryHelp)}</p>
      <button type="submit" class="btn primary" ${app.busy ? 'disabled' : ''}>${e(S.saveDelivery)}</button>
    </form>`;
}

function waitingList(canPrice) {
  const list = app.state.needsPrice || [];
  if (!list.length) return '';
  return `<section class="card waiting" aria-labelledby="wp"><h2 class="card-title" id="wp">${e(S.waitingPrices)} <span class="badge">${list.length}</span></h2>
    ${list.map(b => { const p = prod(b.productId); return `<div class="ledger-row">
      <div class="stack-xs grow"><span class="strong">${e(b.product)} · ${e(b.id)}</span>
        <span class="small">${e(S.waitingLine(isPacked(p) ? qtyOf(p, b.qty) : b.qty, isPacked(p) ? '' : unitWord(p ? p.unit : '', b.qty), fmtDate(b.received), person(b.by)))}${b.invoice ? ' · ' + e(b.invoice) : ''}</span></div>
      ${canPrice ? `<button type="button" class="btn small primary" data-act="openSheet" data-arg="priceBatch:${e(b.id)}">${e(S.addPrices)}</button>` : ''}
    </div>`; }).join('')}
  </section>`;
}

function stockView() {
  if (isStaff()) {
    return `<div class="stack">
      ${header(S.deliveryTitle, S.deliverySub)}
      ${deliveryForm()}
      ${waitingList(false)}
      ${expiringCard()}
      ${stockLevels()}
    </div>`;
  }
  const st = app.state, r = app.recv;
  if (!r.productId && st.products.length) r.productId = st.products[0].id;
  const p = prod(r.productId);
  const markup = r.markup !== null ? r.markup : (p && p.markupPct !== null ? p.markupPct : st.settings.defaultMarkupPct);
  const packed = isPacked(p), per = packed ? p.perPack : 1;
  const landed = (L.num(r.price) + L.num(r.ship)) / per;   // per piece for products sold in boxes
  const pieces = recvPieces(p);
  const suggested = L.suggestedPrice(landed, markup);
  const am = L.actualMarkupPct(landed, r.sell);
  const missing = r.tried && !L.num(r.sell);
  const owner = st.me.realRole === 'Owner' && role() === 'Owner';
  const unit = p ? p.unit : '';
  return `<div class="stack">
    ${header(S.stockTitleMgr, S.stockSubMgr)}
    ${can('addProduct') ? `<button type="button" class="btn ghost" data-act="openSheet" data-arg="newProduct">${icon('plus', 18)}${e(S.newProduct)}</button>` : ''}
    ${waitingList(true)}
    <form class="card" data-form="batch" novalidate>
      <div class="field"><label for="r-prod">${e(S.product)}</label>
        <select id="r-prod" class="input" data-model="recv.productId">${st.products.map(x => `<option value="${e(x.id)}" ${x.id === r.productId ? 'selected' : ''}>${e(x.name)}</option>`).join('')}</select></div>
      <div class="grid2">
        ${qtyFields(p, false)}
        <div class="field"><label for="r-exp">${e(S.expiry)}</label><input id="r-exp" class="input" type="date" data-model="recv.expiry" value="${e(r.expiry)}"></div>
        <div class="field"><label for="r-price">${e(packed ? S.pricePerPack(unitWord(unit, 1)) : S.pricePerUnit)}</label><input id="r-price" class="input" inputmode="numeric" data-model="recv.price" value="${e(r.price)}"></div>
        <div class="field"><label for="r-ship">${e(packed ? S.shipPerPack(unitWord(unit, 1)) : S.shipPerUnit)}</label><input id="r-ship" class="input" inputmode="numeric" data-model="recv.ship" value="${e(r.ship)}"></div>
        <div class="field"><label for="r-date">${e(S.dateReceived)}</label><input id="r-date" class="input" type="date" data-model="recv.date" value="${e(r.date || st.today)}"></div>
        <div class="field"><label for="r-inv">${e(S.invoiceNo)}</label><input id="r-inv" class="input" data-model="recv.invoice" value="${e(r.invoice)}"></div>
      </div>
      <div class="field strong-label"><label for="r-sell">${e(packed ? S.sellPerSmall(unitWord(p.small, 1)) : S.sellingPrice)}</label>
        <input id="r-sell" class="input must ${missing ? 'error' : ''}" inputmode="numeric" placeholder="${e(S.sellingPlaceholder)}" data-model="recv.sell" value="${e(r.sell)}" aria-invalid="${missing}" ${missing ? 'aria-describedby="r-sell-err"' : ''} required>
        ${L.num(r.sell) ? `<span class="small">${e(packed ? S.packEcho(iqd(r.sell), unitWord(p.unit, 1), p.perPack, iqd(L.num(r.sell) * p.perPack)) : S.echo(iqd(r.sell)))}</span>` : ''}
        ${missing ? `<span class="field-error" id="r-sell-err">${e(S.sellingMissing)}</span>` : ''}</div>
    </form>
    <div class="card">
      <div class="row"><span class="muted">${e(packed ? S.realCostPer(unitWord(p.small, 1)) : S.realCost)}</span><span class="strong">${e(iqd(landed))}</span></div>
      <div class="row"><span class="muted">${e(S.batchTotal)}${packed && pieces ? ' · ' + e(qtyOf(p, pieces)) : ''}</span><span class="strong">${e(iqd(landed * pieces))}</span></div>
      ${st.baghdad && st.baghdad.isSet && pieces * L.num(r.price) > 0 ? `<div class="row"><span class="muted">${e(S.baghdadTitle)}</span><span class="bad strong">${e(S.batchAdds(iqd(pieces * L.num(r.price) / per)))}</span></div>` : ''}
      <div class="row tall-row"><span class="muted">${e(S.markup)}</span>
        ${owner ? `<span class="stepper">
          <button type="button" class="step-btn" aria-label="${e(S.lowerMarkup)}" data-act="markup" data-arg="-1">−</button>
          <span class="step-val" aria-live="polite">${e(markup)}%</span>
          <button type="button" class="step-btn" aria-label="${e(S.raiseMarkup)}" data-act="markup" data-arg="1">+</button></span>`
        : `<span class="strong">${e(markup + '%')}</span>`}</div>
      <div class="row"><span class="muted">${e(S.suggestedPrice)}</span><span class="row-start"><span class="strong">${e(iqd(suggested))}</span>${suggested ? `<button type="button" class="btn small ghost" data-act="useSuggested" data-arg="${suggested}">${e(S.useSuggested)}</button>` : ''}</span></div>
      <div class="row total"><span>${e(S.yourMarkup)}</span><span class="accent">${am === null ? '–' : e(am + '%')}</span></div>
      <p class="small">${e(S.batchNote)}</p>
    </div>
    <button type="button" class="btn primary" data-act="saveBatch" ${app.busy ? 'disabled' : ''}>${e(S.saveBatch)}</button>
    ${expiringCard()}
    ${stockLevels()}
  </div>`;
}

// ---------- Debts ----------
function debtCard(c) {
  const st = app.state, late = c.overdue > 0;
  const rem = (st.reminders || {})[c.id];
  const remText = rem ? (rem.date === st.today ? S.remindedToday + (rem.by ? ' · ' + person(rem.by) : '') : S.lastReminded(fmtDate(rem.date), person(rem.by))) : S.notReminded;
  return `<article class="card" aria-label="${e(c.name)}">
    <div class="row top"><div class="stack-xs"><a class="strong big-text plain-link" href="#/customer/${encodeURIComponent(c.id)}" aria-label="${e(S.viewCustomer(c.name))}">${e(c.name)} ${icon('chev', 14, 'class="chev flip"')}</a>
      <span class="small">${e([c.type, S.limitLine(iqd(c.limit), c.overLimit)].filter(Boolean).join(' · '))}</span></div>
      <span class="num amount">${e(iqd(c.balance))}</span></div>
    <span class="chip ${late ? 'late' : ''}">${e(late ? S.overdueChip(iqd(c.overdue), c.overdueDays) : S.notDue)}</span>
    ${late && can('sendReminders') ? `<span class="small">${e(remText)}</span>` : ''}
    <div class="btn-row">
      <button type="button" class="btn small ghost" data-act="openSheet" data-arg="payment:${e(c.id)}">${e(S.recordPayment)}</button>
      ${can('sendReminders') ? (c.phone ? `<button type="button" class="btn small dark" data-act="openSheet" data-arg="reminder:${e(c.id)}">${icon('chat', 16)}${e(S.remind)}</button>` : `<button type="button" class="btn small dark" disabled>${e(S.noPhoneShort)}</button>`) : ''}
    </div>
  </article>`;
}

function debtsView() {
  const st = app.state;
  const owing = st.customers.filter(c => c.balance > 0);
  const total = owing.reduce((a, c) => a + c.balance, 0);
  const overdue = owing.filter(c => c.overdue > 0).sort((a, b) => b.overdueDays - a.overdueDays || b.overdue - a.overdue);
  const notDue = owing.filter(c => !(c.overdue > 0)).sort((a, b) => b.balance - a.balance);
  const advances = st.customers.filter(c => c.balance < 0).sort((a, b) => a.balance - b.balance);
  return `<div class="stack">
    ${header(S.debtsTitle, owing.length ? S.debtsSub(iqd(total), owing.length) : '')}
    ${!owing.length ? `<div class="empty"><p>${e(S.noDebts)}</p></div>` : ''}
    ${overdue.length ? `<div class="section-head"><h2 class="title-s">${e(S.overdueListTitle)} <span class="badge bad-badge">${overdue.length}</span></h2><span class="small">${e(S.overdueListSub)}</span></div>
      ${overdue.map(debtCard).join('')}` : ''}
    ${notDue.length ? `${overdue.length ? `<div class="section-head"><h2 class="title-s">${e(S.otherDebts)}</h2></div>` : ''}${notDue.map(debtCard).join('')}` : ''}
    ${advances.length ? `<section class="card" aria-labelledby="adv"><h2 class="card-title" id="adv">${e(S.advancesTitle)}</h2>
      ${advances.map(c => `<a class="list-btn" href="#/customer/${encodeURIComponent(c.id)}"><span class="grow">${e(c.name)}</span><span class="good strong">${e(iqd(-c.balance))}</span>${icon('chev', 16, 'class="chev flip"')}</a>`).join('')}
    </section>` : ''}
    ${isStaff() ? `<p class="note">${e(S.remindersByMgr)}</p>` : ''}
  </div>`;
}

// ---------- Cash ----------
function cashView() {
  const st = app.state, c = st.cash, f = app.cash;
  const r = L.cashClose(f.float, c, f.counted);
  const closed = c.closedToday;
  return `<div class="stack">
    ${header(S.cashTitle, fmtDate(st.today, true))}
    ${closed ? `<div class="banner good">${e(S.alreadyClosed(person(closed.by), closed.difference === 0 ? S.matched : closed.difference < 0 ? S.shortBy(fmt(-closed.difference)) : S.overBy(fmt(closed.difference))))}</div>` : ''}
    <div class="field strong-label"><label for="float">${e(S.openingFloat)}</label>
      <input id="float" class="input big" inputmode="numeric" placeholder="${e(S.openingPlaceholder)}" data-model="cash.float" value="${e(f.float)}">${L.num(f.float) ? `<span class="small">${e(S.echo(iqd(f.float)))}</span>` : ''}</div>
    <div class="card">
      <div class="row"><span class="muted">${e(S.openingFloat.replace(' (IQD)', ''))}</span><span>${e(fmt(f.float))}</span></div>
      <div class="row"><span class="muted">${e(S.cashSales)}</span><span>${e(fmt(c.cashSales))}</span></div>
      <div class="row"><span class="muted">${e(S.paymentsReceived)}</span><span>${e(fmt(c.cashPayments))}</span></div>
      ${c.cashExpenses ? `<div class="row"><span class="muted">${e(S.cashOut)}</span><span>− ${e(fmt(c.cashExpenses))}</span></div>` : ''}
      <div class="row total"><span>${e(S.expectedInBox)}</span><span>${e(iqd(r.expected))}</span></div>
    </div>
    <div class="field strong-label"><label for="counted">${e(S.counted)}</label>
      <input id="counted" class="input big" inputmode="numeric" placeholder="${e(S.countedPlaceholder)}" data-model="cash.counted" value="${e(f.counted)}">${L.num(f.counted) ? `<span class="small">${e(S.echo(iqd(f.counted)))}</span>` : ''}</div>
    ${r.label ? `<div class="banner ${r.matched ? 'good' : 'bad strong-banner'}" role="status">${e(r.label)}</div>` : ''}
    <button type="button" class="btn primary" data-act="sendClose" ${app.busy ? 'disabled' : ''}>${e(S.sendClose)}</button>
    ${can('seeCosts') ? `<section class="card" aria-labelledby="rc"><h2 class="card-title" id="rc">${e(S.recentCloses)}</h2>
      ${st.closes.length ? st.closes.map(x => `<div class="row"><span>${e(fmtDate(x.date) + ' · ' + person(x.by))}</span>
        <span class="strong ${x.difference === 0 ? 'good' : 'bad'}">${e(x.difference === 0 ? S.matched : x.difference < 0 ? S.shortBy(fmt(-x.difference)) : S.overBy(fmt(x.difference)))}</span></div>`).join('') : `<p class="small">${e(S.noCloses)}</p>`}
    </section>` : ''}
  </div>`;
}

// ---------- Approvals ----------
function approvalsView() {
  const st = app.state;
  const mgr = can('approveCredit');
  return `<div class="stack">
    ${header(mgr ? S.approvalsTitle : S.myPending, mgr ? S.approvalsSub : '', 'menu')}
    ${st.pending.length ? st.pending.map(p => `<article class="card" aria-label="${e(p.customerName)}">
      <div class="row top"><div class="stack-xs"><span class="strong big-text">${e(p.customerName)}</span>
        <span class="small">${e(S.requestedBy(person(p.soldBy), fmtDate(p.date)))} · ${e(p.saleId)}</span></div>
        <span class="num amount">${e(iqd(p.total))}</span></div>
      ${p.items.map(i => { const x = prod(i.productId); return `<div class="row"><span>${e(x ? x.name : i.productId)}</span><span class="strong">× ${e(isPacked(x) ? i.qty + ' ' + unitWord(i.pack === 'pack' ? x.unit : x.small, i.qty) : i.qty)}${i.price ? ' · ' + e(S.typedAt(iqd(i.price))) : ''}</span></div>`; }).join('')}
      ${p.discountPct ? `<span class="small">${e(S.discount)}: ${e(p.discountPct)}%</span>` : ''}
      ${p.notes ? `<p class="small">${e(S.approvalNote(p.notes))}</p>` : ''}
      ${mgr ? `<div class="btn-row">
        <button type="button" class="btn small primary" data-act="approve" data-arg="${e(p.saleId)}" ${app.busy ? 'disabled' : ''}>${icon('check', 16)}${e(S.approve)}</button>
        <button type="button" class="btn small ghost" data-act="reject" data-arg="${e(p.saleId)}" ${app.busy ? 'disabled' : ''}>${e(S.decline)}</button></div>` : ''}
    </article>`).join('') : `<div class="empty"><p>${e(S.noApprovals)}</p></div>`}
  </div>`;
}

// ---------- Menu & records ----------
function menuView() {
  const st = app.state;
  const tabs = Object.keys(L.RECORD_TABS).filter(t => t !== 'Customers' && L.RECORD_TABS[t].view.includes(role()));
  const item = (href, label, badge = '') => `<a class="list-btn" href="${href}"><span class="grow">${e(label)}</span>${badge}${icon('chev', 16, 'class="chev flip"')}</a>`;
  return `<div class="stack">
    ${header(S.menuTitle)}
    ${can('approveCredit') || st.pending.length ? `<section class="card">${item('#/approvals', can('approveCredit') ? S.approvals : S.myPending, st.pending.length ? `<span class="badge">${st.pending.length}</span>` : '')}</section>` : ''}
    <section class="card" aria-labelledby="mr"><h2 class="card-title" id="mr">${e(S.menuRecords)}</h2>
      ${item('#/customers', S.customersTitle)}${item('#/count', S.countTitle, (app.state.countReview || []).length ? `<span class="badge">${app.state.countReview.length}</span>` : '')}${tabs.map(t => item('#/records/' + t, S.tabNames[t])).join('')}</section>
    ${st.money && st.me.role === 'Owner' ? `<section class="card" aria-labelledby="mm"><h2 class="card-title" id="mm">${e(S.moneyTitle)}</h2>${item('#/money', S.moneyTitle)}${item('#/baghdad', S.baghdadTitle)}</section>` : ''}
    ${st.me.realRole === 'Owner' ? `<section class="card" aria-labelledby="ma"><h2 class="card-title" id="ma">${e(S.menuAdmin)}</h2>${can('seeActivity') ? item('#/activity', S.activityTitle) : ''}${item('#/settings', S.settings)}</section>` : ''}
    <section class="card" aria-labelledby="lng"><h2 class="card-title" id="lng">${e(S.language)}</h2>
      <div class="pills fill" role="group" aria-labelledby="lng">
        <button type="button" class="pill" lang="en" dir="ltr" aria-pressed="${S.lang === 'en'}" data-act="setLang" data-arg="en">English</button>
        <button type="button" class="pill ar" lang="ar" dir="rtl" aria-pressed="${S.lang === 'ar'}" data-act="setLang" data-arg="ar">العربية</button>
      </div>
      <p class="small">${e(S.languageHelp)}</p>
    </section>
    ${api.mock ? '' : `<button type="button" class="btn ghost" data-act="signOut">${e(S.signOut)}</button>`}
  </div>`;
}

async function loadRecords(tab) {
  app.rec = { tab, data: null, loading: true, form: {} };
  render();
  let r;
  try { r = await api.records(tab); } catch (err) { r = { ok: false, error: err.message }; }
  if (app.rec.tab !== tab) return;
  app.rec.data = r; app.rec.loading = false;
  render();
}

// Sheet column name -> words people read (translated in strings.js when available).
function colLabel(col) { return (S.cols && S.cols[col]) || col.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/I D$/, 'ID'); }

const AUTO_COLS = ['Difference', 'RecordedBy', 'CountedBy', 'GivenBy', 'PaidBy', 'ReceivedBy'];
function recordTitle(row, cols) {
  const nameCol = cols.find(c => /Name$|^Title$/.test(c));
  return nameCol && row[nameCol] ? row[nameCol] : row[cols[0]];
}
function recordsView() {
  const tab = app.param, R = app.rec;
  const title = S.tabNames[tab] || tab;
  if (!R.data) return `<div class="stack">${header(title, '', 'menu')}${skeletonList()}</div>`;
  if (!R.data.ok) return `<div class="stack">${header(title, '', 'menu')}<div class="banner bad">${e(R.data.error)}</div></div>`;
  const cols = R.data.columns.length ? R.data.columns : (R.data.rows[0] ? Object.keys(R.data.rows[0]) : []);
  return `<div class="stack">
    ${header(title, '', 'menu')}
    ${R.data.canAdd ? `<button type="button" class="btn primary" data-act="openSheet" data-arg="record">${icon('plus', 18)}${e(S.addRecord(title))}</button>` : ''}
    ${R.data.rows.length ? R.data.rows.map(row => {
      const t = recordTitle(row, cols);
      const rest = cols.filter(c => row[c] !== '' && row[c] !== undefined && row[c] !== t).slice(0, 5);
      return `<article class="card record"><span class="strong">${e(t)}</span>
        <dl class="kv">${rest.map(c => `<div><dt>${e(colLabel(c))}</dt><dd>${e(row[c])}</dd></div>`).join('')}</dl></article>`;
    }).join('') : `<div class="empty"><p>${e(S.noRecords)}</p></div>`}
  </div>`;
}
function skeletonList() {
  return [1, 2, 3].map(() => `<div class="card"><div class="sk" style="width:40%;height:16px"></div><div class="sk" style="width:80%;height:12px"></div></div>`).join('');
}

// Smart inputs for the generic Add form.
function fieldFor(tab, col) {
  const lists = app.state.lists || {};
  const id = 'f-' + col;
  const val = app.rec.form[col] || '';
  const label = colLabel(col);
  const sel = (opts) => `<select id="${e(id)}" class="input" data-model="rec.form.${e(col)}"><option value=""></option>${opts.map(o => `<option value="${e(o[0])}" ${o[0] === val ? 'selected' : ''}>${e(o[1])}</option>`).join('')}</select>`;
  const listOf = {
    Category: tab === 'Expenses' ? lists.ExpenseCategories : lists.Categories,
    Type: lists.CustomerTypes, Reason: tab === 'WriteOffs' ? lists.WriteOffReasons : null, RefundMethod: lists.RefundMethods, Outcome: lists.SampleOutcome, BackToStock: lists.YesNo,
    Status: tab === 'Contracts' ? lists.ContractStatus : tab === 'Leads' ? lists.LeadStatus : null,
    PaidFromCashBox: lists.YesNo, Active: lists.YesNo, Currency: lists.Currencies, Method: lists.PaymentMethods, Unit: lists.Units, Brand: lists.Brands
  }[col];
  let input;
  if (col === 'CustomerID') input = sel(app.state.customers.map(c => [c.id, c.name]));
  else if (col === 'ProductID') input = sel(app.state.products.map(p => [p.id, p.name]));
  else if (col === 'BatchID' && tab === 'Returns') input = sel([['', S.batchAuto]].concat(...app.state.products.map(p => p.batches.map(b => [b.id, b.id + ' · ' + p.name]))));
  else if (col === 'BatchID') input = sel([].concat(...app.state.products.map(p => p.batches.map(b => [b.id, b.id + ' · ' + p.name]))));
  else if (listOf && listOf.length) input = sel(listOf.filter(Boolean).map(x => [x, x]));
  else if (/Date$/.test(col)) input = `<input id="${e(id)}" class="input" type="date" data-model="rec.form.${e(col)}" value="${e(val || (col === 'Date' ? app.state.today : ''))}">`;
  else if (col === 'Notes' || col === 'Description' || col === 'Address') input = `<textarea id="${e(id)}" class="input area" data-model="rec.form.${e(col)}">${e(val)}</textarea>`;
  else if (/Qty|Amount|Value|Limit|Days|Price|Rate|IQD$/.test(col)) input = `<input id="${e(id)}" class="input" inputmode="numeric" data-model="rec.form.${e(col)}" value="${e(val)}">`;
  else input = `<input id="${e(id)}" class="input" ${col === 'Phone' ? 'type="tel"' : ''} data-model="rec.form.${e(col)}" value="${e(val)}">`;
  return `<div class="field"><label for="${e(id)}">${e(label)}</label>${input}</div>`;
}

// ---------- Settings ----------
function settingsView() {
  const st = app.state;
  if (st.me.realRole !== 'Owner') return `<div class="stack">${header(S.settingsTitle, '', 'menu')}<div class="banner bad">${e(S.noAccess)}</div></div>`;
  const cur = api.mock ? api.mockRole() : st.me.role;
  const num = (name, v) => {
    const val = app.setForm[name] !== undefined ? app.setForm[name] : v;
    return `<form class="inline-form" data-form="setting" data-name="${name}">
      <div class="field grow"><label for="s-${name}">${e(S.settingNames[name])}</label><input id="s-${name}" class="input" inputmode="numeric" data-model="setForm.${name}" value="${e(val)}"></div>
      <button type="submit" class="btn ghost" ${app.busy ? 'disabled' : ''}>${e(S.save)}</button></form>`;
  };
  const txt = (name, v) => {
    const val = app.setForm[name] !== undefined ? app.setForm[name] : v;
    return `<form class="inline-form" data-form="setting" data-name="${name}">
      <div class="field grow"><label for="s-${name}">${e(S.settingNames[name])}</label><input id="s-${name}" class="input" dir="auto" data-model="setForm.${name}" value="${e(val)}"></div>
      <button type="submit" class="btn ghost" ${app.busy ? 'disabled' : ''}>${e(S.save)}</button></form>`;
  };
  return `<div class="stack">
    ${header(S.settingsTitle, S.settingsSub, 'menu')}
    ${st.me.canPreview ? `<section class="card" aria-labelledby="va"><h2 class="card-title" id="va">${e(S.viewAs)}</h2>
      <p class="small">${e(S.viewAsHelp)}</p>
      <div class="pills fill" role="group" aria-labelledby="va">${L.ROLES.map(r => `<button type="button" class="pill" aria-pressed="${cur === r}" data-act="viewAs" data-arg="${r}">${e(nameOfRole(r))}</button>`).join('')}</div>
    </section>` : ''}
    <section class="card">
      ${num('DefaultMarkupPct', st.settings.defaultMarkupPct)}
      ${num('StaffMaxDiscountPct', st.settings.staffMaxDiscountPct)}
      ${num('DefaultCreditTermsDays', st.settings.termsDays)}
      ${num('DefaultCreditLimitIQD', fmt(st.settings.creditLimit))}
      ${num('ExpiryWarnDays', st.settings.expiryWarnDays)}
      ${num('ReorderDays', st.settings.reorderDays)}
    </section>
    <section class="card" aria-labelledby="rs"><h2 class="card-title" id="rs">${e(S.receipt)}</h2>
      ${num('ReceiptNoBase', st.settings.receiptNoBase)}
      ${txt('ReceiptPhones', st.settings.receiptPhones)}
      ${txt('ReceiptAddress', st.settings.receiptAddress)}
    </section>
    <section class="card" aria-labelledby="tm"><h2 class="card-title" id="tm">${e(S.team)}</h2>
      ${st.team.map(t => `<div class="row ruled"><span>${e(person(t.name))}</span><span class="row-start"><span class="strong">${e(titleOf(t))}</span>${t.hasEmail ? '' : `<span class="chip late">${e(S.noEmail)}</span>`}</span></div>`).join('')}
    </section>
    ${api.mock ? `<button type="button" class="btn ghost" data-act="resetDemo">${e(S.resetDemo)}</button>` : ''}
  </div>`;
}

// ---------- Company money & Baghdad ----------
function signed(n) { return (n < 0 ? '− ' : '+ ') + iqd(Math.abs(n)); }

function moneyCards() {
  const st = app.state, m = st.money, b = st.baghdad;
  if (!m || !b) return '';
  const owner = st.me.realRole === 'Owner' && role() === 'Owner';
  const notSet = (title, help, sheet) => `<div class="card">
      <span class="k-label">${e(title)}</span><span class="k-value muted-text">${e(S.moneyNotSet)}</span>
      <p class="small">${e(owner ? help : S.moneyNotSetPartner)}</p>
      ${owner ? `<button type="button" class="btn small primary" data-act="openSheet" data-arg="${sheet}">${e(S.setStart)}</button>` : ''}
    </div>`;
  const moneyCard = m.isSet ? `<a class="card money-card" href="#/money">
      <span class="row"><span class="k-label">${e(S.moneyTitle)}</span>${icon('chev', 16, 'class="chev flip"')}</span>
      <span class="k-value big-num ${m.balance < 0 ? 'bad' : ''}">${e(iqd(m.balance))}</span>
      <span class="k-sub">${e(S.profitAfterExp)}: <span class="good strong">${e(iqd(m.profitNet))}</span></span>
    </a>` : notSet(S.moneyTitle, S.moneyNotSetOwner, 'moneyStart');
  const bagCard = b.isSet ? `<div class="card money-card">
      <a class="row plain-link" href="#/baghdad"><span class="k-label">${e(S.baghdadNow)}</span>${icon('chev', 16, 'class="chev flip"')}</a>
      <a class="k-value big-num ${b.balance > 0 ? 'bad' : 'good'} plain-link" href="#/baghdad">${e(b.balance >= 0 ? iqd(b.balance) : S.overpaid(iqd(-b.balance)))}</a>
      <span class="k-sub">${e(b.lastPayment ? S.lastPayment(iqd(-b.lastPayment.amount), fmtDate(b.lastPayment.date)) : S.noPaymentsYet)}</span>
      <button type="button" class="btn small dark" data-act="openSheet" data-arg="baghdadPay">${e(S.payBaghdad)}</button>
    </div>` : notSet(S.baghdadTitle, S.baghdadNotSetOwner, 'baghdadStart');
  return `<div class="grid2 money-grid">${moneyCard}${bagCard}</div>`;
}

// debt = true: money going out is good (green) and new debt is bad (red).
function ledgerList(entries, describe, debt) {
  if (!entries.length) return `<p class="small">${e(S.noHistory)}</p>`;
  return entries.slice().reverse().slice(0, 60).map(x => {
    const d = describe(x);
    return `<div class="ledger-row">
      <div class="stack-xs grow"><span class="strong">${e(d.title)}</span><span class="small">${e([fmtDate(x.date), d.sub].filter(Boolean).join(' · '))}</span></div>
      <div class="stack-xs end"><span class="strong ${x.kind === 'start' ? '' : (x.amount < 0) !== !!debt ? 'bad' : 'good'}">${e(x.kind === 'start' ? iqd(x.amount) : signed(x.amount))}</span>
        <span class="small">${e(S.balAfter(fmt(x.balance)))}</span></div>
    </div>`;
  }).join('');
}

function moneyView() {
  const st = app.state, m = st.money;
  if (!m) return `<div class="stack">${header(S.moneyTitle, '', 'home')}<div class="banner bad">${e(S.staffHidden)}</div></div>`;
  const owner = st.me.realRole === 'Owner' && role() === 'Owner';
  if (!m.isSet) return `<div class="stack">${header(S.moneyTitle, S.moneySub, 'home')}${moneyCards()}</div>`;
  const line = (label, v, cls = '') => `<div class="row"><span class="muted">${e(label)}</span><span class="${cls}">${e(v)}</span></div>`;
  return `<div class="stack">
    ${header(S.moneyTitle, S.startedOn(fmtDate(m.startDate)), 'home')}
    <div class="card">
      ${line(S.startAmount, iqd(m.start))}
      <span class="eyebrow small-eyebrow">${e(S.moneyIn)}</span>
      ${line(S.mCashSales, '+ ' + iqd(m.cashSales), 'good')}
      ${line(S.mCustomerPayments, '+ ' + iqd(m.customerPayments), 'good')}
      <span class="eyebrow small-eyebrow">${e(S.moneyOut)}</span>
      ${line(S.mBaghdad, '− ' + iqd(m.baghdadPayments), 'bad')}
      ${line(S.mExpenses, '− ' + iqd(m.expenses), 'bad')}
      ${m.refunds ? line(S.mRefunds, '− ' + iqd(m.refunds), 'bad') : ''}
      ${line(S.mWithdrawals, '− ' + iqd(m.withdrawals), 'bad')}
      <div class="row total"><span>${e(S.moneyNow)}</span><span>${e(iqd(m.balance))}</span></div>
    </div>
    <div class="btn-row">
      <button type="button" class="btn small dark" data-act="openSheet" data-arg="baghdadPay">${e(S.payBaghdad)}</button>
      <button type="button" class="btn small ghost" data-act="openSheet" data-arg="withdraw">${e(S.takeOut)}</button>
    </div>
    <section class="card" aria-labelledby="pic"><h2 class="card-title" id="pic">${e(S.moneyPicture)}</h2>
      ${line(S.profitSinceStart, iqd(m.profitGross), 'good strong')}
      ${line(S.profitAfterExp, iqd(m.profitNet), (m.profitNet < 0 ? 'bad' : 'good') + ' strong')}
      ${line(S.customersOweUs, iqd(m.customersOwe))}
      ${m.advancesHeld ? line(S.advancesHeld, iqd(m.advancesHeld)) : ''}
      ${m.baghdadOwed !== null ? line(S.weOweBaghdad, iqd(m.baghdadOwed), 'bad') : ''}
      <p class="small">${e(S.profitNote)}</p>
    </section>
    <section class="card" aria-labelledby="mh"><h2 class="card-title" id="mh">${e(S.history)}</h2>
      ${ledgerList(m.entries, x => ({ title: S.kinds[x.kind], sub: [x.who, person(x.by), x.notes, x.ref].filter(Boolean).join(' · ') }))}
    </section>
    ${owner ? `<button type="button" class="btn ghost" data-act="openSheet" data-arg="moneyStart">${e(S.changeStart)}</button>` : ''}
  </div>`;
}

function baghdadView() {
  const st = app.state, b = st.baghdad;
  if (!b) return `<div class="stack">${header(S.baghdadTitle, '', 'home')}<div class="banner bad">${e(S.staffHidden)}</div></div>`;
  const owner = st.me.realRole === 'Owner' && role() === 'Owner';
  if (!b.isSet) return `<div class="stack">${header(S.baghdadTitle, S.baghdadSub, 'home')}${moneyCards()}</div>`;
  return `<div class="stack">
    ${header(S.baghdadTitle, S.startedOn(fmtDate(b.startDate)), 'home')}
    <div class="card">
      <div class="row"><span class="muted">${e(S.startAmount)}</span><span>${e(iqd(b.start))}</span></div>
      <div class="row"><span class="muted">${e(S.baghdadAdded)}</span><span class="bad">+ ${e(iqd(b.added))}</span></div>
      <div class="row"><span class="muted">${e(S.baghdadPaid)}</span><span class="good">− ${e(iqd(b.paid))}</span></div>
      <div class="row total"><span>${e(S.baghdadNow)}</span><span class="${b.balance > 0 ? 'bad' : 'good'}">${e(b.balance >= 0 ? iqd(b.balance) : S.overpaid(iqd(-b.balance)))}</span></div>
    </div>
    <button type="button" class="btn primary" data-act="openSheet" data-arg="baghdadPay">${e(S.payBaghdad)}</button>
    <section class="card" aria-labelledby="bh"><h2 class="card-title" id="bh">${e(S.history)}</h2>
      ${ledgerList(b.entries, x => x.kind === 'batch'
        ? { title: S.kinds.batch + ' ' + x.ref, sub: S.batchLine(x.qty, x.product, fmt(x.unitPrice)) }
        : x.kind === 'payment'
          ? { title: S.kinds.payment, sub: [x.currency === 'USD' ? fmt(x.original) + ' USD' : '', S.methods[x.method] || x.method, person(x.by), x.notes].filter(Boolean).join(' · ') }
          : { title: S.kinds.start, sub: '' }, true)}
    </section>
    ${owner ? `<button type="button" class="btn ghost" data-act="openSheet" data-arg="baghdadStart">${e(S.changeStart)}</button>` : ''}
  </div>`;
}

// ---------- Customers ----------
function custStatus(c) {
  return c.balance > 0 ? { text: S.owesUs(iqd(c.balance)), cls: 'bad' } : c.balance < 0 ? { text: S.paidAdvance(iqd(-c.balance)), cls: 'good' } : { text: S.settled, cls: 'muted-text' };
}

function customersView() {
  const list = app.state.customers.slice().sort((a, b) => a.name.localeCompare(b.name));
  const canAdd = app.rec.tab === 'Customers' && app.rec.data && app.rec.data.ok && app.rec.data.canAdd;
  return `<div class="stack">
    ${header(S.customersTitle, '', 'menu')}
    ${canAdd ? `<button type="button" class="btn primary" data-act="openSheet" data-arg="record">${icon('plus', 18)}${e(S.addCustomer)}</button>` : ''}
    <section class="card">
      ${list.length ? list.map(c => { const s = custStatus(c); return `<a class="list-btn" href="#/customer/${encodeURIComponent(c.id)}">
        <span class="alert-text"><span class="alert-title">${e(c.name)}</span><span class="alert-sub ${s.cls}">${e(s.text)}${c.overdue > 0 ? ' · ' + e(S.overdueChip(iqd(c.overdue), c.overdueDays)) : ''}</span></span>
        ${icon('chev', 16, 'class="chev flip"')}</a>`; }).join('') : `<p class="small">${e(S.noRecords)}</p>`}
    </section>
  </div>`;
}

async function loadStatement(id) {
  app.stmt = { id, data: null };
  render();
  let r;
  try { r = await api.statement(id); } catch (err) { r = { ok: false, error: err.message }; }
  if (app.stmt.id !== id) return;
  app.stmt.data = r;
  render();
}

function stmtTitle(x) {
  return S.stKinds[x.kind] + (x.ref ? ' ' + x.ref : '');
}

function customerView() {
  const id = app.param;
  const c = cust(id);
  const back = 'customers';
  if (!c) return `<div class="stack">${header(S.customersTitle, '', back)}<div class="banner bad">${e(S.noRecords)}</div></div>`;
  const d = app.stmt && app.stmt.id === id ? app.stmt.data : null;
  const banner = c.balance > 0
    ? `<div class="banner bad strong-banner">${e(S.owesBanner(c.name, iqd(c.balance)))}</div>`
    : c.balance < 0
      ? `<div class="banner good">${e(S.advanceBanner(c.name, iqd(-c.balance)))}<span class="banner-sub">${e(S.advanceHelp)}</span></div>`
      : `<div class="banner neutral">${e(S.settledBanner(c.name))}</div>`;
  const link = d && d.ok && c.phone ? L.whatsappLink(c.phone, L.statementText(d, app.state.settings.businessName, app.state.today)) : '';
  return `<div class="stack">
    ${header(c.name, c.type, back)}
    ${banner}
    <div class="card">
      <div class="row"><span class="muted">${e(S.creditLimit)}</span><span>${e(iqd(c.limit))}</span></div>
      <div class="row"><span class="muted">${e(S.overdueNow)}</span><span class="${c.overdue > 0 ? 'bad strong' : ''}">${e(c.overdue > 0 ? S.overdueChip(iqd(c.overdue), c.overdueDays) : '–')}</span></div>
      <div class="row"><span class="muted">${e(S.terms)}</span><span>${e(S.termsDays(c.terms))}</span></div>
      ${c.phone ? `<div class="row"><span class="muted">${e(S.phone)}</span><a href="tel:${e(c.phone.replace(/\s/g, ''))}">${e(c.phone)}</a></div>` : ''}
    </div>
    <div class="btn-row">
      <button type="button" class="btn small ghost" data-act="openSheet" data-arg="payment:${e(c.id)}">${e(S.recordPayment)}</button>
      <button type="button" class="btn small ghost" data-act="newSaleFor" data-arg="${e(c.id)}">${e(S.newSaleFor)}</button>
    </div>
    ${link ? `<a class="btn primary" href="${e(link)}" target="_blank" rel="noopener">${icon('chat', 18)}${e(S.sendStatement)}</a>` : ''}
    ${!d ? skeletonList() : !d.ok ? `<div class="banner bad">${e(d.error)}</div>` : `
    <div class="card">
      <div class="row"><span class="muted">${e(S.totalCredit)}</span><span>${e(iqd(d.totals.creditSales))}</span></div>
      <div class="row"><span class="muted">${e(S.totalPaid)}</span><span class="good">− ${e(iqd(d.totals.paid))}</span></div>
      ${d.totals.returned ? `<div class="row"><span class="muted">${e(S.totalReturned)}</span><span class="good">− ${e(iqd(d.totals.returned))}</span></div>` : ''}
      <div class="row total"><span>${e(S.balanceLabel)}</span><span class="wrap ${custStatus(c).cls}">${e(custStatus(c).text)}</span></div>
      <div class="row"><span class="muted">${e(S.totalCash)}</span><span>${e(iqd(d.totals.cashSales))}</span></div>
    </div>
    <section class="card" aria-labelledby="stm"><h2 class="card-title" id="stm">${e(S.statement)}</h2>
      ${d.entries.length ? d.entries.slice().reverse().map(x => `<article class="ledger-row stmt ${x.kind}">
        <div class="stack-xs grow">
          <span class="strong">${e(stmtTitle(x))}</span>
          <span class="small">${e([fmtDate(x.date), x.kind === 'creditSale' && x.dueDate ? S.due(fmtDate(x.dueDate)) : '', x.kind === 'payment' ? (S.methods[x.method] || x.method) : '', person(x.by)].filter(Boolean).join(' · '))}</span>
          ${x.items && x.items.length ? `<ul class="items">${x.items.map(i => `<li>${e(i.qty + ' × ' + i.product + ' @ ' + fmt(i.unitPrice))}</li>`).join('')}</ul>` : ''}
          ${x.kind === 'cashSale' || x.kind === 'creditSale' ? `<a class="small-link" href="#/receipt/${encodeURIComponent(x.ref)}">${e(S.receipt)}</a>` : ''}
        </div>
        <div class="stack-xs end">
          <span class="strong ${x.amount > 0 ? 'bad' : x.amount < 0 ? 'good' : ''}">${e(x.amount > 0 ? '+ ' + iqd(x.amount) : x.amount < 0 ? '− ' + iqd(-x.amount) : iqd(x.total))}</span>
          ${x.kind === 'pending' || x.kind === 'cashSale' || x.kind === 'returnCash' ? '' : `<span class="small">${e(x.balance < 0 ? S.advanceAfter(fmt(-x.balance)) : S.balAfter(fmt(x.balance)))}</span>`}
        </div>
      </article>`).join('') : `<p class="small">${e(S.noEntries)}</p>`}
    </section>`}
  </div>`;
}

// ---------- Sheets (bottom panels) ----------
function sheetView() {
  const sh = app.sheet;
  let title = '', content = '';
  if (sh.type === 'addProduct') {
    title = S.pickProduct;
    content = productList('addItem', true);
  } else if (sh.type === 'payment') {
    const c = cust(sh.customerId), p = app.pay;
    title = S.paymentFrom(c.name);
    content = `<p class="small">${e(S.balanceNow(iqd(c.balance)))}</p>
      <form class="stack" data-form="payment" novalidate>
        <div class="field strong-label"><label for="p-amt">${e(S.amount)}</label><input id="p-amt" class="input big" inputmode="decimal" data-model="pay.amount" value="${e(p.amount)}" required>${L.num(p.amount) ? `<span class="small">${e(S.echo(fmt(p.amount) + ' ' + p.currency))}</span>` : ''}</div>
        <div class="stack-s"><span class="label" id="p-cur">${e(S.currencyLabel)}</span><div class="pills fill" role="group" aria-labelledby="p-cur">
          ${['IQD', 'USD'].map(x => `<button type="button" class="pill" aria-pressed="${p.currency === x}" data-act="payCur" data-arg="${x}">${x}</button>`).join('')}</div></div>
        ${p.currency === 'USD' ? `<div class="field"><label for="p-rate">${e(S.exchangeRate)}</label><input id="p-rate" class="input" inputmode="numeric" data-model="pay.rate" value="${e(p.rate)}"></div>` : ''}
        <div class="stack-s"><span class="label" id="p-m">${e(S.method)}</span><div class="pills fill" role="group" aria-labelledby="p-m">
          ${Object.keys(S.methods).map(x => `<button type="button" class="pill" aria-pressed="${p.method === x}" data-act="payMethod" data-arg="${x}">${e(S.methods[x])}</button>`).join('')}</div></div>
        <div class="field"><label for="p-notes">${e(S.notes)}</label><input id="p-notes" class="input" data-model="pay.notes" value="${e(p.notes)}"></div>
        <button type="submit" class="btn primary" ${app.busy ? 'disabled' : ''}>${e(S.savePayment)}</button>
      </form>`;
  } else if (sh.type === 'receipt') {
    title = sh.pending ? S.pendingTitle(sh.saleId) : S.receiptTitle(sh.saleId);
    const lines = sh.priced.lines.map(l => S.priceLine(l.qty, fmt(l.unitPrice), l.batchId) + ' = ' + iqd(l.total));
    const text = S.receiptText(app.state.settings.businessName, sh.saleId, fmtDate(app.state.today), lines, iqd(sh.priced.total), sh.pay === 'Cash' ? S.cash : S.credit);
    content = `<div class="card totals">
        ${sh.priced.lines.map(l => `<div class="row"><span class="muted">${e(S.priceLine(l.qty, fmt(l.unitPrice), l.batchId))}</span><span>${e(iqd(l.total))}</span></div>`).join('')}
        <div class="row total"><span>${e(S.total)}</span><span>${e(iqd(sh.priced.total))}</span></div>
      </div>
      ${!sh.pending && sh.customer && sh.customer.phone ? `<a class="btn primary" href="${e(L.whatsappLink(sh.customer.phone, text))}" target="_blank" rel="noopener">${icon('chat', 18)}${e(S.sendReceipt)}</a>` : ''}
      ${!sh.pending && sh.customer && !sh.customer.phone ? `<p class="small">${e(S.noPhone)}</p>` : ''}
      ${sh.pending ? '' : `<button type="button" class="btn ghost" data-act="openReceipt" data-arg="${e(sh.saleId)}">${icon('sell', 18)}${e(S.receipt)}</button>`}
      <button type="button" class="btn ghost" data-act="closeSheet">${e(S.anotherSale)}</button>`;
  } else if (sh.type === 'reminder') {
    const c = cust(sh.customerId), lang = app.remindLang;
    const msg = L.reminderText(c, app.state.settings, lang);
    title = S.reminderTitle(c.name);
    content = `<div class="stack-s"><span class="label" id="r-lang">${e(S.messageLang)}</span><div class="pills fill" role="group" aria-labelledby="r-lang">
        <button type="button" class="pill ar" lang="ar" aria-pressed="${lang === 'ar'}" data-act="remLang" data-arg="ar">العربية</button>
        <button type="button" class="pill" lang="en" aria-pressed="${lang === 'en'}" data-act="remLang" data-arg="en">English</button></div></div>
      <pre class="msg" lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}">${e(msg)}</pre>
      <p class="small">${e(S.reminderHelp)}</p>
      <a class="btn primary" href="${e(L.whatsappLink(c.phone, msg))}" target="_blank" rel="noopener" data-act="sendReminder" data-arg="${e(c.id)}">${icon('chat', 18)}${e(S.openWhatsapp)}</a>`;
  } else if (sh.type === 'priceBatch') {
    const b = (app.state.needsPrice || []).find(x => x.id === sh.batchId) || { id: sh.batchId, product: '', productId: '', qty: 0 };
    const p = prod(b.productId), f = app.pform;
    const packed = isPacked(p), per = packed ? p.perPack : 1;
    const landed = (L.num(f.price) + L.num(f.ship)) / per;
    const markup = p && p.markupPct !== null ? p.markupPct : app.state.settings.defaultMarkupPct;
    const sug = L.suggestedPrice(landed, markup);
    title = S.priceBatchTitle(b.id, b.product);
    content = `<p class="small">${e(S.waitingLine(isPacked(p) ? qtyOf(p, b.qty) : b.qty, isPacked(p) ? '' : unitWord(p ? p.unit : '', b.qty), fmtDate(b.received), person(b.by)))}</p>
      <form class="stack" data-form="priceBatch" novalidate>
        <div class="grid2">
          <div class="field"><label for="pb-price">${e(packed ? S.pricePerPack(unitWord(p.unit, 1)) : S.pricePerUnit)}</label><input id="pb-price" class="input" inputmode="numeric" data-model="pform.price" value="${e(f.price)}"></div>
          <div class="field"><label for="pb-ship">${e(packed ? S.shipPerPack(unitWord(p.unit, 1)) : S.shipPerUnit)}</label><input id="pb-ship" class="input" inputmode="numeric" data-model="pform.ship" value="${e(f.ship)}"></div>
        </div>
        <div class="row"><span class="muted">${e(packed ? S.realCostPer(unitWord(p.small, 1)) : S.realCost)}</span><span class="strong">${e(iqd(landed))}</span></div>
        ${sug ? `<div class="row"><span class="muted">${e(S.suggestedPrice)} (${e(markup)}%)</span><span class="row-start"><span class="strong">${e(iqd(sug))}</span><button type="button" class="btn small ghost" data-act="usePform" data-arg="${sug}">${e(S.useSuggested)}</button></span></div>` : ''}
        <div class="field strong-label"><label for="pb-sell">${e(packed ? S.sellPerSmall(unitWord(p.small, 1)) : S.sellingPrice)}</label><input id="pb-sell" class="input must" inputmode="numeric" placeholder="${e(S.sellingPlaceholder)}" data-model="pform.sell" value="${e(f.sell)}" required>${L.num(f.sell) ? `<span class="small">${e(packed ? S.packEcho(iqd(f.sell), unitWord(p.unit, 1), p.perPack, iqd(L.num(f.sell) * p.perPack)) : S.echo(iqd(f.sell)))}</span>` : ''}</div>
        ${app.state.baghdad && app.state.baghdad.isSet && L.num(f.price) ? `<p class="small bad">${e(S.batchAdds(iqd(L.num(f.price) / per * b.qty)))}</p>` : ''}
        <button type="submit" class="btn primary" ${app.busy ? 'disabled' : ''}>${e(S.save)}</button>
      </form>`;
  } else if (sh.type === 'moneyStart' || sh.type === 'baghdadStart') {
    const isMoney = sh.type === 'moneyStart';
    const ledger = isMoney ? app.state.money : app.state.baghdad;
    const f = app.mform;
    title = isMoney ? S.moneyStartTitle : S.baghdadStartTitle;
    content = `<p class="small">${e(ledger && ledger.isSet ? S.moneyStartFix : (isMoney ? S.moneyStartHelp : S.baghdadStartHelp))}</p>
      <form class="stack" data-form="start" novalidate>
        <div class="field strong-label"><label for="m-amt">${e(S.amount + ' (IQD)')}</label><input id="m-amt" class="input big" inputmode="numeric" data-model="mform.amount" value="${e(f.amount)}" required>${L.num(f.amount) ? `<span class="small">${e(S.echo(iqd(f.amount)))}</span>` : ''}</div>
        <button type="submit" class="btn primary" ${app.busy ? 'disabled' : ''}>${e(S.save)}</button>
      </form>`;
  } else if (sh.type === 'baghdadPay') {
    const f = app.mform, b = app.state.baghdad;
    title = S.payBaghdadTitle;
    content = `${b && b.isSet ? `<p class="small">${e(S.baghdadNow)}: ${e(iqd(b.balance))}</p>` : ''}
      <form class="stack" data-form="baghdadPay" novalidate>
        <div class="field strong-label"><label for="m-amt">${e(S.amount)}</label><input id="m-amt" class="input big" inputmode="decimal" data-model="mform.amount" value="${e(f.amount)}" required>${L.num(f.amount) ? `<span class="small">${e(S.echo(fmt(f.amount) + ' ' + f.currency))}</span>` : ''}</div>
        <div class="stack-s"><span class="label" id="m-cur">${e(S.currencyLabel)}</span><div class="pills fill" role="group" aria-labelledby="m-cur">
          ${['IQD', 'USD'].map(x => `<button type="button" class="pill" aria-pressed="${f.currency === x}" data-act="mCur" data-arg="${x}">${x}</button>`).join('')}</div></div>
        ${f.currency === 'USD' ? `<div class="field"><label for="m-rate">${e(S.exchangeRate)}</label><input id="m-rate" class="input" inputmode="numeric" data-model="mform.rate" value="${e(f.rate)}"></div>` : ''}
        <div class="stack-s"><span class="label" id="m-m">${e(S.method)}</span><div class="pills fill" role="group" aria-labelledby="m-m">
          ${Object.keys(S.methods).map(x => `<button type="button" class="pill" aria-pressed="${f.method === x}" data-act="mMethod" data-arg="${x}">${e(S.methods[x])}</button>`).join('')}</div></div>
        <div class="field"><label for="m-date">${e(S.payDate)}</label><input id="m-date" class="input" type="date" max="${e(app.state.today)}" data-model="mform.date" value="${e(f.date || app.state.today)}"></div>
        <div class="field"><label for="m-notes">${e(S.notes)}</label><input id="m-notes" class="input" data-model="mform.notes" value="${e(f.notes)}"></div>
        <button type="submit" class="btn primary" ${app.busy ? 'disabled' : ''}>${e(S.payBaghdad)}</button>
      </form>`;
  } else if (sh.type === 'newProduct') {
    const f = app.nprod, lists = app.state.lists || {};
    const units = (lists.Units && lists.Units.length ? lists.Units : ['Box', 'Piece', 'Set', 'Bag', 'Bucket', 'Can', 'Tube', 'Carton', 'Drum', 'Roll']);
    const opts = (list, val, blank) => (blank ? '<option value=""></option>' : '') + list.map(x => `<option value="${e(x)}" ${x === val ? 'selected' : ''}>${e((S.units && S.units[x]) || x)}</option>`).join('');
    const per = L.num(f.perPack), packed = per > 1;
    const bad = (k) => f.tried && k;
    title = S.newProductTitle;
    content = `<form class="stack" data-form="newProduct" novalidate>
        <div class="field strong-label"><label for="np-name">${e(S.npName)}</label><input id="np-name" class="input ${bad(!String(f.name || '').trim()) ? 'error' : ''}" dir="auto" autocomplete="off" data-model="nprod.name" value="${e(f.name || '')}" required></div>
        <div class="field strong-label"><label for="np-unit">${e(S.npPackaging)}</label><select id="np-unit" class="input ${bad(!f.unit) ? 'error' : ''}" data-model="nprod.unit" required>${opts(units, f.unit, true)}</select></div>
        <div class="grid2">
          <div class="field"><label for="np-per">${e(S.npPerPack)}</label><input id="np-per" class="input" inputmode="numeric" data-int data-model="nprod.perPack" value="${e(f.perPack || '1')}"></div>
          ${packed ? `<div class="field"><label for="np-small">${e(S.npSmall)}</label><select id="np-small" class="input" data-model="nprod.smallUnit">${opts(units.filter(u => u !== f.unit), f.smallUnit || 'Piece', false)}</select></div>` : `<div class="field"><label for="np-size">${e(S.npSize)}</label><input id="np-size" class="input" dir="auto" placeholder="${e(S.npSizeHint)}" data-model="nprod.size" value="${e(f.size || '')}"></div>`}
        </div>
        <p class="small">${e(packed && f.unit ? S.npPackEcho(unitWord(f.unit, 1), per, unitWord(f.smallUnit || 'Piece', per), unitWord(f.smallUnit || 'Piece', 1)) : S.npPerPackHelp)}</p>
        ${packed ? `<div class="field"><label for="np-size">${e(S.npSize)}</label><input id="np-size" class="input" dir="auto" placeholder="${e(S.npSizeHint)}" data-model="nprod.size" value="${e(f.size || '')}"></div>` : ''}
        <div class="grid2">
          <div class="field"><label for="np-brand">${e(S.npBrand)}</label><select id="np-brand" class="input" data-model="nprod.brand">${opts(lists.Brands || [], f.brand, true)}</select></div>
          <div class="field"><label for="np-cat">${e(S.npCategory)}</label><select id="np-cat" class="input" data-model="nprod.category">${opts(lists.Categories || [], f.category, true)}</select></div>
          <div class="field"><label for="np-min">${e(S.npMin)}</label><input id="np-min" class="input" inputmode="numeric" data-int data-model="nprod.minStock" value="${e(f.minStock || '')}"></div>
          <div class="field"><label for="np-code">${e(S.npBarcode)}</label><input id="np-code" class="input" inputmode="numeric" autocomplete="off" data-model="nprod.barcode" value="${e(f.barcode || '')}"></div>
        </div>
        <button type="submit" class="btn primary" ${app.busy ? 'disabled' : ''}>${e(S.npSave)}</button>
      </form>`;
  } else if (sh.type === 'withdraw') {
    const f = app.mform;
    title = S.takeOutTitle;
    content = `<p class="small">${e(S.takeOutHelp)}</p>
      <form class="stack" data-form="withdraw" novalidate>
        <div class="field strong-label"><label for="m-amt">${e(S.amount + ' (IQD)')}</label><input id="m-amt" class="input big" inputmode="numeric" data-model="mform.amount" value="${e(f.amount)}" required>${L.num(f.amount) ? `<span class="small">${e(S.echo(iqd(f.amount)))}</span>` : ''}</div>
        <div class="field strong-label"><label for="m-notes">${e(S.takeOutNote)}</label><textarea id="m-notes" class="input area" data-model="mform.notes" required>${e(f.notes)}</textarea></div>
        <div class="field"><label for="m-date">${e(S.dateLabel)}</label><input id="m-date" class="input" type="date" max="${e(app.state.today)}" data-model="mform.date" value="${e(f.date || app.state.today)}"></div>
        <button type="submit" class="btn primary" ${app.busy ? 'disabled' : ''}>${e(S.takeOut)}</button>
      </form>`;
  } else if (sh.type === 'record') {
    const tab = app.rec.tab;
    const cols = app.rec.data.columns.slice(1).filter(c => !AUTO_COLS.includes(c));
    title = S.addRecord(S.tabNames[tab] || tab);
    content = `<form class="stack" data-form="record" novalidate>${cols.map(c => fieldFor(tab, c)).join('')}
      <button type="submit" class="btn primary" ${app.busy ? 'disabled' : ''}>${e(S.save)}</button></form>`;
  }
  return `<div class="scrim" data-act="scrim" data-exit>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div class="grabber" aria-hidden="true"></div>
      <div class="sheet-head"><h2 class="card-title big-text" id="sheet-title">${e(title)}</h2>
        <button type="button" class="icon-btn sheet-x" data-act="closeSheet" aria-label="${e(S.close)}">${icon('x', 20)}</button></div>
      ${content}
    </div>
  </div>`;
}

// ---------- Receipt ----------
async function loadReceipt(id) {
  app.rcpt = { id, data: null, url: '', file: null };
  render();
  let r;
  try { r = await api.receipt(id); } catch (err) { r = { ok: false, error: err.message }; }
  if (app.rcpt.id !== id) return;
  if (r && r.ok) {
    try {
      const cv = await drawReceipt(r);
      const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
      app.rcpt.url = URL.createObjectURL(blob);
      app.rcpt.file = new File([blob], receiptFileName(r), { type: 'image/png' });
    } catch (err) { r = { ok: false, error: err.message || S.errorLoad }; }
  }
  if (app.rcpt.id !== id) return;
  app.rcpt.data = r;
  render();
}

function receiptView() {
  const r = app.rcpt.data;
  const back = `<button type="button" class="back-btn" data-act="back">${icon('back', 20)}<span>${e(S.back)}</span></button>`;
  if (!r) return `<div class="stack"><div class="screen-head">${back}<h1 class="title">${e(S.receipt)}</h1><p class="subtitle">${e(S.receiptLoading)}</p></div><div class="receipt-paper sk"></div></div>`;
  if (!r.ok) return `<div class="stack"><div class="screen-head">${back}<h1 class="title">${e(S.receipt)}</h1></div><div class="banner bad">${e(r.error)}</div></div>`;
  return `<div class="stack">
    <div class="screen-head">${back}<h1 class="title">${e(S.receiptNo(r.number))}</h1>
      <p class="subtitle">${e(S.receiptFor(r.customer || S.walkInName) + ' · ' + fmtDate(r.date) + ' · ' + iqd(r.total))}</p></div>
    <div class="receipt-paper"><img src="${e(app.rcpt.url)}" alt="${e(S.receiptNo(r.number) + ', ' + (r.customer || S.walkInName) + ', ' + iqd(r.total))}"></div>
    <div class="receipt-actions stack-s">
      <button type="button" class="btn primary" data-act="shareReceipt">${icon('chat', 18)}${e(S.shareReceipt)}</button>
      <div class="grid2">
        <button type="button" class="btn ghost" data-act="printReceipt">${e(S.printReceipt)}</button>
        <a class="btn ghost" href="${e(app.rcpt.url)}" download="${e(receiptFileName(r))}">${e(S.saveImage)}</a>
      </div>
      <p class="small">${e(S.shareHelp)}</p>
    </div>
    ${r.walkIn ? `<form class="card" data-form="walkInName" novalidate>
      <div class="field"><label for="rc-name">${e(S.walkInNameLabel)}</label>
        <input id="rc-name" class="input" dir="auto" autocomplete="off" maxlength="80" placeholder="${e(S.walkInNameHint)}" data-model="rcpt.name" value="${e(app.rcpt.name !== undefined ? app.rcpt.name : r.customer)}"></div>
      <button type="submit" class="btn ghost" ${app.busy ? 'disabled' : ''}>${e(S.save)}</button></form>` : ''}
  </div>`;
}

// ---------- Activity log (Owner) ----------
async function loadActivity() {
  app.activity.data = null;
  render();
  let r;
  try { r = await api.activity(); } catch (err) { r = { ok: false, error: err.message }; }
  app.activity.data = r;
  render();
}

function activityView() {
  if (!can('seeActivity')) return `<div class="stack">${header(S.activityTitle, '', 'menu')}<div class="banner bad">${e(S.noAccess)}</div></div>`;
  const r = app.activity.data, who = app.activity.who;
  const head = header(S.activityTitle, S.activitySub, 'menu');
  if (!r) return `<div class="stack">${head}${skeletonList()}</div>`;
  if (!r.ok) return `<div class="stack">${head}<div class="banner bad">${e(r.error)}</div></div>`;
  const people = [...new Set(r.rows.map(x => x.user).filter(Boolean))];
  const rows = r.rows.filter(x => !who || x.user === who);
  const days = [];
  rows.forEach(x => { const d = x.time.slice(0, 10); let g = days.find(y => y.date === d); if (!g) days.push(g = { date: d, rows: [] }); g.rows.push(x); });
  return `<div class="stack">
    ${head}
    ${people.length > 1 ? `<div class="pills fill" role="group" aria-label="${e(S.everyone)}">
      <button type="button" class="pill" aria-pressed="${!who}" data-act="actWho" data-arg="">${e(S.everyone)}</button>
      ${people.map(p => `<button type="button" class="pill" aria-pressed="${who === p}" data-act="actWho" data-arg="${e(p)}">${e(person(p))}</button>`).join('')}</div>` : ''}
    ${days.length ? days.map(g => `<section class="card" aria-label="${e(fmtDate(g.date, true))}"><h2 class="card-title">${e(fmtDate(g.date, true))}</h2>
      ${g.rows.map(x => `<div class="ledger-row">
        <span class="time num">${e(x.time.slice(11, 16))}</span>
        <div class="stack-xs grow"><span class="strong">${e((S.actionNames[x.action] || x.action) + (x.ref ? ' · ' + x.ref : ''))}</span>
          <span class="small">${e(person(x.user))}${x.amount !== null ? ' · ' + e(iqd(x.amount)) : ''}</span>
          <span class="small" dir="ltr" lang="en">${e(x.details)}</span></div>
      </div>`).join('')}</section>`).join('') : `<div class="empty"><p>${e(S.activityEmpty)}</p></div>`}
  </div>`;
}

// ---------- Stock count ----------
function countView() {
  const st = app.state, mgr = can('seeCountDifferences');
  const ps = st.products;
  const review = st.countReview || [];
  return `<div class="stack">
    ${header(S.countTitle, S.countSub, 'stock')}
    ${review.length ? `<section class="card" aria-labelledby="cr"><h2 class="card-title" id="cr">${e(S.countReviewTitle)} <span class="badge bad-badge">${review.length}</span></h2>
      ${review.map(x => `<div class="ledger-row">
        <div class="stack-xs grow"><span class="strong">${e(x.name)}</span>
          <span class="small">${e(S.countLine(qtyOf(prod(x.productId), x.system), qtyOf(prod(x.productId), x.counted)) + ' · ' + S.countReviewSub(fmtDate(x.date), person(x.by)))}</span>
          ${x.diff > 0 ? `<span class="small">${e(S.extraHelp)}</span>` : ''}</div>
        <div class="stack-xs end"><span class="strong ${x.diff < 0 ? 'bad' : 'good'}">${e(x.diff < 0 ? S.missingN(qtyOf(prod(x.productId), -x.diff)) : S.extraN(qtyOf(prod(x.productId), x.diff)))}</span>
          ${x.diff < 0 && can('writeOffCount') ? `<button type="button" class="btn small ghost" data-act="writeOff" data-arg="${e(x.countId + '|' + x.productId)}" ${app.busy ? 'disabled' : ''}>${e(S.writeOff(qtyOf(prod(x.productId), -x.diff)))}</button>` : ''}</div>
      </div>`).join('')}
    </section>` : ''}
    <form class="card" data-form="count" novalidate>
      ${mgr ? '' : `<p class="small">${e(S.countBlindNote)}</p>`}
      ${ps.map(p => `<div class="row ruled count-row">
        <label for="c-${e(p.id)}" class="stack-xs grow"><span class="strong">${e(p.name)}</span>${mgr ? `<span class="small">${e(S.inSystem(qtyOf(p, p.inStock)))}</span>` : ''}</label>
        ${isPacked(p) ? `<span class="count-pair">
          <input id="c-${e(p.id)}" class="input count-input" inputmode="numeric" data-int placeholder="${e(unitWord(p.unit, 2))}" aria-label="${e(S.countedQty + ': ' + p.name + ', ' + unitWord(p.unit, 2))}" data-model="count.${e(p.id)}|b" value="${e(app.count[p.id + '|b'] || '')}">
          <input id="c-${e(p.id)}-l" class="input count-input" inputmode="numeric" data-int placeholder="${e(unitWord(p.small, 2))}" aria-label="${e(S.countedQty + ': ' + p.name + ', ' + unitWord(p.small, 2))}" data-model="count.${e(p.id)}|l" value="${e(app.count[p.id + '|l'] || '')}"></span>`
        : `<input id="c-${e(p.id)}" class="input count-input" inputmode="numeric" data-int placeholder="${e(S.countedQty)}" aria-label="${e(S.countedQty + ': ' + p.name)}" data-model="count.${e(p.id)}" value="${e(app.count[p.id] || '')}">`}
      </div>`).join('')}
      <div class="field"><label for="c-notes">${e(S.notes)}</label><input id="c-notes" class="input" data-model="countNotes" value="${e(app.countNotes)}"></div>
      <button type="submit" class="btn primary" ${app.busy ? 'disabled' : ''}>${e(S.saveCount)}</button>
      <span class="small">${e(st.lastCount ? S.lastCounted(fmtDate(st.lastCount.date), person(st.lastCount.by)) : S.neverCounted)}</span>
    </form>
  </div>`;
}

async function saveWalkInName() {
  const id = app.rcpt.id;
  const r = await act('walkInName', { saleId: id, name: app.rcpt.name !== undefined ? app.rcpt.name : '' }, (x) => x.name ? S.nameSaved(x.name) : S.nameRemoved);
  if (r && r.ok) loadReceipt(id);   // redraw the receipt with the new name
}

async function saveCount() {
  // Boxes and loose pieces become pieces; a product with nothing typed is left out.
  const counts = [];
  app.state.products.forEach(p => {
    if (isPacked(p)) {
      const b = app.count[p.id + '|b'], l = app.count[p.id + '|l'];
      if ((b || '') !== '' || (l || '') !== '') counts.push({ productId: p.id, counted: L.num(b) * p.perPack + L.num(l) });
    } else if ((app.count[p.id] || '') !== '') counts.push({ productId: p.id, counted: app.count[p.id] });
  });
  const r = await act('stockCount', { counts, notes: app.countNotes }, (x) => x.differences ? S.countSaved(x.countId, x.mismatches) : S.countSavedStaff);
  if (r && r.ok) { app.count = {}; app.countNotes = ''; render(); }
}

// ---------- Sign-in ----------
function signInView() {
  return `<div class="signin">
    <img src="img/logo-white.png" alt="" width="240" height="78" class="signin-logo">
    <span class="brand-name">${e(S.brand)}</span>
    <span class="brand-sub">${e(S.branch)} · <span lang="${e(S.brandAltLang)}">${e(S.brandAlt)}</span></span>
    <p>${e(app.error || S.signInTitle)}</p>
    <div id="gsi"></div>
  </div>`;
}
async function mountSignIn() {
  const el = document.getElementById('gsi');
  try { await api.signIn(el); app.signIn = false; load(); }
  catch (err) { el.textContent = err.message; }
}

// ---------- Events ----------
function setPath(path, value) {
  const keys = path.split('.');
  let o = app;
  for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]];
  o[keys[keys.length - 1]] = value;
}

root.addEventListener('input', (ev) => {
  const t = ev.target;
  if (!t.dataset || !t.dataset.model) return;
  let v = t.value;
  if (t.hasAttribute('data-int')) v = v.replace(/\D/g, '');
  setPath(t.dataset.model, v);
  // A date box keeps its own cursor (day, month, year). Redrawing the screen while typing in it
  // resets that, so "2027" ended up as "0002". Save the value now and redraw when the box is left.
  if (t.type === 'date') { t.dataset.dirty = '1'; return; }
  if (t.dataset.model === 'recv.productId') app.recv.markup = null;
  if (t.dataset.model === 'recv.sell') app.recv.tried = false;
  render();
});

root.addEventListener('focusout', (ev) => {
  const t = ev.target;
  if (t && t.type === 'date' && t.dataset.dirty) { delete t.dataset.dirty; setTimeout(render, 0); }
});

root.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const f = ev.target.dataset.form;
  if (f === 'lookup') lookup(app.scan.code);
  else if (f === 'payment') savePayment();
  else if (f === 'record') saveRecord();
  else if (f === 'setting') saveSetting(ev.target.dataset.name);
  else if (f === 'batch') saveBatch();
  else if (f === 'delivery') saveDelivery();
  else if (f === 'priceBatch') {
    const b = (app.state.needsPrice || []).find(x => x.id === app.sheet.batchId), p = b ? prod(b.productId) : null;
    const amounts = isPacked(p) ? { pricePerPack: app.pform.price, shippingPerPack: app.pform.ship } : { pricePerUnit: app.pform.price, shippingPerUnit: app.pform.ship };
    sheetAct('priceBatch', Object.assign({ batchId: app.sheet.batchId, sellingPrice: app.pform.sell }, amounts), (x) => S.pricesSaved(x.batchId));
  }
  else if (f === 'start') saveStart();
  else if (f === 'count') saveCount();
  else if (f === 'walkInName') saveWalkInName();
  else if (f === 'baghdadPay') sheetAct('baghdadPay', { amount: app.mform.amount, currency: app.mform.currency, exchangeRate: app.mform.rate, method: app.mform.method, date: app.mform.date || app.state.today, notes: app.mform.notes }, (x) => S.baghdadPaidToast(iqd(x.amountIQD)));
  else if (f === 'newProduct') saveNewProduct();
  else if (f === 'withdraw') sheetAct('withdraw', { amount: app.mform.amount, notes: app.mform.notes, date: app.mform.date || app.state.today }, (x) => S.takenOut(iqd(x.amountIQD)));
});

const ACTIONS = {
  go: (a) => go(a),
  reload: () => load(),
  async mockRole(r) {
    api.setMockRole(r);
    app.sell.disc = 0; app.recv.markup = null; app.sheet = null;
    await load();
    if (app.route === 'records') loadRecords(app.param);
  },
  camera() { if (app.scan.camera === 'on') { stopScan(); app.scan.camera = 'off'; render(); } else cameraOn(); },
  pickScan(id) { app.scan.productId = id; app.scan.notFound = ''; render(); },
  scanAgain() { app.scan = { code: '', productId: '', notFound: '', camera: 'off', cameraError: '' }; render(); },
  linkBarcode(id) {
    const code = app.scan.notFound, p = prod(id);
    act('setBarcode', { productId: id, barcode: code }, S.linked(p.name)).then(r => { if (r && r.ok) { app.scan.productId = id; app.scan.notFound = ''; render(); } });
  },
  sellThis(id) { feel.haptic(); addItem(id); go('sell'); },
  addItem(id) { feel.haptic(); addItem(id); app.sheet = null; render(); },
  qty(arg) {
    feel.haptic();
    const [i, d] = arg.split(':').map(Number);
    const it = app.sell.items[i];
    it.qty = Math.max(1, (Number(it.qty) || 0) + d);
    render();
  },
  removeItem(i) { app.sell.items.splice(Number(i), 1); render(); },
  addSingle(id) { app.sell.items.push({ productId: id, qty: 1, pack: 'single', price: '' }); render(); },
  itemPack(arg) { const [i, pk] = arg.split(':'); const it = app.sell.items[Number(i)]; if (it.pack !== pk) { it.pack = pk; it.price = ''; } render(); },
  pickCust(id) { app.sell.customerId = id; if (id === 'WALKIN') app.sell.pay = 'Cash'; render(); },
  pickPay(p) {
    if (p === 'Credit' && app.sell.customerId === 'WALKIN') { toast(S.walkInCash); return; }
    app.sell.pay = p; render();
  },
  pickDisc(d) { app.sell.disc = Number(d); render(); },
  saveSale: () => saveSale(),
  markup(d) {
    const st = app.state, p = prod(app.recv.productId);
    const cur = app.recv.markup !== null ? app.recv.markup : (p && p.markupPct !== null ? p.markupPct : st.settings.defaultMarkupPct);
    app.recv.markup = Math.min(200, Math.max(0, cur + Number(d)));
    render();
  },
  useSuggested(v) { app.recv.sell = String(v); app.recv.tried = false; render(); },
  saveBatch: () => saveBatch(),
  notifyDelivery: () => act('notifyDelivery', {}, S.notified),
  sendClose: () => act('cashClose', { openingFloat: app.cash.float, counted: app.cash.counted }, S.closeSent).then(r => { if (r && r.ok) app.cash = { float: '', counted: '' }; }),
  reminded(name) { setTimeout(() => toast(S.reminderOpened(name)), 300); return true; },
  // The link itself opens WhatsApp; the log line is saved a moment later so the page isn't redrawn under the tap.
  sendReminder(id) {
    const c = cust(id), lang = app.remindLang;
    setTimeout(() => { app.sheet = null; act('reminder', { customerId: id, lang }, S.reminderOpened(c.name)); }, 300);
  },
  remLang(l) { app.remindLang = l; localStorage.setItem('ajyal.remindLang', l); render(); },
  openReceipt(id) { app.sheet = null; go('receipt', id); },
  back() { if (history.length > 1) history.back(); else go('home'); },
  shareReceipt() {
    const r = app.rcpt;
    if (!r.file) return;
    if (navigator.canShare && navigator.canShare({ files: [r.file] })) {
      navigator.share({ files: [r.file], title: S.receiptNo(r.data.number) }).catch(() => { /* closed the share panel */ });
    } else {
      const a = document.createElement('a'); a.href = r.url; a.download = r.file.name; document.body.appendChild(a); a.click(); a.remove();
      toast(S.savedInstead);
    }
  },
  printReceipt() { window.print(); },
  actWho(w) { app.activity.who = w; render(); },
  writeOff(arg) {
    const [countId, productId] = arg.split('|');
    const x = (app.state.countReview || []).find(y => y.countId === countId && y.productId === productId);
    act('countWriteOff', { countId, productId }, (r) => S.writtenOff(r.qty, x ? x.name : productId));
  },
  approve: (id) => act('approve', { saleId: id }, S.approved(id)),
  reject: (id) => act('reject', { saleId: id }, S.declined(id)),
  openSheet(arg) {
    const [type, id] = arg.split(':');
    if (type === 'payment') app.pay = { amount: '', currency: 'IQD', rate: '', method: 'Cash', notes: '' };
    if (type === 'record') app.rec.form = {};
    if (type === 'newProduct') app.nprod = { name: '', unit: '', perPack: '1', smallUnit: 'Piece', size: '', brand: '', category: '', minStock: '', barcode: '', tried: false };
    if (type === 'reminder') app.remindLang = localStorage.getItem('ajyal.remindLang') || 'ar';
    if (type === 'priceBatch') { app.pform = { price: '', ship: '', sell: '' }; app.sheet = { type, batchId: id }; app.sheetJustOpened = true; render(); return; }
    if (['moneyStart', 'baghdadStart', 'baghdadPay', 'withdraw'].includes(type)) {
      const led = type === 'moneyStart' ? app.state.money : type === 'baghdadStart' ? app.state.baghdad : null;
      app.mform = { amount: led && led.isSet ? String(led.start) : '', currency: 'IQD', rate: '', method: 'Cash', date: '', notes: '' };
    }
    app.sheet = { type, customerId: id };
    app.sheetJustOpened = true;
    render();
  },
  closeSheet() { app.sheet = null; render(); },
  payCur(c) { app.pay.currency = c; render(); },
  mCur(c) { app.mform.currency = c; render(); },
  usePform(v) { app.pform.sell = String(v); render(); },
  mMethod(m) { app.mform.method = m; render(); },
  newSaleFor(id) { app.sell.customerId = id; app.sell.pay = 'Credit'; go('sell'); },
  payMethod(m) { app.pay.method = m; render(); },
  async viewAs(r) {
    if (api.mock) { await ACTIONS.mockRole(r); return; }
    await act('setting', { name: 'ViewAs', value: r }, S.saved);
  },
  setLang(code) {
    if (code === S.lang) return;
    localStorage.setItem(LANG_KEY, code);
    location.reload();
  },
  resetDemo() { api.resetMock(); app.sell.items = []; load().then(() => toast(S.resetDone)); },
  signOut() { api.signOut(); app.state = null; app.signIn = true; render(); }
};

function addItem(id) {
  const pack = isPacked(prod(id)) ? 'pack' : 'single';
  const ex = app.sell.items.find(i => i.productId === id && (i.pack || pack) === pack);
  if (ex) ex.qty = (Number(ex.qty) || 0) + 1; else app.sell.items.push({ productId: id, qty: 1, pack, price: '' });
}

async function sheetAct(action, payload, okMsg) {
  const r = await act(action, payload, okMsg);
  if (r && r.ok) { app.sheet = null; render(); }
}

function saveStart() {
  const which = app.sheet.type;
  sheetAct(which, { amount: app.mform.amount }, S.startSaved);
}

async function savePayment() {
  const c = cust(app.sheet.customerId), p = app.pay;
  const r = await act('payment', { customerId: c.id, amount: p.amount, currency: p.currency, exchangeRate: p.rate, method: p.method, notes: p.notes }, (x) => S.paymentSaved(iqd(x.amountIQD), c.name));
  if (r && r.ok) { app.sheet = null; if (app.route === 'customer') loadStatement(app.param); else render(); }
}

async function saveNewProduct() {
  const f = app.nprod;
  if (!String(f.name || '').trim() || !f.unit) { f.tried = true; render(); toast(!String(f.name || '').trim() ? S.npNeedName : S.npNeedPackaging); return; }
  const per = L.num(f.perPack) > 1 ? Math.floor(L.num(f.perPack)) : 1;
  const r = await act('addProduct', { name: f.name, unit: f.unit, perPack: per, smallUnit: per > 1 ? (f.smallUnit || 'Piece') : '', size: f.size, brand: f.brand, category: f.category, minStock: f.minStock, barcode: f.barcode }, (x) => S.npSaved(x.name));
  if (r && r.ok) { app.recv.productId = r.productId; app.sheet = null; render(); }
}

async function saveBatch() {
  const r0 = app.recv;
  if (!L.num(r0.sell)) { r0.tried = true; render(); toast(S.sellingMissing); document.getElementById('r-sell').focus(); return; }
  const p = prod(r0.productId);
  const amounts = isPacked(p) ? { packs: r0.qty || 0, loose: r0.loose || 0, pricePerPack: r0.price, shippingPerPack: r0.ship } : { qty: r0.qty, pricePerUnit: r0.price, shippingPerUnit: r0.ship };
  const r = await act('batch', Object.assign({ productId: r0.productId, expiry: r0.expiry, dateReceived: r0.date || app.state.today, invoiceNo: r0.invoice, sellingPrice: r0.sell }, amounts),
    (x) => S.batchSaved(x.batchId, qtyOf(p, x.qty), iqd(r0.sell)));
  if (r && r.ok) { app.recv = { productId: r0.productId, qty: '', loose: '', price: '', ship: '', expiry: '', date: '', invoice: '', sell: '', tried: false, markup: null }; render(); }
}

async function saveDelivery() {
  const r0 = app.recv;
  const p = prod(r0.productId);
  const amounts = isPacked(p) ? { packs: r0.qty || 0, loose: r0.loose || 0 } : { qty: r0.qty };
  const r = await act('batch', Object.assign({ productId: r0.productId, expiry: r0.expiry, dateReceived: r0.date || app.state.today, invoiceNo: r0.invoice, notes: r0.notes || '' }, amounts), (x) => S.deliverySaved(x.batchId));
  if (r && r.ok) { app.recv = { productId: r0.productId, qty: '', loose: '', price: '', ship: '', expiry: '', date: '', invoice: '', notes: '', sell: '', tried: false, markup: null }; render(); }
}

async function saveRecord() {
  const tab = app.rec.tab;
  const r = await act('addRecord', { tab, record: app.rec.form }, (x) => S.recordSaved(x.id));
  if (r && r.ok) { app.sheet = null; loadRecords(tab); }
}

async function saveSetting(name) {
  if (app.setForm[name] === undefined) return;
  const r = await act('setting', { name, value: app.setForm[name] }, S.saved);
  if (r && r.ok) { delete app.setForm[name]; render(); }
}

root.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-act]');
  if (!t || !root.contains(t)) return;
  const name = t.dataset.act;
  if (name === 'scrim') { if (ev.target === t) ACTIONS.closeSheet(); return; }
  if (t.tagName === 'A' && name !== 'reminded' && name !== 'sendReminder') ev.preventDefault();
  if (t.disabled) return;
  const fn = ACTIONS[name];
  if (fn) fn(t.dataset.arg);
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && app.sheet) { ACTIONS.closeSheet(); return; }
  if (ev.key === 'Tab' && app.sheet) {
    // Keep keyboard focus inside the open panel.
    const items = [...document.querySelectorAll('.sheet button:not([disabled]), .sheet a[href], .sheet input, .sheet select, .sheet textarea')];
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  }
});

// ---------- Start ----------
// Pull to refresh, swipe-down panels and the rest of the iPhone feel (feel.js).
async function refresh() {
  app.refreshing = true; render();
  await load(true);
  routeData();
  app.refreshing = false; render();
}
feel.init({
  onDismissSheet: () => { app.sheet = null; render(); },
  onRefresh: refresh,
  canRefresh: () => TABS.includes(app.route) && !!app.state && !app.signIn && app.route !== 'scan'
});

readRoute();
if (!api.mock && !api.signedIn) { app.signIn = true; render(); }
else { load().then(routeData); }

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => { /* offline support is optional */ });
}

// For tests and debugging in the browser console.
window.__ajyal = { app, todayIso };
