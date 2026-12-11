// iPhone feel: the small things that make a web app behave like a native one.
// - pressed look on tap (iOS only shows :active when the page listens for touches)
// - swipe a bottom panel down to close it (the X button stays, for people who don't swipe)
// - pull down at the top of a main screen to refresh
// - tap the current tab again to scroll back to the top
// - the tab bar steps aside while the keyboard is up, and the field being typed in stays visible
// - a light tap of haptic feedback on iPhones that support it (iOS 18 and later; silent elsewhere)
// Everything here is optional polish: if a gesture isn't available, the buttons still do the same job.

export const touch = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

let hooks = { onDismissSheet() {}, onRefresh: async () => {}, canRefresh: () => false };

export function init(h) {
  hooks = Object.assign(hooks, h);
  document.addEventListener('touchstart', () => {}, { passive: true });   // turns on :active styles on iOS
  initSheetDrag();
  initPullToRefresh();
  initTabToTop();
  initKeyboard();
}

// ---------- Animation helpers ----------

// Replays the screen-change animation even when the class name is the same as last time.
export function restartAnimation(el) {
  if (!el || !el.className) return;
  const c = el.className;
  el.className = '';
  void el.offsetWidth;
  el.className = c;
}

// Stops the page behind an open panel from scrolling.
export function syncLock(open) {
  document.documentElement.classList.toggle('sheet-open', open);
}

// ---------- Haptics ----------

// iOS 18+ plays a light tap when a "switch" checkbox is toggled by a tap; clicking a hidden one
// from inside a tap gives the same feel. Other phones and older iOS simply do nothing.
let hapticEl = null;
export function haptic() {
  if (!isIOS) {
    const tapped = !navigator.userActivation || navigator.userActivation.hasBeenActive;
    if (navigator.vibrate && tapped) try { navigator.vibrate(8); } catch (e) { /* not allowed */ }
    return;
  }
  try {
    if (!hapticEl) {
      hapticEl = document.createElement('label');
      hapticEl.setAttribute('aria-hidden', 'true');
      hapticEl.style.cssText = 'position:fixed;left:-100px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      input.tabIndex = -1;
      hapticEl.appendChild(input);
      document.body.appendChild(hapticEl);
    }
    hapticEl.click();
  } catch (e) { /* haptics are optional */ }
}

// ---------- Swipe a panel down to close ----------

function initSheetDrag() {
  let sheet = null, startY = 0, lastY = 0, lastT = 0, speed = 0, dy = 0, active = false, decided = false;

  document.addEventListener('touchstart', (ev) => {
    const s = ev.target.closest && ev.target.closest('.sheet');
    if (!s || ev.touches.length !== 1) { sheet = null; return; }
    const onHandle = !!ev.target.closest('.grabber, .sheet-head');
    const inField = !!ev.target.closest('input, textarea, select');
    if (inField && !onHandle) { sheet = null; return; }
    if (!onHandle && s.scrollTop > 0) { sheet = null; return; }
    sheet = s; startY = lastY = ev.touches[0].clientY; lastT = ev.timeStamp; speed = 0; dy = 0; active = false; decided = false;
  }, { passive: true });

  document.addEventListener('touchmove', (ev) => {
    if (!sheet) return;
    const y = ev.touches[0].clientY;
    const d = y - startY;
    if (!decided) {
      if (Math.abs(d) < 6) return;
      decided = true;
      active = d > 0 && sheet.scrollTop <= 0;
      if (!active) { sheet = null; return; }
      sheet.__dragging = true;
      sheet.style.transition = 'none';
      sheet.style.animation = 'none';
    }
    if (!active) return;
    ev.preventDefault();
    const dt = Math.max(1, ev.timeStamp - lastT);
    speed = (y - lastY) / dt;
    lastY = y; lastT = ev.timeStamp;
    dy = Math.max(0, d);
    sheet.style.transform = 'translateY(' + dy + 'px)';
    const scrim = sheet.parentElement;
    if (scrim) scrim.style.backgroundColor = 'rgba(31, 28, 75, ' + (0.45 * Math.max(0, 1 - dy / (sheet.offsetHeight || 400))).toFixed(3) + ')';
  }, { passive: false });

  const end = () => {
    if (!sheet || !active) { sheet = null; return; }
    const s = sheet, scrim = s.parentElement;
    sheet = null;
    const close = dy > Math.min(140, s.offsetHeight * 0.3) || speed > 0.5;
    s.style.transition = 'transform 0.24s cubic-bezier(0.2, 0.8, 0.2, 1)';
    if (close) {
      s.style.transform = 'translateY(' + (s.offsetHeight + 40) + 'px)';
      if (scrim) { scrim.style.transition = 'background-color 0.24s'; scrim.style.backgroundColor = 'rgba(31, 28, 75, 0)'; scrim.classList.add('dragged'); }
      setTimeout(() => { s.__dragging = false; hooks.onDismissSheet(); }, 200);
    } else {
      s.style.transform = 'translateY(0)';
      if (scrim) { scrim.style.transition = 'background-color 0.24s'; scrim.style.backgroundColor = ''; }
      setTimeout(() => { s.__dragging = false; s.style.transition = ''; s.style.transform = ''; s.style.animation = ''; if (scrim) scrim.style.transition = ''; }, 260);
    }
  };
  document.addEventListener('touchend', end, { passive: true });
  document.addEventListener('touchcancel', end, { passive: true });
}

