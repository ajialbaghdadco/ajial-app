// The only place the app talks to data.
// MOCK = true: sample data from data/mock.json, kept on this device (localStorage).
// MOCK = false: the Apps Script web app over the Google Sheet. Switching is this one line:
export const MOCK = false;

// Filled in when the back end is deployed (see MORNING.md).
const API_URL = 'https://script.google.com/macros/s/AKfycbz6VqlDVj9iypOUZFTdIVI8RZ3kpg_ClsjPQHApjeDyUrhsuYyYyrPzFthxYHzFzJ_t/exec';            // Apps Script web app URL, ends in /exec
const GOOGLE_CLIENT_ID = '32544149186-5t37hpije6umm9u2rkt912as8em7utr1.apps.googleusercontent.com';   // OAuth client ID, ends in .apps.googleusercontent.com

import * as L from './logic.js';

const MOCK_KEY = 'ajyal.mock.db.v9';   // raise when mock.json gains tabs or columns
const ROLE_KEY = 'ajyal.mock.role';
const TOKEN_KEY = 'ajyal.idtoken';

// Local date and time for the activity log, e.g. 2026-12-11 14:05.
export function nowStamp() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return todayIso() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

export function todayIso() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// ---------------- Mock ----------------
let mockDb = null;
let mockSeed = null;

async function loadMock() {
  if (mockDb) return mockDb;
  const saved = localStorage.getItem(MOCK_KEY);
  if (saved) {
    try { mockDb = JSON.parse(saved); return mockDb; } catch (e) { /* fall through */ }
  }
  const res = await fetch('data/mock.json', { cache: 'no-cache' });
  mockSeed = await res.json();
  mockDb = JSON.parse(JSON.stringify(mockSeed));
  return mockDb;
}

function saveMock() { localStorage.setItem(MOCK_KEY, JSON.stringify(mockDb)); }

// The demo person is stored as a role, or role|name when two people share a role (two owners).
function mockUser() {
  const [role, name] = (localStorage.getItem(ROLE_KEY) || 'Owner').split('|');
  const row = (mockDb.Users || []).find(u => u.Role === role && (!name || u.Name === name)) || { Name: name || role };
  const email = row.Email || role.toLowerCase() + '@demo';
  const owner = L.readSettings(mockDb.Settings).ownerEmail;
  return { name: row.Name, email, role, realRole: role, canPreview: role === 'Owner' && (!owner || email.toLowerCase() === owner) };
}

function columnsOf(tab) {
  const rows = mockDb[tab] || [];
  if (rows.length) return Object.keys(rows[0]);
  return (mockDb._columns && mockDb._columns[tab]) || [];
}

const wait = (ms) => new Promise(r => setTimeout(r, ms));

const mockActions = {
  sale: (db, p, u, t) => L.planSale(db, p, u, t),
  approve: (db, p, u, t) => L.planApprove(db, p.saleId, u, t),
  reject: (db, p, u) => L.planReject(db, p.saleId, u),
  payment: (db, p, u, t) => L.planPayment(db, p, u, t),
  batch: (db, p, u, t) => L.planBatch(db, p, u, t),
  cashClose: (db, p, u, t) => L.planCashClose(db, p, u, t),
  addRecord: (db, p, u, t) => L.planRecord(db, p.tab, p.record, u, t, columnsOf(p.tab)),
  setting: (db, p, u) => L.planSetting(db, p.name, p.value, u),
  setBarcode: (db, p, u) => L.planSetBarcode(db, p.productId, p.barcode, u),
  addProduct: (db, p, u) => L.planAddProduct(db, p, u),
  notifyDelivery: () => ({ ok: true, ops: [] }),
  baghdadStart: (db, p, u, t) => L.planBaghdadStart(db, p, u, t),
  moneyStart: (db, p, u, t) => L.planMoneyStart(db, p, u, t),
  baghdadPay: (db, p, u, t) => L.planBaghdadPayment(db, p, u, t),
  withdraw: (db, p, u, t) => L.planWithdrawal(db, p, u, t),
  priceBatch: (db, p, u, t) => L.planPriceBatch(db, p, u, t),
  reminder: (db, p, u, t) => L.planReminder(db, p, u, t),
  walkInName: (db, p, u) => L.planWalkInName(db, p, u),
  stockCount: (db, p, u, t) => L.planStockCount(db, p, u, t),
  countWriteOff: (db, p, u, t) => L.planCountWriteOff(db, p, u, t)
};

