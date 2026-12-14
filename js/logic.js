// Business rules for Ajyal Baghdad. ONE copy, used by:
//   - the app (mock mode), as an ES module
//   - the tests in /tests
//   - the Apps Script back end: tools/build-backend.mjs copies this file to backend/Logic.gs
// Keep it plain JavaScript: no imports, no browser or Node APIs, no ?. or ?? (Apps Script safety).

// ---------- Basics ----------

// "2,000,000" -> 2000000, "20%" -> 20, "500,000." -> 500000, 0.05 stays 0.05, "" -> 0
export function num(v) {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  var s = String(v).replace(/[,\s]/g, '').replace(/IQD|د\.ع\.?/g, '').replace(/%$/, '').replace(/\.$/, '');
  var n = parseFloat(s);
  return isFinite(n) ? n : 0;
}

export function fmt(n) {
  var r = Math.round(num(n));
  var neg = r < 0;
  var s = String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (neg ? '-' : '') + s;
}

// Language for messages shown to people. Data written to the Sheet always stays in English.
var LANG = 'en';
export function setLang(l) { LANG = l === 'ar' ? 'ar' : 'en'; }
export function getLang() { return LANG; }
function tr(en, ar) { return LANG === 'ar' ? ar : en; }

export function iqd(n) { return fmt(n) + tr(' IQD', ' د.ع'); }

export function pctText(n) { return (Math.round(num(n) * 10) / 10) + '%'; }

// Dates are 'YYYY-MM-DD' strings everywhere in the logic.
export function addDays(iso, days) {
  if (!iso) return '';
  var p = iso.split('-');
  var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  d.setUTCDate(d.getUTCDate() + Math.round(num(days)));
  return d.toISOString().slice(0, 10);
}

export function daysBetween(fromIso, toIso) {
  if (!fromIso || !toIso) return 0;
  var a = fromIso.split('-'), b = toIso.split('-');
  return Math.round((Date.UTC(+b[0], +b[1] - 1, +b[2]) - Date.UTC(+a[0], +a[1] - 1, +a[2])) / 86400000);
}

export function monthStart(iso) { return iso.slice(0, 8) + '01'; }

// Returns: the Sheet keeps the refund in RefundIQD (AmountIQD accepted too) and only puts goods
// back on the shelf when BackToStock is Yes, the same as the R_StockByBatch and R_Balances reports.
function refundOf(r) { return num(r.RefundIQD) || num(r.AmountIQD); }
function backToStock(r) { return r.BackToStock === undefined ? true : isYes(r.BackToStock); }

function isYes(v) { return String(v || '').trim().toLowerCase() === 'yes'; }
function notCancelled(s) { return String(s.Status || '') !== 'Cancelled'; }
function round(n) { return Math.round(n); }

// Next ID like S0001: highest number already used with that prefix, plus one.
export function nextId(rows, field, prefix, width) {
  var max = 0;
  (rows || []).forEach(function (r) {
    var id = String(r[field] || '');
    if (id.indexOf(prefix) === 0) {
      var n = parseInt(id.slice(prefix.length), 10);
      if (isFinite(n) && n > max) max = n;
    }
  });
  var s = String(max + 1);
  while (s.length < (width || 3)) s = '0' + s;
  return prefix + s;
}

// ---------- Settings & roles ----------

export var ROLES = ['Owner', 'Partner', 'Staff'];

export function readSettings(rows) {
  var m = {};
  (rows || []).forEach(function (r) { m[String(r.Setting || '').trim()] = r.Value; });
  return {
    businessName: m.BusinessName || 'Ajyal Baghdad - Kirkuk branch',
    businessNameAr: m.BusinessNameAr || 'شركة اجيال بغداد - فرع كركوك',
    // Warn when a batch expires within this many days; and when stock will last fewer than reorderDays.
    expiryWarnDays: num(m.ExpiryWarnDays) || 90,
    reorderDays: num(m.ReorderDays) || 14,
    // Receipts: the app's receipt number = ReceiptNoBase + the sale number (S0001 -> base + 1).
    receiptNoBase: num(m.ReceiptNoBase),
    receiptPhones: String(m.ReceiptPhones || '0771 417 1336 - 0770 681 6001'),
    receiptAddress: String(m.ReceiptAddress || 'كركوك / مقابل غرفة تجارة كركوك'),
    defaultMarkupPct: m.DefaultMarkupPct === undefined || m.DefaultMarkupPct === '' ? 20 : pctNumber(m.DefaultMarkupPct),
    staffMaxDiscountPct: m.StaffMaxDiscountPct === undefined || m.StaffMaxDiscountPct === '' ? 5 : pctNumber(m.StaffMaxDiscountPct),
    termsDays: num(m.DefaultCreditTermsDays) || 30,
    creditLimit: num(m.DefaultCreditLimitIQD) || 2000000,
    quoteValidHours: num(m.QuoteValidHours) || 48,
    ownerEmail: String(m.OwnerEmail || '').trim().toLowerCase(),
    viewAs: ROLES.indexOf(String(m.ViewAs || '').trim()) >= 0 ? String(m.ViewAs).trim() : 'Owner',
    // Starting amounts Goran types in (blank = not set up yet), when, and the start point.
    baghdadStart: blankOr(m.BaghdadStartIQD), baghdadStartDate: String(m.BaghdadStartDate || '').trim(), baghdadMarks: String(m.BaghdadStartMarks || ''),
    moneyStart: blankOr(m.CompanyMoneyStartIQD), moneyStartDate: String(m.CompanyMoneyStartDate || '').trim(), moneyMarks: String(m.CompanyMoneyStartMarks || '')
  };
}

function blankOr(v) { return v === undefined || v === null || String(v).trim() === '' ? null : num(v); }

// A percent may come as "20%", "20" or 0.2 (a raw Sheets percent). Always return 20.
export function pctNumber(v) {
  if (typeof v === 'number') return v > 0 && v < 1 ? v * 100 : v;
  return num(v);
}

// "View the app as" is kept per owner (Settings row "ViewAs:<email>"), so one owner previewing Mustafa's
// screens does not change what another owner sees. The old shared "ViewAs" row still counts for OwnerEmail.
export function viewAsFor(db, email) {
  var e = String(email || '').trim().toLowerCase(), own = null, shared = null, ownerEmail = '';
  (db.Settings || []).forEach(function (r) {
    var k = String(r.Setting || '').trim(), v = String(r.Value || '').trim();
    if (k.toLowerCase() === ('viewas:' + e)) own = v;
    if (k === 'ViewAs') shared = v;
    if (k === 'OwnerEmail') ownerEmail = v.toLowerCase();
  });
  var pick = own !== null ? own : (e && e === ownerEmail ? shared : null);
  return ROLES.indexOf(pick) >= 0 ? pick : 'Owner';
}

// Find the signed-in person. The Sheet is the only source of roles.
// Owner may preview another role through Settings.ViewAs (testing).
export function resolveUser(db, email) {
  var e = String(email || '').trim().toLowerCase();
  if (!e) return null;
  var u = null;
  (db.Users || []).forEach(function (r) {
    if (String(r.Email || '').trim().toLowerCase() === e && isYes(r.Active || 'Yes')) u = r;
  });
  if (!u) return null;
  var role = ROLES.indexOf(String(u.Role).trim()) >= 0 ? String(u.Role).trim() : null;
  if (!role) return null;
  // Only Goran (OwnerEmail) may preview other people's screens; other owners always see their own (Goran, 14 Dec 2026).
  var ownerEmail = readSettings(db.Settings).ownerEmail;
  var canPreview = role === 'Owner' && (!ownerEmail || e === ownerEmail);
  var effective = role === 'Owner' ? (canPreview ? viewAsFor(db, e) : 'Owner') : role;
  return { email: e, name: String(u.Name || e), realRole: role, role: effective, canPreview: canPreview };
}

var PERMS = {
  sell: ['Owner', 'Partner', 'Staff'],
  scan: ['Owner', 'Partner', 'Staff'],
  recordPayment: ['Owner', 'Partner', 'Staff'],
  closeCash: ['Owner', 'Partner', 'Staff'],
  receiveStock: ['Owner', 'Partner'],   // add prices to a batch
  logDelivery: ['Owner', 'Partner', 'Staff'],   // log quantity, expiry, invoice
  approveCredit: ['Owner', 'Partner'],
  seeCosts: ['Owner', 'Partner'],
  sendReminders: ['Owner', 'Partner'],
  setBarcode: ['Owner', 'Partner'],
  addProduct: ['Owner', 'Partner'],
  payBaghdad: ['Owner', 'Partner'],
  withdraw: ['Owner', 'Partner'],
  seeMoney: ['Owner', 'Partner'],
  countStock: ['Owner', 'Partner', 'Staff'],
  seeCountDifferences: ['Owner', 'Partner'],
  writeOffCount: ['Owner', 'Partner'],
  seeActivity: ['Owner'],
  settings: ['Owner'],
  viewAs: ['Owner']
};

export function can(role, action) {
  return (PERMS[action] || []).indexOf(role) >= 0;
}

// Which menu tabs each role may open, and which they may add rows to.
export var RECORD_TABS = {
  Customers: { view: ['Owner', 'Partner', 'Staff'], add: ['Owner', 'Partner', 'Staff'], prefix: 'C', width: 3 },
  Payments: { view: ['Owner', 'Partner', 'Staff'], add: [], prefix: 'PAY', width: 3 },
  Expenses: { view: ['Owner', 'Partner'], add: ['Owner', 'Partner'], prefix: 'E', width: 3 },
  Returns: { view: ['Owner', 'Partner', 'Staff'], add: ['Owner', 'Partner'], prefix: 'R', width: 3 },
  WriteOffs: { view: ['Owner', 'Partner'], add: ['Owner', 'Partner'], prefix: 'W', width: 3 },
  StockCounts: { view: ['Owner', 'Partner'], add: [], prefix: 'SC', width: 3 },   // counts go through the Stock count screen
  Contracts: { view: ['Owner', 'Partner'], add: ['Owner', 'Partner'], prefix: 'K', width: 3 },
  Deliveries: { view: ['Owner', 'Partner', 'Staff'], add: ['Owner', 'Partner', 'Staff'], prefix: 'D', width: 3 },
  Samples: { view: ['Owner', 'Partner', 'Staff'], add: ['Owner', 'Partner', 'Staff'], prefix: 'SM', width: 3 },
  Leads: { view: ['Owner', 'Partner', 'Staff'], add: ['Owner', 'Partner', 'Staff'], prefix: 'LD', width: 3 },
  PriceLog: { view: ['Owner', 'Partner'], add: ['Owner', 'Partner'], prefix: 'L', width: 3 }
};

// Columns staff must never see, per tab.
var COST_COLUMNS = {
  Batches: ['PricePerUnit', 'ShippingPerUnit', 'LandedCost', 'BaghdadInvoiceNo'],
  SaleLines: ['UnitCost', 'LineProfit'],
  PriceLog: ['BaghdadPrice'],
  Expenses: ['AmountIQD']
};

// ---------- Stock ----------

// Stock left in each batch: received - sold + returned - written off.
export function batchStock(db) {
  var sold = {}, returned = {}, written = {};
  (db.SaleLines || []).forEach(function (l) {
    if (l.DocType === 'Sale' && l.BatchID) sold[l.BatchID] = (sold[l.BatchID] || 0) + num(l.Qty);
  });
  (db.Returns || []).forEach(function (r) {
    if (r.BatchID && backToStock(r)) returned[r.BatchID] = (returned[r.BatchID] || 0) + num(r.Qty);
  });
  (db.WriteOffs || []).forEach(function (w) {
    if (w.BatchID) written[w.BatchID] = (written[w.BatchID] || 0) + num(w.Qty);
  });
  return (db.Batches || []).map(function (b) {
    var id = b.BatchID;
    return {
      id: id,
      productId: b.ProductID,
      received: b.DateReceived,
      qty: num(b.Qty),
      remaining: num(b.Qty) - (sold[id] || 0) + (returned[id] || 0) - (written[id] || 0),
      landedCost: num(b.LandedCost) || (num(b.PricePerUnit) + num(b.ShippingPerUnit)),
      sellingPrice: num(b.SellingPrice),
      expiry: b.ExpiryDate || '',
      sample: /SAMPLE/i.test(String(id) + ' ' + String(b.Notes || ''))
    };
  });
}