// ---------- Pull down to refresh ----------

function initPullToRefresh() {
  const THRESHOLD = 70;
  let el = null, startY = 0, startX = 0, pulling = false, decided = false, dist = 0, armed = false, busy = false;

  const indicator = () => {
    if (el) return el;
    el = document.createElement('div');
    el.className = 'ptr';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/></svg>';
    document.body.appendChild(el);
    return el;
  };
  const place = (d, spin) => {
    const i = indicator();
    const top = (document.querySelector('.topbar') || { offsetHeight: 60 }).offsetHeight;
    i.style.top = top + 'px';
    i.style.transform = 'translate(-50%, ' + (d - 44) + 'px) rotate(' + (spin ? 0 : d * 4) + 'deg)';
    i.style.opacity = String(Math.min(1, d / THRESHOLD));
    i.classList.toggle('armed', d >= THRESHOLD);
    i.classList.toggle('spin', !!spin);
  };
  const hide = () => {
    if (!el) return;
    el.style.transition = 'transform 0.25s, opacity 0.2s';
    el.style.opacity = '0';
    el.style.transform = 'translate(-50%, -44px)';
    el.classList.remove('spin', 'armed');
    setTimeout(() => { if (el) el.style.transition = ''; }, 260);
  };

  document.addEventListener('touchstart', (ev) => {
    pulling = false; decided = false; dist = 0; armed = false;
    if (busy || ev.touches.length !== 1 || window.scrollY > 0 || !hooks.canRefresh()) return;
    if (document.documentElement.classList.contains('sheet-open')) return;
    if (ev.target.closest && ev.target.closest('input, textarea, select, .scan-box, .sheet')) return;
    startY = ev.touches[0].clientY; startX = ev.touches[0].clientX; pulling = true;
  }, { passive: true });

  document.addEventListener('touchmove', (ev) => {
    if (!pulling) return;
    const dy = ev.touches[0].clientY - startY, dx = ev.touches[0].clientX - startX;
    if (!decided) {
      if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
      decided = true;
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || window.scrollY > 0) { pulling = false; return; }
      if (el) el.style.transition = '';
    }
    ev.preventDefault();
    dist = Math.min(110, dy * 0.5);   // resists like the iPhone's own pull
    place(dist, false);
    if (dist >= THRESHOLD && !armed) { armed = true; haptic(); }
    if (dist < THRESHOLD) armed = false;
  }, { passive: false });

  const end = async () => {
    if (!pulling) return;
    pulling = false;
    if (dist >= THRESHOLD) {
      busy = true;
      if (el) el.style.transition = 'transform 0.2s';
      place(56, true);
      try { await hooks.onRefresh(); } catch (e) { /* the app shows its own message */ }
      busy = false;
    }
    hide();
  };
  document.addEventListener('touchend', end, { passive: true });
  document.addEventListener('touchcancel', () => { pulling = false; hide(); }, { passive: true });
}

// ---------- Tap the current tab to go back to the top ----------

function initTabToTop() {
  document.addEventListener('click', (ev) => {
    const tab = ev.target.closest && ev.target.closest('.tab[aria-current="page"]');
    if (!tab) return;
    ev.preventDefault();
    window.scrollTo({ top: 0, behavior: reduce() ? 'auto' : 'smooth' });
  });
}

// ---------- Keyboard ----------

function initKeyboard() {
  const vv = window.visualViewport;
  if (vv) {
    const check = () => {
      const open = touch && (window.innerHeight - vv.height) > 150;
      document.documentElement.classList.toggle('kb', open);
    };
    vv.addEventListener('resize', check);
    check();
  }
  if (!touch) return;
  // Keep the field being typed in above the keyboard (iOS sometimes leaves it underneath,
  // most of all inside a bottom panel).
  document.addEventListener('focusin', (ev) => {
    const t = ev.target;
    if (!t.matches || !t.matches('input, textarea, select')) return;
    setTimeout(() => {
      if (document.activeElement !== t) return;
      const r = t.getBoundingClientRect();
      const bottom = vv ? vv.height : window.innerHeight;
      if (r.bottom > bottom - 16 || r.top < 70) t.scrollIntoView({ block: 'center', behavior: reduce() ? 'auto' : 'smooth' });
    }, 320);
  });
}