// ---------------- Live ----------------
let idToken = sessionStorage.getItem(TOKEN_KEY) || '';

async function post(body) {
  if (!API_URL) throw new Error('The app is not connected to the Sheet yet.');
  const res = await fetch(API_URL, {
    method: 'POST',
    // text/plain keeps this a "simple" request, so Apps Script needs no CORS preflight.
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(Object.assign({ token: idToken, today: todayIso(), lang: L.getLang() }, body))
  });
  const data = await res.json();
  if (data && data.code === 'auth') { idToken = ''; sessionStorage.removeItem(TOKEN_KEY); }
  return data;
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.async = true; s.onload = resolve; s.onerror = () => reject(new Error('Could not load ' + src));
    document.head.appendChild(s);
  });
}

// ---------------- Public ----------------
export const api = {
  mock: MOCK,

  get signedIn() { return MOCK || !!idToken; },

  // Email inside the Google sign-in token (only to keep each person's saved screen apart on a shared phone;
  // the server never trusts it and checks the token itself).
  get email() {
    if (MOCK || !idToken) return '';
    try { return String(JSON.parse(atob(idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || '').toLowerCase(); }
    catch (e) { return ''; }
  },

  // Live mode: draws the Google button into `el` and resolves once signed in.
  async signIn(el) {
    if (MOCK) return true;
    if (!GOOGLE_CLIENT_ID) throw new Error('Google sign-in is not set up yet.');
    await loadScript('https://accounts.google.com/gsi/client');
    return new Promise((resolve) => {
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        auto_select: true,
        callback: (resp) => { idToken = resp.credential; sessionStorage.setItem(TOKEN_KEY, idToken); resolve(true); }
      });
      window.google.accounts.id.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with' });
      window.google.accounts.id.prompt();
    });
  },

  signOut() {
    idToken = '';
    sessionStorage.removeItem(TOKEN_KEY);
    if (window.google && window.google.accounts) window.google.accounts.id.disableAutoSelect();
  },

  async state() {
    if (MOCK) {
      await loadMock();
      await wait(250);
      return { ok: true, state: L.buildState(mockDb, mockUser(), todayIso()) };
    }
    return post({ action: 'state' });
  },

  async call(action, payload) {
    if (MOCK) {
      await loadMock();
      await wait(150);
      const fn = mockActions[action];
      if (!fn) return { ok: false, error: 'Unknown action' };
      const u = mockUser();
      const r = fn(mockDb, payload || {}, u, todayIso());
      if (r.ok && r.ops) {
        r.ops.push(L.activityOp(mockDb, action, payload || {}, r, u, nowStamp()));   // same as the back end
        L.applyOps(mockDb, r.ops); saveMock();
      }
      if (u.role === 'Staff') { delete r.differences; delete r.priced; delete r.landed; }   // same as the server
      return r;
    }
    return post(Object.assign({ action }, payload || {}));
  },

  async records(tab) {
    if (MOCK) {
      await loadMock();
      await wait(120);
      return L.listRecords(mockDb, tab, mockUser(), columnsOf(tab));
    }
    return post({ action: 'records', tab });
  },

  async statement(customerId) {
    if (MOCK) {
      await loadMock();
      await wait(120);
      return L.customerStatement(mockDb, customerId, todayIso());
    }
    return post({ action: 'statement', customerId });
  },

  async activity() {
    if (MOCK) { await loadMock(); await wait(120); return L.activityList(mockDb, mockUser()); }
    return post({ action: 'activity' });
  },

  async receipt(saleId) {
    if (MOCK) { await loadMock(); await wait(80); return L.receiptData(mockDb, saleId, mockUser()); }
    return post({ action: 'receipt', saleId });
  },

  // Testing only: pick which person the demo runs as.
  mockRole() { return (localStorage.getItem(ROLE_KEY) || 'Owner').split('|')[0]; },
  mockPerson() { return localStorage.getItem(ROLE_KEY) || 'Owner'; },
  setMockRole(role) { localStorage.setItem(ROLE_KEY, role); },
  resetMock() { localStorage.removeItem(MOCK_KEY); mockDb = null; }
};
