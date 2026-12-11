// The sales receipt, drawn as a picture in Goran's Canva design (design-reference/brand/receipt-canva.png).
// Same size as the Canva file (1414 x 2000, A4 shape). Labels stay in Arabic, as on the paper receipt.
// More than 11 lines makes the page taller; nothing is ever cut off.

const W = 1414, BASE_H = 2000, ROWS = 11;
const NAVY = '#1F1C4B', RED = '#FF3838', INK = '#111111';
const FONT = "Poppins, 'Noto Sans Arabic', 'Segoe UI', sans-serif";
// Column edges, left to right: unit price | qty | weight | details | line total
const COLS = [100, 268, 400, 514, 1104, 1318];
const TOP = 488, HEAD_H = 92, ROW_H = 87.7;

const imgCache = {};
function loadImg(src) {
  if (!imgCache[src]) imgCache[src] = new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  return imgCache[src];
}

const money = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' IQD';

async function fontsReady() {
  if (!document.fonts) return;
  await Promise.all([
    document.fonts.load(`400 26px ${FONT}`, 'Aa 0123'), document.fonts.load(`600 26px ${FONT}`, 'Aa 0123'),
    document.fonts.load(`400 26px 'Noto Sans Arabic'`, 'التفاصيل'), document.fonts.load(`700 26px 'Noto Sans Arabic'`, 'التفاصيل')
  ]).catch(() => { /* the fallback font still works */ });
}

function text(c, s, x, y, { size = 26, weight = 400, color = INK, align = 'center', dir = 'ltr', max = 0, spacing = 0 } = {}) {
  let sz = size;
  c.direction = dir;
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.fillStyle = color;
  if ('letterSpacing' in c) c.letterSpacing = spacing + 'px';
  c.font = `${weight} ${sz}px ${FONT}`;
  while (max && sz > 14 && c.measureText(s).width > max) { sz -= 1; c.font = `${weight} ${sz}px ${FONT}`; }
  c.fillText(s, x, y);
  if ('letterSpacing' in c) c.letterSpacing = '0px';
}

// An Arabic label with a number to its left, both ending at xRight (keeps the number readable).
function labelValue(c, label, value, xRight, y, opts = {}) {
  text(c, label, xRight, y, Object.assign({}, opts, { align: 'right', dir: 'rtl' }));
  c.font = `${opts.weight || 400} ${opts.size || 26}px ${FONT}`; c.direction = 'rtl';
  const w = c.measureText(label).width;
  text(c, value, xRight - w - 12, y, Object.assign({}, opts, { align: 'right', dir: 'ltr', weight: opts.valueWeight || opts.weight || 400 }));
  c.font = `${opts.valueWeight || opts.weight || 400} ${opts.size || 26}px ${FONT}`; c.direction = 'ltr';
  return xRight - w - 12 - c.measureText(value).width;
}

function line(c, x1, y1, x2, y2, w = 2, color = INK, dash) {
  c.save(); c.strokeStyle = color; c.lineWidth = w; if (dash) c.setLineDash(dash);
  c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); c.restore();
}