// Oldest batch first: by date received, then by ID.
export function fifoOrder(batches) {
  return batches.slice().sort(function (a, b) {
    if (a.received !== b.received) return a.received < b.received ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

// Split a quantity across batches, oldest first. Each part keeps its own batch price.
export function fifoSplit(stock, productId, qty) {
  var want = Math.max(0, Math.floor(num(qty)));
  var left = want;
  var parts = [];
  var noPrice = [];
  fifoOrder(stock.filter(function (b) { return b.productId === productId && b.remaining > 0; })).forEach(function (b) {
    if (left <= 0) return;
    if (!b.sellingPrice) { noPrice.push(b.id); return; }
    var take = Math.min(left, b.remaining);
    parts.push({ batchId: b.id, qty: take, unitPrice: b.sellingPrice, unitCost: b.landedCost, sample: b.sample });
    left -= take;
  });
  var available = want - left;
  return { parts: parts, requested: want, available: available, short: left, batchesWithoutPrice: noPrice };
}

// How fast each product sells: units sold per day over the last 60 days (or since its first batch,
// if that is more recent; at least 7 days so one early sale doesn't look like a rush).
var RATE_WINDOW_DAYS = 60;
function salesRates(db, today) {
  var out = {};
  if (!today) return out;
  var from = addDays(today, -(RATE_WINDOW_DAYS - 1));
  var cancelled = {};
  (db.Sales || []).forEach(function (s) { if (!notCancelled(s)) cancelled[s.SaleID] = true; });
  var sold = {};
  (db.SaleLines || []).forEach(function (l) {
    if (l.DocType !== 'Sale' || cancelled[l.SaleID] || !l.Date || l.Date < from || l.Date > today) return;
    sold[l.ProductID] = (sold[l.ProductID] || 0) + num(l.Qty);
  });
  var first = {};
  (db.Batches || []).forEach(function (b) {
    var d = b.DateReceived || '';
    if (d && (!first[b.ProductID] || d < first[b.ProductID])) first[b.ProductID] = d;
  });
  Object.keys(sold).forEach(function (id) {
    var start = first[id] && first[id] > from ? first[id] : from;
    var days = Math.max(7, daysBetween(start, today) + 1);
    out[id] = sold[id] / days;
  });
  return out;
}

export function productStock(db, stock, today) {
  stock = stock || batchStock(db);
  var reorderDays = readSettings(db.Settings).reorderDays;
  var rates = salesRates(db, today);
  return (db.Products || []).filter(function (p) { return p.Active === undefined || p.Active === '' || isYes(p.Active); }).map(function (p) {
    var mine = fifoOrder(stock.filter(function (b) { return b.productId === p.ProductID; }));
    var live = mine.filter(function (b) { return b.remaining > 0; });
    var inStock = live.reduce(function (a, b) { return a + b.remaining; }, 0);
    var min = num(p.MinStock);
    var rate = rates[p.ProductID] || 0;
    var daysLeft = rate > 0 ? Math.floor(inStock / rate) : null;
    var lowByRate = daysLeft !== null && daysLeft < reorderDays;
    var status = inStock <= 0 ? 'OUT' : ((min > 0 && inStock < min) || lowByRate ? 'LOW' : 'OK');
    var priced = live.filter(function (b) { return b.sellingPrice > 0; });
    var newest = mine.length ? mine[mine.length - 1] : null;
    return {
      id: p.ProductID,
      name: p.ProductName,
      brand: p.Brand || '',
      category: p.Category || '',
      unit: p.Unit || '',
      perPack: packInfo(p).perPack,
      small: packInfo(p).small,
      barcode: String(p.Barcode || ''),
      markupPct: p.MarkupPct === '' || p.MarkupPct === undefined ? null : pctNumber(p.MarkupPct),
      minStock: min,
      dataSheetUrl: p.DataSheetURL || '',
      useNotes: p.UseNotes || '',
      inStock: inStock,
      status: status,
      perWeek: Math.round(rate * 7 * 10) / 10,
      daysLeft: daysLeft,
      lowReason: status !== 'LOW' ? '' : (lowByRate ? 'rate' : 'min'),
      priceNow: priced.length ? priced[0].sellingPrice : 0,
      priceNext: priced.length > 1 && priced[1].sellingPrice !== priced[0].sellingPrice ? priced[1].sellingPrice : 0,
      newestCost: newest ? newest.landedCost : 0,
      valueAtCost: live.reduce(function (a, b) { return a + b.remaining * b.landedCost; }, 0),
      valueAtPrice: live.reduce(function (a, b) { return a + b.remaining * b.sellingPrice; }, 0),
      batches: live.map(function (b) {
        return { id: b.id, remaining: b.remaining, sellingPrice: b.sellingPrice, landedCost: b.landedCost, expiry: b.expiry, daysToExpiry: b.expiry && today ? daysBetween(today, b.expiry) : null, sample: b.sample };
      })
    };
  });
}

// ---------- Boxes and single pieces ----------
// A product with UnitsPerPack > 1 (e.g. 1200G Silicone: Box of 24 Piece) is counted in single pieces
// everywhere (Batches.Qty, SaleLines.Qty, stock). Boxes are only a way of typing and showing quantities.
// Prices: the selling price is per piece, a box is exactly UnitsPerPack x that. Baghdad cost is typed per box.
export function packInfo(prod) {
  prod = prod || {};
  var per = Math.max(1, Math.floor(num(prod.UnitsPerPack)));
  return { perPack: per, unit: String(prod.Unit || ''), small: String(prod.SmallUnit || 'Piece') };
}

var AR_UNITS = { Box: 'علبة', Piece: 'قطعة', Tube: 'أنبوب', Can: 'علبة', Bag: 'كيس', Bucket: 'سطل', Drum: 'برميل', Roll: 'لفة', Carton: 'كرتون', Set: 'طقم' };
function unitName(u, n) {
  if (LANG === 'ar') return AR_UNITS[u] || u;
  var w = String(u || '').toLowerCase();
  return n === 1 ? w : w + (/x$|s$/.test(w) ? 'es' : 's');
}
// 50 pieces of a box-of-24 product -> "2 boxes + 2 pieces"
export function qtyWords(n, pk) {
  n = Math.round(num(n));
  if (!pk || pk.perPack <= 1) return n + (pk && pk.unit ? ' ' + unitName(pk.unit, n) : '');
  var packs = Math.floor(n / pk.perPack), rest = n - packs * pk.perPack;
  var a = packs ? packs + ' ' + unitName(pk.unit, packs) : '', b = rest ? rest + ' ' + unitName(pk.small, rest) : '';
  return a && b ? a + ' + ' + b : (a || b || '0 ' + unitName(pk.small, 0));
}

export function findByBarcode(products, code) {
  var c = String(code || '').trim();
  if (!c) return null;
  for (var i = 0; i < products.length; i++) {
    if (String(products[i].barcode).trim() === c || products[i].id === c) return products[i];
  }
  return null;
}

// Suggested selling price: landed cost plus markup, rounded UP to the next 500 IQD.
export function suggestedPrice(landed, markupPct) {
  var l = num(landed);
  if (l <= 0) return 0;
  return Math.ceil(l * (1 + num(markupPct) / 100) / 500) * 500;
}

export function actualMarkupPct(landed, sell) {
  var l = num(landed), s = num(sell);
  if (l <= 0 || s <= 0) return null;
  return Math.round((s / l - 1) * 1000) / 10;
}

// ---------- Money ----------

function creditSaleCounts(s) {
  return s.PaymentType === 'Credit' && s.DocType !== 'Quote' && notCancelled(s);
}

// Customer balances. Same maths as the R_Balances tab.
export function balances(db, today) {
  var settings = readSettings(db.Settings);
  return (db.Customers || []).map(function (c) {
    var id = c.CustomerID;
    var terms = num(c.PaymentTermsDays) || settings.termsDays;
    var credit = 0, notYetDue = 0, oldestOverdueDue = '';
    (db.Sales || []).forEach(function (s) {
      if (s.CustomerID !== id || !creditSaleCounts(s)) return;
      var t = num(s.Total);
      credit += t;
      var due = s.DueDate || '';
      if (due && due >= today) notYetDue += t;
      else {
        var since = due || s.Date || '';
        if (since && (!oldestOverdueDue || since < oldestOverdueDue)) oldestOverdueDue = since;
      }
    });
    var paid = 0;
    (db.Payments || []).forEach(function (p) {
      if (p.CustomerID === id) paid += num(p.AmountIQD) || num(p.Amount) * (num(p.ExchangeRate) || 1);
    });
    var returned = 0;
    (db.Returns || []).forEach(function (r) {
      if (r.CustomerID === id && r.RefundMethod === 'Credit to account') returned += refundOf(r);
    });
    var balance = credit - paid - returned;
    var overdue = Math.max(0, balance - notYetDue);
    var limit = c.CreditLimit === '' || c.CreditLimit === undefined ? settings.creditLimit : num(c.CreditLimit);
    return {
      id: id,
      name: c.CustomerName,
      type: c.Type || '',
      contact: c.ContactPerson || '',
      phone: c.Phone || '',
      active: c.Active === undefined || c.Active === '' || isYes(c.Active),
      terms: terms,
      limit: limit,
      creditSales: credit,
      paid: paid,
      returned: returned,
      balance: balance,
      notYetDue: Math.min(notYetDue, Math.max(0, balance)),
      overdue: overdue,
      overdueDays: overdue > 0 && oldestOverdueDue ? Math.max(0, daysBetween(oldestOverdueDue, today)) : 0,
      advance: Math.max(0, -balance),
      overLimit: limit > 0 && balance > limit,
      limitStatus: !limit ? 'No limit set' : balance > limit ? 'OVER LIMIT' : 'OK'
    };
  });
}

// WhatsApp link. Iraqi mobiles: 0770 123 4567 -> 9647701234567.
export function whatsappNumber(phone) {
  var d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.indexOf('00964') === 0) d = d.slice(2);
  if (d.indexOf('964') === 0) return d;
  if (d.charAt(0) === '0') d = d.slice(1);
  return '964' + d;
}

// Polite payment reminder. lang ('en' or 'ar') picks the customer's language; default is the app's.
// businessName may be a string or the settings object (then the name in that language is used).
export function reminderText(cust, businessName, lang) {
  var keep = LANG;
  if (lang) setLang(lang);
  try {
    var biz = businessName && typeof businessName === 'object' ? (LANG === 'ar' ? businessName.businessNameAr : businessName.businessName) : (businessName || tr('Ajyal Baghdad', 'شركة اجيال بغداد'));
    var lines = [tr('Hello ' + cust.name + ',', 'مرحباً ' + cust.name + '،'), tr('This is a friendly reminder from ' + biz + '.', 'تذكير ودي من ' + biz + '.'), tr('Your balance with us is ' + iqd(cust.balance) + '.', 'رصيدكم لدينا ' + iqd(cust.balance) + '.')];
    if (cust.overdue > 0) lines.push(cust.overdueDays > 0
      ? tr(iqd(cust.overdue) + ' of it is ' + cust.overdueDays + ' days past due.', 'منها ' + iqd(cust.overdue) + ' متأخرة ' + cust.overdueDays + ' يوماً عن موعد السداد.')
      : tr(iqd(cust.overdue) + ' of it is past due.', 'منها ' + iqd(cust.overdue) + ' متأخرة عن موعد السداد.'));
    lines.push(tr('We would be grateful if you could arrange payment soon.', 'نرجو التكرم بترتيب السداد في أقرب وقت.'));
    lines.push(tr('Thank you.', 'شكراً لكم.'));
    return lines.join('\n');
  } finally { LANG = keep; }
}

export function whatsappLink(phone, text) {
  var n = whatsappNumber(phone);
  return 'https://wa.me/' + n + '?text=' + encodeURIComponent(text);
}

// ---------- Selling ----------

export function maxDiscount(role, settings) {
  return role === 'Staff' ? settings.staffMaxDiscountPct : 100;
}

export function discountOptions(role, settings) {
  if (role === 'Staff') {
    var cap = settings.staffMaxDiscountPct;
    return cap > 0 ? [0, cap] : [0];
  }
  return [0, 5, 10, 15];
}

// Price lines for a basket. items: [{productId, qty}]
// items: [{productId, qty, pack: 'pack'|'single', price}]. qty counts boxes when pack is 'pack' (the default
// for products sold in boxes), else single pieces. price (optional) is the price typed at the sale, per box or
// per piece as chosen: it replaces the app's price for that item, cheaper or dearer, and the % discount
// doesn't apply to it. Without a typed price, each batch keeps its own price, oldest batch first.
export function priceBasket(db, items, discountPct, stock) {
  // Work on a copy and take each line's units off it, so two lines of the same product
  // (e.g. 2 boxes + 5 loose pieces) can never sell more than there is.
  stock = (stock || batchStock(db)).map(function (b) { var c = {}; for (var k in b) c[k] = b[k]; return c; });
  var atStart = {}, asked = {};
  stock.forEach(function (b) { if (b.remaining > 0) atStart[b.productId] = (atStart[b.productId] || 0) + b.remaining; });
  var d = Math.max(0, num(discountPct)) / 100;
  var lines = [], problems = [], out = [];
  (items || []).forEach(function (it) {
    var prod = (db.Products || []).filter(function (p) { return p.ProductID === it.productId; })[0];
    var name = prod ? prod.ProductName : it.productId;
    var pk = packInfo(prod);
    var asPack = pk.perPack > 1 && it.pack !== 'single';
    var mult = asPack ? pk.perPack : 1;
    var count = Math.max(0, Math.floor(num(it.qty)));
    if (count <= 0) return;
    var typedRaw = it.price === undefined || it.price === null ? '' : String(it.price).trim();
    var typed = typedRaw === '' ? 0 : num(typedRaw);
    if (typedRaw !== '' && !(typed > 0)) problems.push({ code: 'typed', productId: it.productId, text: tr('Type a price above 0 for ' + name + ', or leave it empty.', 'اكتب سعراً أكبر من صفر لـ ' + name + '، أو اتركه فارغاً.') });
    var split = fifoSplit(stock, it.productId, count * mult);
    if (split.batchesWithoutPrice.length) problems.push({ code: 'price', productId: it.productId, text: tr('Batch ' + split.batchesWithoutPrice.join(', ') + ' is waiting for its price from Goran or Diar.', 'الدفعة ' + split.batchesWithoutPrice.join('، ') + ' بانتظار تسعيرها من كوران أو ديار.') });
    else if (split.short > 0) {
      var have = qtyWords(atStart[it.productId] || 0, pk);
      problems.push({ code: 'stock', productId: it.productId, text: asked[it.productId]
        ? tr('Not enough ' + name + ' for all lines: ' + have + ' in stock in total.', 'لا يكفي ' + name + ' لكل الأسطر: المتوفر ' + have + ' فقط.')
        : tr('Only ' + have + ' of ' + name + ' in stock.', 'المتوفر من ' + name + ' ' + have + ' فقط.') });
    }
    asked[it.productId] = true;
    var pieces = split.available;
    var itemTotal = typed ? round(typed * count * pieces / (count * mult)) : 0;
    var listed = 0, total = 0, allocated = 0;
    split.parts.forEach(function (p, i) {
      var gross = p.qty * p.unitPrice;
      var t = typed ? (i === split.parts.length - 1 ? itemTotal - allocated : round(itemTotal * p.qty / pieces)) : round(gross * (1 - d));
      allocated += t; listed += gross; total += t;
      lines.push({ productId: it.productId, productName: name, batchId: p.batchId, qty: p.qty, unitPrice: p.unitPrice, gross: gross, lineTotal: t, unitCost: p.unitCost, lineProfit: t - p.qty * p.unitCost, sample: p.sample,
        soldAs: pk.perPack > 1 ? (asPack ? pk.unit : pk.small) : '', perPack: mult, priceSet: !!typed });
    });
    split.parts.forEach(function (p) { stock.forEach(function (b) { if (b.id === p.batchId) b.remaining -= p.qty; }); });
    out.push({ productId: it.productId, name: name, count: count, pack: asPack ? 'pack' : 'single', perPack: mult, listed: listed, total: total, typed: typed });
  });
  var subtotal = lines.reduce(function (a, l) { return a + l.gross; }, 0);
  var total = lines.reduce(function (a, l) { return a + l.lineTotal; }, 0);
  var cost = lines.reduce(function (a, l) { return a + l.qty * l.unitCost; }, 0);
  return { lines: lines, items: out, subtotal: subtotal, discount: subtotal - total, total: total, cost: cost, profit: total - cost, problems: problems };
}

// Staff may not sell more than their discount limit below the app's price, typed price or not.
export function typedPriceProblem(priced, user, settings) {
  if (!user || user.role !== 'Staff') return '';
  var cap = settings.staffMaxDiscountPct;
  for (var i = 0; i < priced.items.length; i++) {
    var it = priced.items[i];
    if (it.typed && it.total < it.listed * (1 - cap / 100) - 0.5) return tr('The price for ' + it.name + ' is more than ' + cap + '% below the app price. Ask Goran or Diar.', 'سعر ' + it.name + ' أقل من سعر التطبيق بأكثر من ' + cap + '%. اسأل كوران أو ديار.');
  }
  return '';
}

// One SaleLines row per batch part. Typed-price lines carry PriceSet = Yes and their real discount (may be negative).
function saleLineRows(priced, saleId, date, docType, disc, lineN) {
  return priced.lines.map(function (l) {
    var pct = l.priceSet ? (l.gross ? Math.round((1 - l.lineTotal / l.gross) * 1000) / 10 : 0) : disc;
    return { op: 'append', tab: 'SaleLines', row: {
      LineID: pad('SL', lineN++, 5), SaleID: saleId, Date: date, DocType: docType, ProductID: l.productId,
      BatchID: l.batchId, Qty: l.qty, UnitPrice: l.unitPrice, DiscountPct: pct + '%', LineTotal: l.lineTotal,
      UnitCost: l.unitCost, LineProfit: l.lineProfit, SoldAs: l.soldAs, PriceSet: l.priceSet ? 'Yes' : ''
    } };
  });
}

// Credit check for a sale. Returns the reasons a credit sale needs approval.
export function creditCheck(bal, paymentType, total) {
  if (paymentType !== 'Credit' || !bal) return { needsApproval: false, reasons: [] };
  var reasons = [];
  if (bal.overdue > 0) reasons.push({ code: 'overdue', text: tr(bal.name + ' has ' + iqd(bal.overdue) + ' overdue' + (bal.overdueDays ? ' (' + bal.overdueDays + ' days)' : '') + '. New credit is on hold.', 'على ' + bal.name + ' مبلغ ' + iqd(bal.overdue) + ' متأخر' + (bal.overdueDays ? ' (' + bal.overdueDays + ' يوماً)' : '') + '. البيع بالآجل موقوف.') });
  var after = bal.balance + num(total);
  if (bal.limit > 0 && after > bal.limit) reasons.push({ code: 'limit', text: tr('This takes ' + bal.name + ' to ' + iqd(after) + ', over their ' + iqd(bal.limit) + ' credit limit.', 'هذا البيع يرفع رصيد ' + bal.name + ' إلى ' + iqd(after) + '، فوق حدّه الائتماني ' + iqd(bal.limit) + '.') });
  return { needsApproval: reasons.length > 0, reasons: reasons, balanceAfter: after };
}

// Check a sale and work out every row to write. Nothing is written here.
// input: {customerId, paymentType: 'Cash'|'Credit', discountPct, items:[{productId, qty}], notes}
// user: from resolveUser. Returns {ok, error?, status, saleId, ops, priced, check}
export function planSale(db, input, user, today) {
  if (!user || !can(user.role, 'sell')) return fail(tr('You are not allowed to sell.', 'ليس لديك صلاحية البيع.'));
  var settings = readSettings(db.Settings);
  var cust = (db.Customers || []).filter(function (c) { return c.CustomerID === input.customerId; })[0];
  var walkIn = !input.customerId || input.customerId === 'WALKIN';
  if (!walkIn && !cust) return fail(tr('Pick a customer.', 'اختر الزبون.'));
  var payType = input.paymentType === 'Credit' ? 'Credit' : 'Cash';
  if (walkIn && payType === 'Credit') return fail(tr('Walk-in customers pay cash.', 'الزبون العابر يدفع نقداً.'));
  var disc = num(input.discountPct);
  if (disc < 0) return fail(tr('Discount cannot be negative.', 'لا يمكن أن يكون الخصم بالسالب.'));
  if (disc > maxDiscount(user.role, settings)) return fail(tr('Staff discount limit is ' + settings.staffMaxDiscountPct + '%.', 'أقصى خصم للموظف ' + settings.staffMaxDiscountPct + '%.'));
  var items = (input.items || []).filter(function (i) { return num(i.qty) > 0; });
  if (!items.length) return fail(tr('Add at least one product.', 'أضف منتجاً واحداً على الأقل.'));

  var priced = priceBasket(db, items, disc);
  if (priced.problems.length) return fail(priced.problems[0].text, { priced: priced });
  var typedProblem = typedPriceProblem(priced, user, settings);
  if (typedProblem) return fail(typedProblem, { priced: priced });

  var bal = walkIn ? null : balances(db, today).filter(function (b) { return b.id === cust.CustomerID; })[0];
  var check = creditCheck(bal, payType, priced.total);
  var pending = check.needsApproval && !can(user.role, 'approveCredit');
  var approvedBy = check.needsApproval && !pending ? user.name : '';

  var saleId = nextId(db.Sales, 'SaleID', 'S', 4);
  var terms = cust ? (num(cust.PaymentTermsDays) || settings.termsDays) : settings.termsDays;
  var docType = pending ? 'Quote' : 'Sale';
  var status = pending ? 'Pending approval' : (payType === 'Cash' ? 'Paid' : 'Open');
  var ops = [];
  ops.push({ op: 'append', tab: 'Sales', row: {
    SaleID: saleId, Date: today, DocType: docType, CustomerID: walkIn ? 'WALKIN' : cust.CustomerID,
    PaymentType: payType, DiscountPct: disc + '%', Total: priced.total,
    DueDate: payType === 'Credit' ? addDays(today, terms) : '', ValidUntil: '',
    Status: status, SoldBy: user.name, ApprovedBy: approvedBy, WalkInName: walkIn ? cleanName(input.walkInName) : '',
    Notes: (pending ? 'Needs approval: ' + check.reasons.map(function (r) { return r.code === 'overdue' ? 'customer has overdue debt' : 'over credit limit'; }).join(' and ') + '. ' : '') + (input.notes || '')
  } });
  ops = ops.concat(saleLineRows(priced, saleId, today, docType, disc, nextNum(db.SaleLines, 'LineID', 'SL')));
  return { ok: true, saleId: saleId, status: status, pending: pending, approvedBy: approvedBy, ops: ops, priced: priced, check: check };
}

// A walk-in customer's name, as typed for the receipt (optional, short, one line).
function cleanName(v) { return String(v || '').replace(/\s+/g, ' ').trim().slice(0, 80); }

// Add or correct the name of a walk-in customer on a sale, so it prints on the receipt.
export function planWalkInName(db, input, user) {
  if (!user || !can(user.role, 'sell')) return fail(tr('You are not allowed to sell.', 'ليس لديك صلاحية البيع.'));
  var s = (db.Sales || []).filter(function (x) { return x.SaleID === input.saleId; })[0];
  if (!s) return fail(tr('Sale not found.', 'البيع غير موجود.'));
  if (s.CustomerID !== 'WALKIN') return fail(tr('Only walk-in sales take a typed name.', 'فقط مبيعات الزبون العابر تأخذ اسماً مكتوباً.'));
  var name = cleanName(input.name);
  return { ok: true, saleId: s.SaleID, name: name, ops: [{ op: 'update', tab: 'Sales', key: 'SaleID', id: s.SaleID, set: { WalkInName: name } }] };
}

function nextNum(rows, field, prefix) {
  var id = nextId(rows, field, prefix, 1);
  return parseInt(id.slice(prefix.length), 10);
}
function pad(prefix, n, width) {
  var s = String(n);
  while (s.length < width) s = '0' + s;
  return prefix + s;
}
function fail(msg, extra) {
  var r = { ok: false, error: msg };
  if (extra) for (var k in extra) r[k] = extra[k];
  return r;
}

export function pendingSales(db) {
  return (db.Sales || []).filter(function (s) { return s.Status === 'Pending approval'; }).map(function (s) {
    var cust = (db.Customers || []).filter(function (c) { return c.CustomerID === s.CustomerID; })[0];
    var lines = (db.SaleLines || []).filter(function (l) { return l.SaleID === s.SaleID; });
    return {
      saleId: s.SaleID, date: s.Date, customerId: s.CustomerID, customerName: cust ? cust.CustomerName : s.CustomerID,
      total: num(s.Total), discountPct: num(s.DiscountPct), soldBy: s.SoldBy, notes: s.Notes || '',
      items: summariseItems(lines, db)
    };
  });
}

// Sale lines back into what was asked for: product, boxes or pieces, and the typed price if there was one.
function summariseItems(lines, db) {
  var by = {}, order = [];
  lines.forEach(function (l) {
    var prod = ((db && db.Products) || []).filter(function (p) { return p.ProductID === l.ProductID; })[0];
    var pk = packInfo(prod);
    var asPack = pk.perPack > 1 && l.SoldAs === pk.unit;
    var set = isYes(l.PriceSet);
    var key = l.ProductID + '|' + (asPack ? 'pack' : 'single') + '|' + (set ? 'set' : '');
    if (!by[key]) { by[key] = { productId: l.ProductID, pack: asPack ? 'pack' : 'single', pieces: 0, total: 0, set: set, per: asPack ? pk.perPack : 1 }; order.push(key); }
    by[key].pieces += num(l.Qty); by[key].total += num(l.LineTotal);
  });
  return order.map(function (k) {
    var x = by[k], count = Math.round(x.pieces / x.per);
    var it = { productId: x.productId, qty: count, pack: x.pack };
    if (x.set && count) it.price = Math.round(x.total / count * 100) / 100;
    return it;
  });
}

// Approve a pending sale: re-price it against today's stock (oldest batch first) and turn it into a real sale.
export function planApprove(db, saleId, user, today) {
  if (!user || !can(user.role, 'approveCredit')) return fail(tr('Only Goran or Diar can approve credit.', 'الموافقة على البيع بالآجل لكوران أو ديار فقط.'));
  var sale = (db.Sales || []).filter(function (s) { return s.SaleID === saleId; })[0];
  if (!sale || sale.Status !== 'Pending approval') return fail(tr('This request is no longer waiting for approval.', 'هذا الطلب لم يعد بانتظار الموافقة.'));
  var lines = (db.SaleLines || []).filter(function (l) { return l.SaleID === saleId; });
  var priced = priceBasket(db, summariseItems(lines, db), num(sale.DiscountPct));
  if (priced.problems.length) return fail(priced.problems[0].text);
  var ops = [
    { op: 'update', tab: 'Sales', key: 'SaleID', id: saleId, set: { DocType: 'Sale', Status: 'Open', Total: priced.total, ApprovedBy: user.name, Date: today, DueDate: addDays(today, termsFor(db, sale.CustomerID)) } },
    { op: 'deleteWhere', tab: 'SaleLines', key: 'SaleID', id: saleId }
  ];
  ops = ops.concat(saleLineRows(priced, saleId, today, 'Sale', num(sale.DiscountPct), nextNum(db.SaleLines, 'LineID', 'SL')));
  return { ok: true, ops: ops, total: priced.total };
}

export function planReject(db, saleId, user) {
  if (!user || !can(user.role, 'approveCredit')) return fail(tr('Only Goran or Diar can decline credit.', 'رفض البيع بالآجل لكوران أو ديار فقط.'));
  var sale = (db.Sales || []).filter(function (s) { return s.SaleID === saleId; })[0];
  if (!sale || sale.Status !== 'Pending approval') return fail(tr('This request is no longer waiting for approval.', 'هذا الطلب لم يعد بانتظار الموافقة.'));
  return { ok: true, ops: [{ op: 'update', tab: 'Sales', key: 'SaleID', id: saleId, set: { Status: 'Cancelled', ApprovedBy: user.name, Notes: (sale.Notes || '') + ' Declined by ' + user.name + '.' } }] };
}

function termsFor(db, customerId) {
  var c = (db.Customers || []).filter(function (x) { return x.CustomerID === customerId; })[0];
  return (c && num(c.PaymentTermsDays)) || readSettings(db.Settings).termsDays;
}

// ---------- Payments ----------

export function planPayment(db, input, user, today) {
  if (!user || !can(user.role, 'recordPayment')) return fail(tr('You are not allowed to record payments.', 'ليس لديك صلاحية تسجيل الدفعات.'));
  var cust = (db.Customers || []).filter(function (c) { return c.CustomerID === input.customerId; })[0];
  if (!cust) return fail(tr('Pick a customer.', 'اختر الزبون.'));
  var currency = input.currency === 'USD' ? 'USD' : 'IQD';
  var amount = num(input.amount);
  if (amount <= 0) return fail(tr('Type the amount received.', 'اكتب المبلغ المستلم.'));
  var rate = currency === 'USD' ? num(input.exchangeRate) : 1;
  if (currency === 'USD' && rate <= 0) return fail(tr('Type the exchange rate.', 'اكتب سعر الصرف.'));
  var method = ['Cash', 'Bank transfer', 'Cheque'].indexOf(input.method) >= 0 ? input.method : 'Cash';
  var id = nextId(db.Payments, 'PaymentID', 'PAY', 3);
  return { ok: true, paymentId: id, amountIQD: round(amount * rate), ops: [{ op: 'append', tab: 'Payments', row: {
    PaymentID: id, Date: today, CustomerID: cust.CustomerID, Currency: currency, Amount: amount, ExchangeRate: rate,
    AmountIQD: round(amount * rate), Method: method, ReceivedBy: user.name, Notes: input.notes || ''
  } }] };
}

// ---------- Receiving stock ----------

// Dates on a batch must be real: received not in the future, expiry a plausible year (catches "0002").
function batchDateProblem(input, today) {
  var exp = String(input.expiry || ''), rec = String(input.dateReceived || '');
  if (exp && (!/^\d{4}-\d{2}-\d{2}$/.test(exp) || exp.slice(0, 4) < '2020' || exp.slice(0, 4) > '2100')) return tr('Check the expiry date: the year looks wrong.', 'تحقق من تاريخ الانتهاء: السنة تبدو خاطئة.');
  if (rec && (!/^\d{4}-\d{2}-\d{2}$/.test(rec) || rec.slice(0, 4) < '2020')) return tr('Check the date received: the year looks wrong.', 'تحقق من تاريخ الاستلام: السنة تبدو خاطئة.');
  if (rec && rec > today) return tr('The date received cannot be in the future.', 'لا يمكن أن يكون تاريخ الاستلام في المستقبل.');
  return '';
}

// Owner/Partner: full batch with prices. Staff: quantity only; the batch waits for prices (planPriceBatch).
export function planBatch(db, input, user, today) {
  if (!user || !can(user.role, 'logDelivery')) return fail(tr('You are not allowed to receive stock.', 'ليس لديك صلاحية استلام البضاعة.'));
  var prod = (db.Products || []).filter(function (p) { return p.ProductID === input.productId; })[0];
  if (!prod) return fail(tr('Pick a product.', 'اختر المنتج.'));
  var pk = packInfo(prod);
  var qty = num(input.qty);
  if (pk.perPack > 1 && (input.packs !== undefined || input.loose !== undefined)) {
    var packs = num(input.packs), loose = num(input.loose);
    if (packs < 0 || loose < 0 || Math.floor(packs) !== packs || Math.floor(loose) !== loose) return fail(tr('Type whole numbers.', 'اكتب أعداداً صحيحة.'));
    qty = packs * pk.perPack + loose;
  }
  if (qty <= 0 || Math.floor(qty) !== qty) return fail(tr('Type how many were received (a whole number).', 'اكتب الكمية المستلمة (عدد صحيح).'));
  var badDate = batchDateProblem(input, today);
  if (badDate) return fail(badDate);
  if (!can(user.role, 'receiveStock')) {
    var did = nextId(db.Batches, 'BatchID', 'B', 3);
    return { ok: true, batchId: did, needsPrice: true, ops: [{ op: 'append', tab: 'Batches', row: {
      BatchID: did, ProductID: prod.ProductID, DateReceived: input.dateReceived || today, Qty: qty, PricePerUnit: '',
      ShippingPerUnit: '', LandedCost: '', ExpiryDate: input.expiry || '', BaghdadInvoiceNo: input.invoiceNo || '',
      ReceivedBy: user.name, Notes: 'Waiting for price. ' + (input.notes || ''), SellingPrice: ''
    } }] };
  }
  var costs = perPieceCosts(input, pk);
  var price = costs.price, ship = costs.ship;
  if (price <= 0) return fail(tr('Type the Baghdad price.', 'اكتب سعر بغداد.'));
  if (ship < 0) return fail(tr('Shipping cannot be negative.', 'لا يمكن أن يكون الشحن بالسالب.'));
  var sell = num(input.sellingPrice);
  if (sell <= 0) return fail(tr('Enter the selling price to save this batch.', 'أدخل سعر البيع لحفظ هذه الدفعة.'));
  var landed = price + ship;
  var id = nextId(db.Batches, 'BatchID', 'B', 3);
  var ops = [{ op: 'append', tab: 'Batches', row: {
    BatchID: id, ProductID: prod.ProductID, DateReceived: input.dateReceived || today, Qty: qty, PricePerUnit: price,
    ShippingPerUnit: ship, LandedCost: landed, ExpiryDate: input.expiry || '', BaghdadInvoiceNo: input.invoiceNo || '',
    ReceivedBy: user.name, Notes: input.notes || '', SellingPrice: sell
  } }, { op: 'append', tab: 'PriceLog', row: {
    LogID: nextId(db.PriceLog, 'LogID', 'L', 3), Date: input.dateReceived || today, ProductID: prod.ProductID,
    BaghdadPrice: price, Source: 'Baghdad, batch ' + id, Notes: ''
  } }];
  return { ok: true, batchId: id, landed: landed, qty: qty, ops: ops };
}

// Baghdad price and shipping: per box for products sold in boxes (as on the invoice), stored per piece.
function perPieceCosts(input, pk) {
  if (pk.perPack > 1 && (input.pricePerPack !== undefined || input.shippingPerPack !== undefined)) {
    return { price: Math.round(num(input.pricePerPack) / pk.perPack * 100) / 100, ship: Math.round(num(input.shippingPerPack) / pk.perPack * 100) / 100 };
  }
  return { price: num(input.pricePerUnit), ship: num(input.shippingPerUnit) };
}

// Goran or Diar price a batch Mustafa logged. Until then it can't be sold.
export function planPriceBatch(db, input, user, today) {
  if (!user || !can(user.role, 'receiveStock')) return fail(tr('Only Goran or Diar can add prices.', 'إضافة الأسعار لكوران أو ديار فقط.'));
  var b = (db.Batches || []).filter(function (x) { return x.BatchID === input.batchId; })[0];
  if (!b) return fail(tr('Batch not found.', 'الدفعة غير موجودة.'));
  if (num(b.SellingPrice) > 0) return fail(tr('This batch already has a price.', 'هذه الدفعة مسعّرة مسبقاً.'));
  var costs = perPieceCosts(input, packInfo((db.Products || []).filter(function (p) { return p.ProductID === b.ProductID; })[0]));
  var price = costs.price, ship = costs.ship, sell = num(input.sellingPrice);
  if (price <= 0) return fail(tr('Type the Baghdad price.', 'اكتب سعر بغداد.'));
  if (ship < 0) return fail(tr('Shipping cannot be negative.', 'لا يمكن أن يكون الشحن بالسالب.'));
  if (sell <= 0) return fail(tr('Enter the selling price to save this batch.', 'أدخل سعر البيع لحفظ هذه الدفعة.'));
  var notes = String(b.Notes || '').replace(/^Waiting for price\.\s*/, '');
  return { ok: true, batchId: b.BatchID, landed: price + ship, ops: [
    { op: 'update', tab: 'Batches', key: 'BatchID', id: b.BatchID, set: { PricePerUnit: price, ShippingPerUnit: ship, LandedCost: price + ship, SellingPrice: sell, Notes: (notes ? notes + ' ' : '') + 'Priced by ' + user.name + '.' } },
    { op: 'append', tab: 'PriceLog', row: { LogID: nextId(db.PriceLog, 'LogID', 'L', 3), Date: today, ProductID: b.ProductID, BaghdadPrice: price, Source: 'Baghdad, batch ' + b.BatchID, Notes: '' } }
  ] };
}

// Batches logged without prices (no cost information, safe for everyone to see).
export function batchesNeedingPrice(db) {
  var names = {};
  (db.Products || []).forEach(function (p) { names[p.ProductID] = p.ProductName; });
  return (db.Batches || []).filter(function (b) { return !(num(b.SellingPrice) > 0) && num(b.Qty) > 0; }).map(function (b) {
    return { id: b.BatchID, productId: b.ProductID, product: names[b.ProductID] || b.ProductID, qty: num(b.Qty), received: b.DateReceived, expiry: b.ExpiryDate || '', invoice: b.BaghdadInvoiceNo || '', by: b.ReceivedBy || '' };
  });
}

// ---------- Cash close ----------

export function cashToday(db, today) {
  var sales = 0, count = 0;
  (db.Sales || []).forEach(function (s) {
    if (s.Date === today && s.DocType === 'Sale' && s.PaymentType === 'Cash' && notCancelled(s)) { sales += num(s.Total); count++; }
  });
  var pays = 0;
  (db.Payments || []).forEach(function (p) {
    // A payment with no method written is counted as cash.
    if (p.Date === today && (p.Method === 'Cash' || !p.Method)) pays += num(p.AmountIQD) || num(p.Amount);
  });
  var exp = 0;
  (db.Expenses || []).forEach(function (e) {
    if (e.Date === today && isYes(e.PaidFromCashBox)) exp += num(e.AmountIQD);
  });
  var cashRefunds = 0;
  (db.Returns || []).forEach(function (r) {
    if (r.Date === today && r.RefundMethod === 'Cash') cashRefunds += refundOf(r);
  });
  var todays = (db.CashClose || []).filter(function (c) { return c.Date === today; });
  var closed = todays.length ? todays[todays.length - 1] : null;   // the newest close of the day counts
  return { cashSales: sales, cashSaleCount: count, cashPayments: pays, cashExpenses: exp + cashRefunds, closedToday: closed ? { by: closed.ClosedBy, difference: num(closed.Difference) } : null };
}

export function cashClose(openingFloat, cash, counted) {
  var expected = num(openingFloat) + num(cash.cashSales) + num(cash.cashPayments) - num(cash.cashExpenses);
  var hasCount = counted !== '' && counted !== null && counted !== undefined;
  var difference = hasCount ? num(counted) - expected : null;
  var label = !hasCount ? '' : difference === 0 ? 'Matches the system' : difference < 0 ? 'Short by ' + iqd(-difference) : 'Over by ' + iqd(difference);
  return { expected: expected, difference: difference, label: label, matched: difference === 0 };
}

export function planCashClose(db, input, user, today) {
  if (!user || !can(user.role, 'closeCash')) return fail(tr('You are not allowed to close cash.', 'ليس لديك صلاحية إغلاق الصندوق.'));
  if (input.openingFloat === '' || input.openingFloat === undefined || num(input.openingFloat) < 0) return fail(tr("Type this morning's opening float.", 'اكتب مبلغ الصندوق عند الافتتاح هذا الصباح.'));
  if (input.counted === '' || input.counted === undefined || num(input.counted) < 0) return fail(tr('Count the box and type the total.', 'عدّ الصندوق واكتب المجموع.'));
  var cash = cashToday(db, today);
  if (cash.closedToday && !can(user.role, 'approveCredit')) return fail(tr('The cash box was already closed today by ' + cash.closedToday.by + '. Ask Goran or Diar if it needs correcting.', 'أُغلق الصندوق اليوم من قبل ' + cash.closedToday.by + '. اسأل كوران أو ديار إذا احتاج إلى تصحيح.'));
  var r = cashClose(input.openingFloat, cash, input.counted);
  var id = nextId(db.CashClose, 'CloseID', 'CC', 3);
  return { ok: true, closeId: id, result: r, ops: [{ op: 'append', tab: 'CashClose', row: {
    CloseID: id, Date: today, OpeningFloat: num(input.openingFloat), CashSales: cash.cashSales, CashPayments: cash.cashPayments,
    CashExpenses: cash.cashExpenses, Expected: r.expected, Counted: num(input.counted), Difference: r.difference,
    ClosedBy: user.name, Notes: input.notes || ''
  } }] };
}

// ---------- Other records (menu) ----------

export function planRecord(db, tab, record, user, today, columns) {
  var rule = RECORD_TABS[tab];
  if (!rule) return fail(tr('Unknown list.', 'قائمة غير معروفة.'));
  if (!user || rule.add.indexOf(user.role) < 0) return fail(tr('You are not allowed to add to ' + tab + '.', 'ليس لديك صلاحية الإضافة إلى ' + tab + '.'));
  var idCol = columns[0];
  var row = {};
  columns.forEach(function (c) { row[c] = record[c] === undefined ? '' : record[c]; });
  row[idCol] = nextId(db[tab], idCol, rule.prefix, rule.width);
  if ('Date' in row && !row.Date) row.Date = today;
  ['RecordedBy', 'CountedBy', 'GivenBy', 'PaidBy', 'ReceivedBy'].forEach(function (c) { if (c in row && !row[c]) row[c] = user.name; });
  if (tab === 'Customers') {
    if (!String(row.CustomerName || '').trim()) return fail(tr('Type the customer name.', 'اكتب اسم الزبون.'));
    var s = readSettings(db.Settings);
    if (!row.CreditLimit) row.CreditLimit = s.creditLimit;
    if (!row.PaymentTermsDays) row.PaymentTermsDays = s.termsDays;
    if (!row.Active) row.Active = 'Yes';
    if (user.role === 'Staff') { row.CreditLimit = s.creditLimit; row.PaymentTermsDays = s.termsDays; }
  }
  if (tab === 'StockCounts' && 'Difference' in row && row.CountedQty !== '') row.Difference = num(row.CountedQty) - num(row.SystemQty);
  if (tab === 'Returns') {
    if (!row.ProductID) return fail(tr('Pick the product that came back.', 'اختر المنتج المرتجع.'));
    if (!(num(row.Qty) > 0)) return fail(tr('Type how many came back.', 'اكتب الكمية المرتجعة.'));
    if ('BackToStock' in row && !row.BackToStock) row.BackToStock = 'Yes';
    // No batch picked (e.g. the batch is sold out, so it isn't in the list): take it from the sale, else the newest batch.
    if ('BatchID' in row && !row.BatchID) {
      var fromSale = (db.SaleLines || []).filter(function (l) { return l.SaleID === row.SaleID && l.ProductID === row.ProductID; });
      var batches = (db.Batches || []).filter(function (b) { return b.ProductID === row.ProductID; });
      row.BatchID = fromSale.length ? fromSale[fromSale.length - 1].BatchID : (batches.length ? fifoOrder(batchStock({ Batches: batches })).pop().id : '');
    }
  }
  return { ok: true, id: row[idCol], ops: [{ op: 'append', tab: tab, row: row }] };
}

export function planSetting(db, name, value, user) {
  if (!user || user.realRole !== 'Owner') return fail(tr('You can’t change settings.', 'لا يمكنك تغيير الإعدادات.'));
  var allowed = ['ViewAs', 'DefaultMarkupPct', 'StaffMaxDiscountPct', 'DefaultCreditTermsDays', 'DefaultCreditLimitIQD', 'QuoteValidHours', 'BusinessName',
    'ExpiryWarnDays', 'ReorderDays', 'ReceiptNoBase', 'ReceiptPhones', 'ReceiptAddress', 'BusinessNameAr'];
  if (allowed.indexOf(name) < 0) return fail(tr('That setting can only be changed in the Sheet.', 'هذا الإعداد يُغيَّر من جدول البيانات فقط.'));
  if (name === 'ViewAs' && !user.canPreview) return fail(tr('Only Goran can preview other people’s screens.', 'معاينة شاشات الآخرين لكوران فقط.'));
  if (name === 'ViewAs' && ROLES.indexOf(value) < 0) return fail(tr('Pick Goran, Diar or Mustafa.', 'اختر كوران أو ديار أو مصطفى.'));
  if ((name === 'DefaultMarkupPct' || name === 'StaffMaxDiscountPct') && (num(value) < 0 || num(value) > 100)) return fail(tr('Use a percent from 0 to 100.', 'استخدم نسبة من 0 إلى 100.'));
  if ((name === 'ExpiryWarnDays' || name === 'ReorderDays') && (num(value) < 1 || num(value) > 365)) return fail(tr('Use a number of days from 1 to 365.', 'استخدم عدد أيام من 1 إلى 365.'));
  if (name === 'ReceiptNoBase' && num(value) < 0) return fail(tr('Use 0 or a positive number.', 'استخدم صفراً أو رقماً موجباً.'));
  if (name === 'ViewAs') {
    var key = 'ViewAs:' + String(user.email || '').trim().toLowerCase();
    return { ok: true, setting: name, value: value, ops: [{ op: 'upsert', tab: 'Settings', key: 'Setting', id: key, set: { Value: value, Notes: 'What ' + user.name + ' sees in the app (Owner = own view). Set from Settings > View the app as.' } }] };
  }
  var v = name.indexOf('Pct') > 0 ? num(value) + '%' : /Days$|NoBase$/.test(name) ? String(Math.round(num(value))) : value;
  // upsert: a setting the Sheet doesn't list yet gets its own row.
  return { ok: true, setting: name, value: v, ops: [{ op: 'upsert', tab: 'Settings', key: 'Setting', id: name, set: { Value: v } }] };
}

// ---------- Start points ("count everything entered after this moment") ----------
// When Goran sets a starting amount, the app remembers the highest ID in each tab at that moment,
// e.g. "Sales:S0004;Payments:PAY002". Rows with a higher ID were entered afterwards and count.
var MARK_TABS = {
  Batches: ['BatchID', 'B'], Sales: ['SaleID', 'S'], Payments: ['PaymentID', 'PAY'], Expenses: ['ExpenseID', 'E'],
  Returns: ['ReturnID', 'R'], BaghdadPayments: ['PaymentID', 'BP'], Withdrawals: ['WithdrawalID', 'WD']
};

export function idNumber(id, prefix) {
  var s = String(id || '').trim();
  if (s.indexOf(prefix) !== 0) return -1;
  var rest = s.slice(prefix.length);
  return /^\d+$/.test(rest) ? parseInt(rest, 10) : -1;
}

export function marksNow(db) {
  return Object.keys(MARK_TABS).map(function (t) {
    var f = MARK_TABS[t][0], p = MARK_TABS[t][1], max = 0;
    (db[t] || []).forEach(function (r) { var n = idNumber(r[f], p); if (n > max) max = n; });
    return t + ':' + max;
  }).join(';');
}

export function parseMarks(text) {
  var m = {};
  String(text || '').split(';').forEach(function (part) {
    var kv = part.split(':');
    if (kv.length === 2 && MARK_TABS[kv[0]]) m[kv[0]] = parseInt(kv[1], 10) || 0;
  });
  return m;
}

// Was this row entered after the start point? (rows with other ID styles never count)
function after(marks, tab, row) {
  var f = MARK_TABS[tab][0], p = MARK_TABS[tab][1];
  var n = idNumber(row[f], p);
  return n > 0 && n > (marks[tab] || 0);
}

function startSet(s, which) {
  return which === 'baghdad' ? s.baghdadStart !== null : s.moneyStart !== null;
}

// ---------- What we owe Baghdad (head office) ----------
// Starts from the amount Goran types in. Every batch entered afterwards adds Qty x Baghdad price
// (PricePerUnit; shipping is not paid to Baghdad). Every payment to Baghdad takes it off.
export function baghdadLedger(db) {
  var s = readSettings(db.Settings);
  if (s.baghdadStart === null) return { isSet: false, balance: 0, entries: [] };
  var marks = parseMarks(s.baghdadMarks);
  var entries = [{ date: s.baghdadStartDate, kind: 'start', ref: '', amount: s.baghdadStart }];
  var names = {};
  (db.Products || []).forEach(function (p) { names[p.ProductID] = p.ProductName; });
  (db.Batches || []).forEach(function (b) {
    if (!after(marks, 'Batches', b)) return;
    var amt = num(b.Qty) * num(b.PricePerUnit);
    if (amt) entries.push({ date: b.DateReceived, kind: 'batch', ref: b.BatchID, product: names[b.ProductID] || b.ProductID, qty: num(b.Qty), unitPrice: num(b.PricePerUnit), amount: amt });
  });
  (db.BaghdadPayments || []).forEach(function (p) {
    if (!after(marks, 'BaghdadPayments', p)) return;
    entries.push({ date: p.Date, kind: 'payment', ref: p.PaymentID, method: p.Method || '', currency: p.Currency || 'IQD', original: num(p.Amount), by: p.PaidBy || '', notes: p.Notes || '', amount: -paymentIQD(p) });
  });
  var out = finishLedger(entries, function (e, t) {
    if (e.kind === 'batch') t.added += e.amount;
    if (e.kind === 'payment') t.paid -= e.amount;
  }, { start: s.baghdadStart, startDate: s.baghdadStartDate, added: 0, paid: 0 });
  out.lastPayment = entries.filter(function (e) { return e.kind === 'payment'; }).pop() || null;
  return out;
}

function paymentIQD(p) { return num(p.AmountIQD) || num(p.Amount) * (num(p.ExchangeRate) || 1); }

// Sort by date (start first on its day, then in the order entered), add running balances and totals.
function finishLedger(entries, tally, totals) {
  entries.forEach(function (e, i) { e.seq = i; });
  entries.sort(function (a, b) {
    if (a.kind === 'start' && b.kind !== 'start') return -1;
    if (b.kind === 'start' && a.kind !== 'start') return 1;
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.seq - b.seq;
  });
  var run = 0;
  entries.forEach(function (e) { run += e.amount; e.balance = run; delete e.seq; tally(e, totals); });
  totals.isSet = true;
  totals.balance = run;
  totals.entries = entries;
  return totals;
}

// ---------- Company money (one total) ----------
// Start amount + cash sales + customer payments - payments to Baghdad - expenses - cash refunds - withdrawals.
// Credit sales are not money until the customer pays.
export function companyMoney(db, today) {
  var s = readSettings(db.Settings);
  if (s.moneyStart === null) return { isSet: false, balance: 0, entries: [] };
  var marks = parseMarks(s.moneyMarks);
  var custName = {};
  (db.Customers || []).forEach(function (c) { custName[c.CustomerID] = c.CustomerName; });
  var entries = [{ date: s.moneyStartDate, kind: 'start', ref: '', amount: s.moneyStart }];
  var newSales = {};
  (db.Sales || []).forEach(function (r) {
    if (!after(marks, 'Sales', r)) return;
    newSales[r.SaleID] = r;
    if (r.DocType === 'Sale' && r.PaymentType === 'Cash' && notCancelled(r)) {
      entries.push({ date: r.Date, kind: 'cashSale', ref: r.SaleID, who: custName[r.CustomerID] || (r.CustomerID === 'WALKIN' ? tr('Walk-in', 'زبون عابر') : r.CustomerID), by: r.SoldBy || '', amount: num(r.Total) });
    }
  });
  (db.Payments || []).forEach(function (p) {
    if (after(marks, 'Payments', p)) entries.push({ date: p.Date, kind: 'customerPayment', ref: p.PaymentID, who: custName[p.CustomerID] || p.CustomerID, by: p.ReceivedBy || '', amount: paymentIQD(p) });
  });
  (db.BaghdadPayments || []).forEach(function (p) {
    if (after(marks, 'BaghdadPayments', p)) entries.push({ date: p.Date, kind: 'baghdadPayment', ref: p.PaymentID, by: p.PaidBy || '', notes: p.Notes || '', amount: -paymentIQD(p) });
  });
  (db.Expenses || []).forEach(function (x) {
    if (after(marks, 'Expenses', x)) entries.push({ date: x.Date, kind: 'expense', ref: x.ExpenseID, who: x.Category || '', notes: x.Description || x.Notes || '', amount: -num(x.AmountIQD) });
  });
  (db.Returns || []).forEach(function (x) {
    if (after(marks, 'Returns', x) && x.RefundMethod === 'Cash') entries.push({ date: x.Date, kind: 'refund', ref: x.ReturnID, who: custName[x.CustomerID] || x.CustomerID, amount: -refundOf(x) });
  });
  (db.Withdrawals || []).forEach(function (w) {
    if (after(marks, 'Withdrawals', w)) entries.push({ date: w.Date, kind: 'withdrawal', ref: w.WithdrawalID, by: w.TakenBy || '', notes: w.Notes || '', amount: -num(w.AmountIQD) });
  });
  var totals = { start: s.moneyStart, startDate: s.moneyStartDate, cashSales: 0, customerPayments: 0, baghdadPayments: 0, expenses: 0, refunds: 0, withdrawals: 0 };
  var key = { cashSale: 'cashSales', customerPayment: 'customerPayments', baghdadPayment: 'baghdadPayments', expense: 'expenses', refund: 'refunds', withdrawal: 'withdrawals' };
  var out = finishLedger(entries, function (e, t) { if (key[e.kind]) t[key[e.kind]] += Math.abs(e.amount); }, totals);
  // Profit on sales made since the start (cash and credit), and after expenses.
  var cancelled = {};
  (db.Sales || []).forEach(function (r) { if (!notCancelled(r)) cancelled[r.SaleID] = true; });
  var gross = 0;
  (db.SaleLines || []).forEach(function (l) {
    if (l.DocType === 'Sale' && newSales[l.SaleID] && !cancelled[l.SaleID]) gross += num(l.LineProfit);
  });
  out.profitGross = gross;
  out.profitNet = gross - out.expenses;
  var bals = balances(db, today);
  out.customersOwe = bals.reduce(function (a, b) { return a + Math.max(0, b.balance); }, 0);
  out.advancesHeld = bals.reduce(function (a, b) { return a + Math.max(0, -b.balance); }, 0);
  var bag = baghdadLedger(db);
  out.baghdadOwed = bag.isSet ? bag.balance : null;
  return out;
}

// Goran sets a starting amount once. Changing it later only corrects the number; the start point stays.
function planStart(db, which, input, user, today) {
  if (!user || user.realRole !== 'Owner' || user.role !== 'Owner') return fail(tr('You can’t set the starting amount.', 'لا يمكنك تحديد المبلغ الابتدائي.'));
  var raw = String(input.amount === undefined ? '' : input.amount).trim();
  if (raw === '') return fail(tr('Type the starting amount.', 'اكتب المبلغ الابتدائي.'));
  var amt = num(raw);
  if (which === 'baghdad' && amt < 0) return fail(tr('The amount cannot be negative.', 'لا يمكن أن يكون المبلغ بالسالب.'));
  var s = readSettings(db.Settings);
  var p = which === 'baghdad' ? 'Baghdad' : 'CompanyMoney';
  var label = which === 'baghdad' ? 'What we owed Baghdad' : 'Company money';
  var ops = [{ op: 'upsert', tab: 'Settings', key: 'Setting', id: p + 'StartIQD', set: { Value: amt, Notes: label + ' when the app started counting. Set by Goran in the app.' } }];
  if (!startSet(s, which)) {
    ops.push({ op: 'upsert', tab: 'Settings', key: 'Setting', id: p + 'StartDate', set: { Value: today, Notes: 'Day the starting amount was set.' } });
    ops.push({ op: 'upsert', tab: 'Settings', key: 'Setting', id: p + 'StartMarks', set: { Value: marksNow(db), Notes: 'Rows entered after these IDs are counted. Do not edit.' } });
  }
  return { ok: true, first: !startSet(s, which), ops: ops };
}

export function planBaghdadStart(db, input, user, today) { return planStart(db, 'baghdad', input, user, today); }
export function planMoneyStart(db, input, user, today) { return planStart(db, 'money', input, user, today); }

function checkDate(d, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return tr('Pick the date.', 'اختر التاريخ.');
  if (d > today) return tr('The date cannot be in the future.', 'لا يمكن أن يكون التاريخ في المستقبل.');
  return '';
}

export function planBaghdadPayment(db, input, user, today) {
  if (!user || !can(user.role, 'payBaghdad')) return fail(tr('Only Goran or Diar can record payments to Baghdad.', 'تسجيل الدفعات لبغداد لكوران أو ديار فقط.'));
  if (readSettings(db.Settings).baghdadStart === null) return fail(tr('The starting amount owed to Baghdad has to be set first.', 'يجب أولاً تحديد المبلغ الابتدائي المستحق لبغداد.'));
  var currency = input.currency === 'USD' ? 'USD' : 'IQD';
  var amount = num(input.amount);
  if (amount <= 0) return fail(tr('Type the amount paid.', 'اكتب المبلغ المدفوع.'));
  var rate = currency === 'USD' ? num(input.exchangeRate) : 1;
  if (currency === 'USD' && rate <= 0) return fail(tr('Type the exchange rate.', 'اكتب سعر الصرف.'));
  var date = String(input.date || today);
  var bad = checkDate(date, today);
  if (bad) return fail(bad);
  var method = ['Cash', 'Bank transfer', 'Cheque'].indexOf(input.method) >= 0 ? input.method : 'Cash';
  var id = nextId(db.BaghdadPayments, 'PaymentID', 'BP', 3);
  return { ok: true, paymentId: id, amountIQD: round(amount * rate), ops: [{ op: 'append', tab: 'BaghdadPayments', row: {
    PaymentID: id, Date: date, Currency: currency, Amount: amount, ExchangeRate: rate, AmountIQD: round(amount * rate),
    Method: method, PaidBy: user.name, Notes: input.notes || ''
  } }] };
}

export function planWithdrawal(db, input, user, today) {
  if (!user || !can(user.role, 'withdraw')) return fail(tr('Only Goran or Diar can take money out.', 'سحب المال لكوران أو ديار فقط.'));
  if (readSettings(db.Settings).moneyStart === null) return fail(tr('The starting company money has to be set first.', 'يجب أولاً تحديد رصيد الشركة الابتدائي.'));
  var amount = num(input.amount);
  if (amount <= 0) return fail(tr('Type the amount taken out.', 'اكتب المبلغ المسحوب.'));
  var note = String(input.notes || '').trim();
  if (!note) return fail(tr('Write a note saying what the money is for.', 'اكتب ملاحظة توضح سبب سحب المال.'));
  var date = String(input.date || today);
  var bad = checkDate(date, today);
  if (bad) return fail(bad);
  var id = nextId(db.Withdrawals, 'WithdrawalID', 'WD', 3);
  return { ok: true, withdrawalId: id, amountIQD: round(amount), note: note, ops: [{ op: 'append', tab: 'Withdrawals', row: {
    WithdrawalID: id, Date: date, AmountIQD: round(amount), TakenBy: user.name, Notes: note
  } }] };
}

// ---------- One customer's statement ----------
// Every sale (cash and credit), payment and return, oldest first, with the balance after each.
// Positive balance: they owe us. Negative: they have paid us in advance.
export function customerStatement(db, customerId, today) {
  var bal = balances(db, today).filter(function (b) { return b.id === customerId; })[0];
  if (!bal) return fail(tr('Customer not found.', 'الزبون غير موجود.'));
  var names = {};
  (db.Products || []).forEach(function (p) { names[p.ProductID] = p.ProductName; });
  var linesBySale = {};
  (db.SaleLines || []).forEach(function (l) { (linesBySale[l.SaleID] = linesBySale[l.SaleID] || []).push(l); });
  var entries = [];
  (db.Sales || []).forEach(function (r) {
    if (r.CustomerID !== customerId || !notCancelled(r)) return;
    var pending = r.Status === 'Pending approval';
    if (r.DocType === 'Quote' && !pending) return;
    var credit = r.PaymentType === 'Credit' && r.DocType !== 'Quote';
    entries.push({
      date: r.Date, kind: pending ? 'pending' : r.DocType === 'Opening balance' ? 'opening' : credit ? 'creditSale' : 'cashSale',
      ref: r.SaleID, total: num(r.Total), amount: credit ? num(r.Total) : 0, dueDate: r.DueDate || '', by: r.SoldBy || '', notes: r.Notes || '',
      discountPct: num(r.DiscountPct),
      items: displayLines(db, linesBySale[r.SaleID] || []).map(function (x) { return { product: x.name, qty: x.qty, unitPrice: x.unitPrice, lineTotal: x.total, priceSet: x.priceSet }; })
    });
  });
  (db.Payments || []).forEach(function (p) {
    if (p.CustomerID === customerId) entries.push({ date: p.Date, kind: 'payment', ref: p.PaymentID, total: paymentIQD(p), amount: -paymentIQD(p), method: p.Method || 'Cash', currency: p.Currency || 'IQD', original: num(p.Amount), by: p.ReceivedBy || '', notes: p.Notes || '' });
  });
  (db.Returns || []).forEach(function (x) {
    if (x.CustomerID !== customerId) return;
    var toAccount = x.RefundMethod === 'Credit to account';
    entries.push({ date: x.Date, kind: toAccount ? 'returnCredit' : 'returnCash', ref: x.ReturnID, total: refundOf(x), amount: toAccount ? -refundOf(x) : 0, notes: x.Notes || x.Reason || '' });
  });
  entries.forEach(function (e, i) { e.seq = i; });
  entries.sort(function (a, b) { return a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.seq - b.seq; });
  var run = 0, cashTotal = 0;
  entries.forEach(function (e) { run += e.amount; e.balance = run; delete e.seq; if (e.kind === 'cashSale') cashTotal += e.total; });
  return {
    ok: true, customer: bal, entries: entries,
    totals: { creditSales: bal.creditSales, paid: bal.paid, returned: bal.returned, cashSales: cashTotal, balance: bal.balance },
    status: bal.balance > 0 ? 'owes' : bal.balance < 0 ? 'advance' : 'settled'
  };
}

export function statementText(st, businessName, today) {
  var c = st.customer;
  var head = c.balance > 0 ? tr('Balance you owe us: ', 'الرصيد المستحق عليكم: ') + iqd(c.balance) : c.balance < 0 ? tr('You have paid in advance: ', 'لديكم دفعة مقدمة: ') + iqd(-c.balance) : tr('Your account is settled. Thank you.', 'حسابكم مسدد بالكامل. شكراً لكم.');
  var label = LANG === 'ar'
    ? { opening: 'رصيد افتتاحي', creditSale: 'بيع بالآجل', cashSale: 'بيع نقدي (مدفوع)', payment: 'دفعة مستلمة', returnCredit: 'مرتجع مضاف للحساب', returnCash: 'مرتجع مدفوع نقداً' }
    : { opening: 'Opening balance', creditSale: 'Credit sale', cashSale: 'Cash sale (paid)', payment: 'Payment received', returnCredit: 'Return credited', returnCash: 'Return refunded' };
  var lines = st.entries.filter(function (e) { return e.kind !== 'pending'; }).slice(-10).map(function (e) {
    var amt = e.kind === 'payment' || e.kind === 'returnCredit' ? '- ' + iqd(e.total) : iqd(e.total);
    return e.date + '  ' + label[e.kind] + (e.ref ? ' ' + e.ref : '') + '  ' + amt;
  });
  return [(businessName || 'Ajyal Baghdad') + tr(' - account statement', ' - كشف حساب'), c.name + ' · ' + today, '', head, '', tr('Recent entries:', 'آخر الحركات:')].concat(lines).concat(['', tr('Thank you.', 'شكراً لكم.')]).join('\n');
}

// New product from the Stock page (Goran or Diar). Packaging = how it arrives (Box, Bag, Set...).
// A pack holding several single pieces (Box of 24 Piece) is sold by the box or by the piece.
export function planAddProduct(db, input, user) {
  if (!user || !can(user.role, 'addProduct')) return fail(tr('Only Goran or Diar can add products.', 'إضافة المنتجات لكوران أو ديار فقط.'));
  input = input || {};
  var clean = function (v) { return String(v === undefined || v === null ? '' : v).trim(); };
  var name = clean(input.name);
  if (!name) return fail(tr('Type the product name.', 'اكتب اسم المنتج.'));
  var same = (db.Products || []).filter(function (p) { return clean(p.ProductName).toLowerCase() === name.toLowerCase(); })[0];
  if (same) return fail(tr(name + ' is already in the list (' + same.ProductID + ').', name + ' موجود مسبقاً في القائمة (' + same.ProductID + ').'));
  var unit = clean(input.unit);
  if (!unit) return fail(tr('Pick the packaging type.', 'اختر نوع التعبئة.'));
  var per = clean(input.perPack) === '' ? 1 : num(input.perPack);
  if (!(per >= 1) || Math.floor(per) !== per || per > 10000) return fail(tr('Pieces in one pack must be a whole number, 1 or more.', 'عدد القطع في العبوة يجب أن يكون رقماً صحيحاً، 1 أو أكثر.'));
  var small = per > 1 ? (clean(input.smallUnit) || 'Piece') : '';
  if (per > 1 && small === unit) return fail(tr('The single piece needs a different name from the pack.', 'القطعة المفردة تحتاج اسماً مختلفاً عن العبوة.'));
  var min = clean(input.minStock);
  if (min !== '' && !(num(min) >= 0)) return fail(tr('Minimum stock must be 0 or more.', 'الحد الأدنى للمخزون يجب أن يكون صفراً أو أكثر.'));
  var code = clean(input.barcode);
  if (code) {
    var taken = (db.Products || []).filter(function (p) { return clean(p.Barcode) === code; })[0];
    if (taken) return fail(tr('That barcode already belongs to ' + taken.ProductName + '.', 'هذا الباركود مرتبط مسبقاً بـ ' + taken.ProductName + '.'));
  }
  var id = nextId(db.Products, 'ProductID', 'P', 3);
  var row = { ProductID: id, ProductName: name, Brand: clean(input.brand), Category: clean(input.category), Unit: unit, Barcode: code,
    MarkupPct: '', MinStock: min === '' ? '' : Math.round(num(min)), DataSheetURL: '', UseNotes: clean(input.notes), Active: 'Yes',
    UnitsPerPack: per > 1 ? per : '', SmallUnit: small, Size: clean(input.size) };
  return { ok: true, productId: id, name: name, ops: [{ op: 'append', tab: 'Products', row: row }] };
}

export function planSetBarcode(db, productId, barcode, user) {
  if (!user || !can(user.role, 'setBarcode')) return fail(tr('Only Goran or Diar can link barcodes.', 'ربط الباركود لكوران أو ديار فقط.'));
  var code = String(barcode || '').trim();
  if (!code) return fail(tr('No barcode to save.', 'لا يوجد باركود للحفظ.'));
  var taken = (db.Products || []).filter(function (p) { return String(p.Barcode).trim() === code && p.ProductID !== productId; })[0];
  if (taken) return fail(tr('That barcode already belongs to ' + taken.ProductName + '.', 'هذا الباركود مرتبط مسبقاً بـ ' + taken.ProductName + '.'));
  if (!(db.Products || []).some(function (p) { return p.ProductID === productId; })) return fail(tr('Pick a product.', 'اختر المنتج.'));
  return { ok: true, ops: [{ op: 'update', tab: 'Products', key: 'ProductID', id: productId, set: { Barcode: code } }] };
}

// Apply ops to an in-memory db (mock mode and tests). The back end applies the same ops to the Sheet.
export function applyOps(db, ops) {
  ops.forEach(function (o) {
    if (!db[o.tab]) db[o.tab] = [];
    if (o.op === 'append') db[o.tab].push(stringifyRow(o.row));
    else if (o.op === 'update') {
      db[o.tab].forEach(function (r) { if (r[o.key] === o.id) for (var k in o.set) r[k] = stringifyCell(o.set[k]); });
    } else if (o.op === 'deleteWhere') {
      db[o.tab] = db[o.tab].filter(function (r) { return r[o.key] !== o.id; });
    } else if (o.op === 'upsert') {
      // Update the row with this key, or add it if the tab doesn't have it yet.
      var found = false;
      db[o.tab].forEach(function (r) { if (r[o.key] === o.id) { found = true; for (var k in o.set) r[k] = stringifyCell(o.set[k]); } });
      if (!found) { var nr = {}; nr[o.key] = o.id; for (var k2 in o.set) nr[k2] = o.set[k2]; db[o.tab].push(stringifyRow(nr)); }
    }
  });
  return db;
}

// The Sheet hands back display text, so the mock stores the same.
function stringifyCell(v) {
  if (typeof v === 'number') return fmt(v);
  return v === null || v === undefined ? '' : String(v);
}
function stringifyRow(row) {
  var out = {};
  for (var k in row) out[k] = stringifyCell(row[k]);
  return out;
}

// ---------- Payment reminders ----------

// Goran or Diar opened WhatsApp with a reminder. Nothing is written except the activity log line,
// which is how the app knows when each customer was last reminded.
export function planReminder(db, input, user, today) {
  if (!user || !can(user.role, 'sendReminders')) return fail(tr('Only Goran or Diar send reminders.', 'التذكيرات يرسلها كوران أو ديار فقط.'));
  var c = (db.Customers || []).filter(function (x) { return x.CustomerID === input.customerId; })[0];
  if (!c) return fail(tr('Customer not found.', 'الزبون غير موجود.'));
  if (!whatsappNumber(c.Phone)) return fail(tr('This customer has no phone number.', 'لا يوجد رقم هاتف لهذا الزبون.'));
  var bal = balances(db, today).filter(function (b) { return b.id === c.CustomerID; })[0];
  return { ok: true, customerId: c.CustomerID, customerName: c.CustomerName, balance: bal ? bal.balance : 0, overdue: bal ? bal.overdue : 0, lang: input.lang === 'en' ? 'en' : 'ar', ops: [] };
}

// Last reminder per customer, from the activity log: {C004: {date: '2026-12-11', by: 'Diar'}}.
export function lastReminders(db) {
  var out = {};
  (db.ActivityLog || []).forEach(function (r) {
    if (r.Action !== 'reminder' || !r.Ref) return;
    var d = String(r.Time || '').slice(0, 10);
    if (!out[r.Ref] || d >= out[r.Ref].date) out[r.Ref] = { date: d, by: r.User || '' };
  });
  return out;
}

// ---------- Activity log (Owner only) ----------
// Every save adds one row to the ActivityLog tab: who, when, what. The app never edits or deletes these rows.
export var ACTIVITY_COLUMNS = ['Time', 'User', 'Role', 'Action', 'Ref', 'AmountIQD', 'Details'];

export function activityRow(db, action, input, r, user, now) {
  input = input || {}; r = r || {};
  var custName = function (id) {
    if (!id || id === 'WALKIN') return 'walk-in customer';
    var c = (db.Customers || []).filter(function (x) { return x.CustomerID === id; })[0];
    return c ? c.CustomerName : id;
  };
  var prodName = function (id) {
    var p = (db.Products || []).filter(function (x) { return x.ProductID === id; })[0];
    return p ? p.ProductName : id;
  };
  var saleOf = function (id) { return (db.Sales || []).filter(function (x) { return x.SaleID === id; })[0] || {}; };
  var ref = '', amount = '', details = '';
  if (action === 'sale') {
    ref = r.saleId; amount = r.priced ? r.priced.total : '';
    details = (input.paymentType === 'Credit' ? 'Credit' : 'Cash') + ' sale to ' + custName(input.customerId) +
      (input.customerId === 'WALKIN' && cleanName(input.walkInName) ? ' (' + cleanName(input.walkInName) + ')' : '') +
      (num(input.discountPct) ? ', ' + num(input.discountPct) + '% discount' : '') +
      (r.pending ? '. Sent for approval' : r.approvedBy ? '. Over limit, approved by ' + r.approvedBy : '') + '.';
  } else if (action === 'approve' || action === 'reject') {
    var s0 = saleOf(input.saleId);
    ref = input.saleId; amount = r.total || num(s0.Total) || '';
    details = (action === 'approve' ? 'Approved' : 'Declined') + ' credit sale for ' + custName(s0.CustomerID) + (s0.SoldBy ? ' (asked by ' + s0.SoldBy + ')' : '') + '.';
  } else if (action === 'payment') {
    ref = r.paymentId; amount = r.amountIQD;
    details = 'Payment from ' + custName(input.customerId) + (input.currency === 'USD' ? ' (' + fmt(input.amount) + ' USD)' : '') + ', ' + (input.method || 'Cash') + '.';
  } else if (action === 'batch') {
    ref = r.batchId; amount = r.needsPrice ? '' : num(input.qty) * num(input.pricePerUnit);
    details = (r.needsPrice ? 'Logged delivery (waiting for prices): ' : 'Received batch: ') + fmt(input.qty) + ' x ' + prodName(input.productId) +
      (r.needsPrice ? '' : ', selling price ' + fmt(input.sellingPrice)) + (input.expiry ? ', expires ' + input.expiry : '') + '.';
  } else if (action === 'priceBatch') {
    ref = r.batchId; details = 'Added prices: selling price ' + fmt(input.sellingPrice) + ', Baghdad price ' + fmt(input.pricePerUnit) + '.';
  } else if (action === 'cashClose') {
    ref = r.closeId; amount = r.result ? r.result.difference : '';
    details = 'Closed cash. Counted ' + fmt(input.counted) + ', expected ' + fmt(r.result ? r.result.expected : 0) + '.';
  } else if (action === 'addRecord') {
    ref = r.id; details = 'Added to ' + input.tab + '.';
  } else if (action === 'setting') {
    ref = input.name;
    if (input.name === 'ViewAs') {
      // Names, not role titles (Goran, 12 Dec 2026).
      var held = (db.Users || []).filter(function (u) { return String(u.Role || '').trim() === input.value && u.Name; })[0];
      details = 'Viewed the app as ' + (input.value === 'Owner' ? user.name : (held ? held.Name : input.value)) + '.';
    } else details = 'Changed setting ' + input.name + ' to ' + (r.value !== undefined ? r.value : input.value) + '.';
  } else if (action === 'addProduct') {
    ref = r.productId; details = 'Added product ' + r.name + ' (' + (input.unit || '') + (num(input.perPack) > 1 ? ' of ' + num(input.perPack) + ' ' + (input.smallUnit || 'Piece') : '') + ').';
  } else if (action === 'setBarcode') {
    ref = input.productId; details = 'Linked barcode ' + input.barcode + ' to ' + prodName(input.productId) + '.';
  } else if (action === 'notifyDelivery') {
    details = 'Told Goran and Diar a delivery arrived.';
  } else if (action === 'baghdadStart' || action === 'moneyStart') {
    amount = num(input.amount); details = (action === 'baghdadStart' ? 'Set the Baghdad debt starting amount.' : 'Set the company money starting amount.');
  } else if (action === 'baghdadPay') {
    ref = r.paymentId; amount = r.amountIQD; details = 'Paid Baghdad' + (input.currency === 'USD' ? ' (' + fmt(input.amount) + ' USD)' : '') + ', ' + (input.method || 'Cash') + '.';
  } else if (action === 'withdraw') {
    ref = r.withdrawalId; amount = r.amountIQD; details = 'Took money out. Note: ' + (r.note || '') + '.';
  } else if (action === 'walkInName') {
    ref = r.saleId; details = r.name ? 'Walk-in customer name set to ' + r.name + '.' : 'Walk-in customer name removed.';
  } else if (action === 'reminder') {
    ref = r.customerId; amount = r.balance; details = 'Sent a WhatsApp payment reminder (' + (r.lang === 'en' ? 'English' : 'Arabic') + ') to ' + r.customerName + '.';
  } else if (action === 'stockCount') {
    ref = r.countId;
    var off = (r.differences || []).filter(function (d) { return d.diff !== 0; });
    details = 'Stock count of ' + (r.differences || []).length + ' products. ' + (off.length ? off.map(function (d) { return d.name + ' ' + (d.diff > 0 ? '+' : '') + d.diff; }).join(', ') : 'Everything matched') + '.';
  } else if (action === 'countWriteOff') {
    ref = r.countId; details = 'Wrote off ' + r.qty + ' x ' + prodName(r.productId) + ' missing at count ' + r.countId + ' (' + (r.batches || []).join(', ') + ').';
  } else {
    details = action;
  }
  return { Time: now, User: user.name, Role: user.role, Action: action, Ref: ref || '', AmountIQD: amount === '' || amount === undefined || amount === null ? '' : round(num(amount)), Details: details };
}

export function activityOp(db, action, input, r, user, now) {
  return { op: 'append', tab: 'ActivityLog', row: activityRow(db, action, input, r, user, now) };
}

// Newest first. Only the Owner may read it.
export function activityList(db, user, limit) {
  if (!user || !can(user.role, 'seeActivity')) return fail(tr('You can’t open the activity log.', 'لا يمكنك فتح سجل النشاط.'));
  var rows = (db.ActivityLog || []).slice().reverse().slice(0, limit || 400);
  return { ok: true, rows: rows.map(function (r) {
    return { time: String(r.Time || ''), user: r.User || '', role: r.Role || '', action: r.Action || '', ref: r.Ref || '', amount: r.AmountIQD === '' || r.AmountIQD === undefined ? null : num(r.AmountIQD), details: r.Details || '' };
  }) };
}

// ---------- Stock count ----------
// Anyone counts what is on the shelf, per product. Staff count "blind": they don't see what the system
// expects, only Goran and Diar see the differences. A shortage can be written off (oldest batch first).

export function planStockCount(db, input, user, today) {
  if (!user || !can(user.role, 'countStock')) return fail(tr('You are not allowed to count stock.', 'ليس لديك صلاحية جرد المخزون.'));
  var products = productStock(db, null, today);
  var counts = (input.counts || []).filter(function (c) { return c && c.counted !== '' && c.counted !== null && c.counted !== undefined; });
  if (!counts.length) return fail(tr('Type the count for at least one product.', 'اكتب العدد لمنتج واحد على الأقل.'));
  var rows = [], diffs = [];
  var countId = nextId(db.StockCounts, 'CountID', 'SC', 3);
  for (var i = 0; i < counts.length; i++) {
    var c = counts[i];
    var p = products.filter(function (x) { return x.id === c.productId; })[0];
    if (!p) return fail(tr('Unknown product.', 'منتج غير معروف.'));
    var n = num(c.counted);
    if (n < 0 || Math.floor(n) !== n) return fail(tr('Counts are whole numbers, 0 or more.', 'العدد رقم صحيح، صفر أو أكثر.'));
    var diff = n - p.inStock;
    diffs.push({ productId: p.id, name: p.name, unit: p.unit, system: p.inStock, counted: n, diff: diff });
    rows.push({ op: 'append', tab: 'StockCounts', row: { CountID: countId, Date: today, ProductID: p.id, BatchID: '', SystemQty: p.inStock, CountedQty: n, Difference: diff, CountedBy: user.name, Notes: input.notes || '' } });
  }
  var r = { ok: true, countId: countId, counted: diffs.length, mismatches: diffs.filter(function (d) { return d.diff !== 0; }).length, differences: diffs, ops: rows };
  return r;
}

// Counts with a difference that nobody has dealt with yet, newest first (for Goran and Diar).
export function countReview(db, today) {
  var names = {}, units = {};
  (db.Products || []).forEach(function (p) { names[p.ProductID] = p.ProductName; units[p.ProductID] = p.Unit || ''; });
  var done = {};
  (db.WriteOffs || []).forEach(function (w) {
    var m = /count (SC\d+)/i.exec(String(w.Reason || '') + ' ' + String(w.Notes || ''));
    if (m) done[m[1] + '|' + w.ProductID] = true;
  });
  var latest = {};   // only the newest count of each product matters
  (db.StockCounts || []).forEach(function (r) {
    var cur = latest[r.ProductID];
    if (!cur || r.Date > cur.Date || (r.Date === cur.Date && idNumber(r.CountID, 'SC') >= idNumber(cur.CountID, 'SC'))) latest[r.ProductID] = r;
  });
  var out = [];
  Object.keys(latest).forEach(function (pid) {
    var r = latest[pid], diff = num(r.Difference);
    if (diff === 0 || done[r.CountID + '|' + pid]) return;
    if (daysBetween(r.Date, today) > 60) return;
    out.push({ countId: r.CountID, date: r.Date, productId: pid, name: names[pid] || pid, unit: units[pid], system: num(r.SystemQty), counted: num(r.CountedQty), diff: diff, by: r.CountedBy || '' });
  });
  return out.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
}

// Write off what a count found missing: oldest batches first, as those would have gone first.
export function planCountWriteOff(db, input, user, today) {
  if (!user || !can(user.role, 'writeOffCount')) return fail(tr('Only Goran or Diar can write off stock.', 'شطب المخزون لكوران أو ديار فقط.'));
  var item = countReview(db, today).filter(function (x) { return x.countId === input.countId && x.productId === input.productId; })[0];
  if (!item) return fail(tr('This count has already been dealt with.', 'تمت معالجة هذا الجرد مسبقاً.'));
  if (item.diff >= 0) return fail(tr('Nothing is missing in this count.', 'لا يوجد نقص في هذا الجرد.'));
  var stock = batchStock(db);
  var left = -item.diff, ops = [], used = [];
  var wid = nextNum(db.WriteOffs, 'WriteOffID', 'W');
  fifoOrder(stock.filter(function (b) { return b.productId === item.productId && b.remaining > 0; })).forEach(function (b) {
    if (left <= 0) return;
    var take = Math.min(left, b.remaining);
    ops.push({ op: 'append', tab: 'WriteOffs', row: { WriteOffID: pad('W', wid++, 3), Date: today, ProductID: item.productId, BatchID: b.id, Qty: take, Reason: 'Missing at stock count ' + item.countId, RecordedBy: user.name, Notes: 'Count ' + item.countId } });
    used.push(b.id); left -= take;
  });
  if (!ops.length) return fail(tr('There is no stock left to write off.', 'لا يوجد مخزون متبقٍ للشطب.'));
  return { ok: true, countId: item.countId, productId: item.productId, qty: -item.diff - left, batches: used, ops: ops };
}

// ---------- Receipt ----------
// Sale lines as a customer reads them: boxes as boxes (price per box), typed prices as typed,
// and lines of the same product, way of selling and price merged. total is before any % discount.
export function displayLines(db, saleLines) {
  var prods = {};
  (db.Products || []).forEach(function (p) { prods[p.ProductID] = p; });
  var out = [];
  saleLines.forEach(function (l) {
    var p = prods[l.ProductID] || {}, pk = packInfo(p);
    var asPack = pk.perPack > 1 && l.SoldAs === pk.unit;
    var per = asPack ? pk.perPack : 1;
    var set = isYes(l.PriceSet);
    var pieces = num(l.Qty);
    var key = l.ProductID + '|' + (asPack ? 'p' : 's') + '|' + (set ? 'set' : num(l.UnitPrice));
    var x = out.filter(function (y) { return y.key === key; })[0];
    if (!x) {
      x = { key: key, productId: l.ProductID, name: (p.ProductName || l.ProductID) + (pk.perPack > 1 ? (asPack ? ' · ' + pk.unit + ' of ' + pk.perPack : ' · ' + pk.small) : ''),
        size: String(p.Size || ''), pieces: 0, qty: 0, unitPrice: 0, total: 0, priceSet: set, soldAs: asPack ? 'pack' : 'single' };
      out.push(x);
    }
    x.pieces += pieces;
    x.total += set ? num(l.LineTotal) : pieces * num(l.UnitPrice);
    x.qty = Math.round(x.pieces / per * 100) / 100;
    x.unitPrice = x.qty ? Math.round(x.total / x.qty) : 0;
  });
  out.forEach(function (x) { delete x.key; x.total = round(x.total); });
  return out;
}

// What the printed/shared receipt needs. No costs. Lines with the same product and price are merged.
export function receiptData(db, saleId, user) {
  if (!user) return fail(tr('Please sign in.', 'يرجى تسجيل الدخول.'));
  var s = (db.Sales || []).filter(function (x) { return x.SaleID === saleId; })[0];
  if (!s) return fail(tr('Sale not found.', 'البيع غير موجود.'));
  if (s.Status === 'Pending approval') return fail(tr('This sale is waiting for approval. The receipt is ready once Goran or Diar approve it.', 'هذا البيع بانتظار الموافقة. يصبح الوصل جاهزاً بعد موافقة كوران أو ديار.'));
  if (!notCancelled(s)) return fail(tr('This sale was cancelled.', 'تم إلغاء هذا البيع.'));
  if (s.DocType === 'Opening balance') return fail(tr('Opening balances have no receipt.', 'الرصيد الافتتاحي ليس له وصل.'));
  var settings = readSettings(db.Settings);
  var lines = displayLines(db, (db.SaleLines || []).filter(function (l) { return l.SaleID === saleId; }));
  var gross = lines.reduce(function (a, x) { return a + x.total; }, 0);
  var cust = (db.Customers || []).filter(function (c) { return c.CustomerID === s.CustomerID; })[0];
  var n = idNumber(s.SaleID, 'S');
  return {
    ok: true, saleId: s.SaleID, number: n > 0 ? settings.receiptNoBase + n : s.SaleID, date: s.Date,
    customer: cust ? cust.CustomerName : (s.WalkInName || ''), customerId: s.CustomerID, walkIn: s.CustomerID === 'WALKIN', phone: cust ? cust.Phone || '' : '',
    paymentType: s.PaymentType, discountPct: num(s.DiscountPct), lines: lines, gross: gross, total: num(s.Total), discount: Math.max(0, gross - num(s.Total)),
    soldBy: s.SoldBy || '', phones: settings.receiptPhones, address: settings.receiptAddress, businessName: settings.businessName
  };
}

// ---------- What the app gets ----------

export function dashboard(db, today, stock, bals) {
  stock = stock || batchStock(db);
  bals = bals || balances(db, today);
  var start = monthStart(today);
  var salesToday = 0, countToday = 0, salesMonth = 0, creditMonth = 0;
  (db.Sales || []).forEach(function (s) {
    if (s.DocType !== 'Sale' || !notCancelled(s)) return;
    if (s.Date === today) { salesToday += num(s.Total); countToday++; }
    if (s.Date >= start && s.Date <= today) { salesMonth += num(s.Total); if (s.PaymentType === 'Credit') creditMonth += num(s.Total); }
  });
  var profitMonth = 0;
  var cancelled = {};
  (db.Sales || []).forEach(function (s) { if (!notCancelled(s)) cancelled[s.SaleID] = true; });
  (db.SaleLines || []).forEach(function (l) {
    if (l.DocType === 'Sale' && !cancelled[l.SaleID] && l.Date >= start && l.Date <= today) profitMonth += num(l.LineProfit);
  });
  var expensesMonth = 0;
  (db.Expenses || []).forEach(function (e) { if (e.Date >= start && e.Date <= today) expensesMonth += num(e.AmountIQD); });
  var products = productStock(db, stock, today);
  var live = stock.filter(function (b) { return b.remaining > 0; });
  return {
    salesToday: salesToday, countToday: countToday, salesMonth: salesMonth, creditMonth: creditMonth,
    profitMonth: profitMonth, expensesMonth: expensesMonth, netProfitMonth: profitMonth - expensesMonth,
    owed: bals.reduce(function (a, b) { return a + Math.max(0, b.balance); }, 0),
    overdue: bals.reduce(function (a, b) { return a + b.overdue; }, 0),
    overdueCount: bals.filter(function (b) { return b.overdue > 0; }).length,
    overLimitCount: bals.filter(function (b) { return b.overLimit; }).length,
    stockValueCost: live.reduce(function (a, b) { return a + b.remaining * b.landedCost; }, 0),
    stockValuePrice: live.reduce(function (a, b) { return a + b.remaining * b.sellingPrice; }, 0),
    lowStock: products.filter(function (p) { return p.status !== 'OK'; }).map(function (p) { return { id: p.id, name: p.name, unit: p.unit, inStock: p.inStock, minStock: p.minStock, status: p.status, daysLeft: p.daysLeft, perWeek: p.perWeek, reason: p.lowReason }; }),
    expiring: expiringBatches(db, today, stock, products),
    missingPrice: live.filter(function (b) { return !b.sellingPrice; }).length
  };
}

// Batches with stock left that expire within Settings.ExpiryWarnDays (default 90), soonest first.
// Already-expired batches are included with negative days.
export function expiringBatches(db, today, stock, products) {
  stock = stock || batchStock(db);
  products = products || productStock(db, stock, today);
  var warn = readSettings(db.Settings).expiryWarnDays;
  return stock.filter(function (b) { return b.remaining > 0 && b.expiry && daysBetween(today, b.expiry) <= warn; }).map(function (b) {
    var p = products.filter(function (x) { return x.id === b.productId; })[0];
    var days = daysBetween(today, b.expiry);
    return { batchId: b.id, productId: b.productId, productName: p ? p.name : b.productId, unit: p ? p.unit : '', remaining: b.remaining, expiry: b.expiry, days: days, expired: days < 0, sample: b.sample };
  }).sort(function (a, b) { return a.days - b.days; });
}

// When stock was last counted, and by whom (everyone may see this).
function lastCountInfo(db) {
  var last = null;
  (db.StockCounts || []).forEach(function (r) { if (!last || r.Date > last.Date || (r.Date === last.Date && idNumber(r.CountID, 'SC') > idNumber(last.CountID, 'SC'))) last = r; });
  return last ? { id: last.CountID, date: last.Date, by: last.CountedBy || '' } : null;
}

// Everything one screen load needs, with costs removed for Staff.
export function buildState(db, user, today) {
  var settings = readSettings(db.Settings);
  var stock = batchStock(db);
  var bals = balances(db, today);
  var products = productStock(db, stock, today);
  var dash = dashboard(db, today, stock, bals);
  var seeCosts = can(user.role, 'seeCosts');
  var closes = (db.CashClose || []).slice(-7).reverse().map(function (c) { return { id: c.CloseID, date: c.Date, by: c.ClosedBy, expected: num(c.Expected), counted: num(c.Counted), difference: num(c.Difference) }; });
  var state = {
    today: today,
    me: { name: user.name, email: user.email, role: user.role, realRole: user.realRole, canPreview: !!user.canPreview },
    settings: settings,
    lists: db.Lists || {},
    products: products,
    customers: bals.filter(function (b) { return b.active; }),
    dashboard: dash,
    cash: cashToday(db, today),
    closes: closes,
    pending: can(user.role, 'approveCredit') ? pendingSales(db) : pendingSales(db).filter(function (p) { return p.soldBy === user.name; }),
    team: user.realRole === 'Owner' ? (db.Users || []).map(function (u) { return { name: u.Name, role: u.Role, title: String(u.Title || '').trim(), hasEmail: !!u.Email }; }) : [],
    baghdad: can(user.role, 'seeMoney') ? baghdadLedger(db) : null,
    money: can(user.role, 'seeMoney') ? companyMoney(db, today) : null,
    needsPrice: batchesNeedingPrice(db),
    reminders: can(user.role, 'sendReminders') ? lastReminders(db) : {},
    countReview: can(user.role, 'seeCountDifferences') ? countReview(db, today) : [],
    lastCount: lastCountInfo(db),
    todaySales: (db.Sales || []).filter(function (s) { return s.Date === today && s.DocType === 'Sale' && notCancelled(s); }).reverse().map(function (s) {
      var c = (db.Customers || []).filter(function (x) { return x.CustomerID === s.CustomerID; })[0];
      return { id: s.SaleID, customer: c ? c.CustomerName : (s.WalkInName || ''), total: num(s.Total), pay: s.PaymentType };
    })
  };
  if (!seeCosts) {
    state.products.forEach(function (p) {
      delete p.newestCost; delete p.valueAtCost;
      p.batches.forEach(function (b) { delete b.landedCost; });
    });
    delete state.dashboard.profitMonth; delete state.dashboard.netProfitMonth; delete state.dashboard.stockValueCost; delete state.dashboard.expensesMonth;
  }
  return state;
}

// Rows of one menu tab, with cost columns removed for Staff.
// columns: the tab's header row, so an empty tab can still show an Add form.
export function listRecords(db, tab, user, columns) {
  var rule = RECORD_TABS[tab];
  if (!user || !rule || rule.view.indexOf(user.role) < 0) return fail(tr('You can’t open this list.', 'لا يمكنك فتح هذه القائمة.'));
  var hide = can(user.role, 'seeCosts') ? [] : (COST_COLUMNS[tab] || []);
  var rows = (db[tab] || []).map(function (r) {
    var o = {};
    for (var k in r) if (hide.indexOf(k) < 0) o[k] = r[k];
    return o;
  }).reverse();
  return {
    ok: true, tab: tab, rows: rows, hidden: hide,
    columns: (columns || []).filter(function (c) { return hide.indexOf(c) < 0; }),
    canAdd: rule.add.indexOf(user.role) >= 0
  };
}