// data: from receiptData() in logic.js. Returns a canvas.
export async function drawReceipt(data) {
  await fontsReady();
  const [logo, mark] = await Promise.all([loadImg('img/logo-color.png'), loadImg('img/mark-color.png')]);
  const rows = Math.max(ROWS, data.lines.length);
  const extra = (rows - ROWS) * ROW_H;
  const H = Math.round(BASE_H + extra);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, W, H);

  // Header: logo, address, phones
  c.drawImage(logo, 652, 30, 664, 222);
  text(c, data.address, 1266, 300, { size: 24, align: 'right', dir: 'rtl' });
  text(c, data.phones, 160, 300, { size: 24, align: 'left', spacing: 2 });
  line(c, 100, 322, 1318, 322, 2);

  // Date (day / month / year, read right to left as on the Canva receipt)
  const [y, m, d] = String(data.date || '').split('-');
  labelValue(c, 'التاريخ :', `${y} / ${Number(m)} / ${Number(d)}`, 1296, 400, { size: 25, valueWeight: 600 });
  text(c, data.paymentType === 'Credit' ? 'الدفع : آجل' : 'الدفع : نقداً', 103, 400, { size: 24, align: 'left', dir: 'rtl', color: '#444' });

  // Customer and receipt number
  text(c, 'حضرة السيد :', 1300, 460, { size: 25, align: 'right', dir: 'rtl' });
  line(c, 392, 473, 1165, 473, 1.5, '#555', [2, 3]);
  text(c, data.customer || 'زبون نقدي', 778, 458, { size: 27, weight: 600, max: 760, dir: /[؀-ۿ]/.test(data.customer || 'ع') ? 'rtl' : 'ltr' });
  text(c, 'المحترم', 383, 460, { size: 25, align: 'right', dir: 'rtl' });
  text(c, 'NO.', 103, 456, { size: 24, weight: 700, align: 'left', spacing: 3 });
  text(c, String(data.number), 175, 456, { size: 26, weight: 700, align: 'left', color: RED, spacing: 2 });

  // Faint logo behind the table
  c.save(); c.globalAlpha = 0.16; c.drawImage(mark, 170, 735 + extra / 2, 1070, 819); c.restore();

  // Table
  const bottom = TOP + HEAD_H + rows * ROW_H;
  c.fillStyle = NAVY; c.fillRect(COLS[0], TOP, COLS[5] - COLS[0], HEAD_H);
  const heads = ['سعر المفرد', 'العدد', 'الوزن', 'التفاصيل', 'المبلغ الكلي'];
  heads.forEach((h, i) => text(c, h, (COLS[i] + COLS[i + 1]) / 2, TOP + HEAD_H / 2, { size: 28, color: '#FFFFFF', dir: 'rtl' }));
  for (let r = 0; r <= rows; r++) line(c, COLS[0], TOP + HEAD_H + r * ROW_H, COLS[5], TOP + HEAD_H + r * ROW_H, 1.5);
  COLS.forEach((x) => line(c, x, TOP, x, bottom, 1.5));
  line(c, COLS[0], TOP, COLS[5], TOP, 2);

  data.lines.forEach((l, i) => {
    const cy = TOP + HEAD_H + i * ROW_H + ROW_H / 2;
    text(c, money(l.unitPrice), (COLS[0] + COLS[1]) / 2, cy, { size: 24, max: COLS[1] - COLS[0] - 16 });
    text(c, String(l.qty), (COLS[1] + COLS[2]) / 2, cy, { size: 24 });
    text(c, l.size || '', (COLS[2] + COLS[3]) / 2, cy, { size: 24, max: COLS[3] - COLS[2] - 12 });
    const ar = /[؀-ۿ]/.test(l.name);
    text(c, l.name, ar ? COLS[4] - 8 : COLS[3] + 8, cy, { size: 24, align: ar ? 'right' : 'left', dir: ar ? 'rtl' : 'ltr', max: COLS[4] - COLS[3] - 16, spacing: ar ? 0 : 1 });
    text(c, money(l.total), (COLS[4] + COLS[5]) / 2, cy, { size: 24, max: COLS[5] - COLS[4] - 16 });
  });

  // Discount line (only when there is one), then the total box
  const boxTop = 1642 + extra;
  if (data.discount > 0) {
    const left = labelValue(c, 'المجموع قبل الخصم :', money(data.gross), 1300, boxTop - 44, { size: 22, color: '#444' });
    labelValue(c, 'الخصم ' + data.discountPct + '٪ :', '− ' + money(data.discount), left - 60, boxTop - 44, { size: 22, color: '#444' });
  }
  c.fillStyle = NAVY; c.fillRect(1100, boxTop, 218, 92);
  c.strokeStyle = INK; c.lineWidth = 2; c.strokeRect(100, boxTop, 1218, 92);
  text(c, 'المجموع الكلي', 1209, boxTop + 46, { size: 28, color: '#FFFFFF', dir: 'rtl' });
  text(c, money(data.total), 1080, boxTop + 46, { size: 26, align: 'right', spacing: 1 });

  // Signatures
  const sig = 1893 + extra;
  line(c, 103, sig, 384, sig, 2);
  line(c, 1038, sig, 1318, sig, 2);
  text(c, 'توقيع الزبون', 240, sig + 42, { size: 30, dir: 'rtl' });
  text(c, 'توقيع المبيعات', 1180, sig + 42, { size: 30, dir: 'rtl' });
  return cv;
}

export function receiptFileName(data) {
  return 'receipt-' + data.number + '.png';
}
