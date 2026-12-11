// Updates the page in place instead of rebuilding it on every change.
// Rebuilding (innerHTML) threw away the whole screen on each keystroke: panels replayed their opening
// animation, scroll positions inside panels jumped, and the phone redrew everything. Here only what
// changed is touched, so typing, scrolling and animations stay smooth.
//
// Rules:
// - Elements are matched by position and tag, or by id / data-key when they have one.
// - An element with data-keep keeps its children as they are (the camera's <video> lives in one).
// - An element with data-exit plays its "leaving" animation before it is removed (the bottom panel).
// - A field being typed into keeps its text and caret unless the app changed the value itself.

export function morph(target, html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  patchChildren(target, tpl.content);
}

function keyOf(n) {
  return n.nodeType === 1 ? (n.getAttribute('id') || n.getAttribute('data-key') || null) : null;
}

function same(a, b) {
  return a.nodeType === b.nodeType && a.nodeName === b.nodeName && keyOf(a) === keyOf(b);
}

function leaving(n) { return n && n.nodeType === 1 && n.__leaving; }

function patchChildren(from, to) {
  let a = from.firstChild;
  let b = to.firstChild;
  while (b) {
    const nextB = b.nextSibling;
    while (leaving(a)) a = a.nextSibling;
    if (a && same(a, b)) {
      patchNode(a, b);
      a = a.nextSibling;
    } else {
      const k = keyOf(b);
      let found = null;
      if (k) for (let x = a; x; x = x.nextSibling) if (!leaving(x) && keyOf(x) === k && x.nodeName === b.nodeName) { found = x; break; }
      if (found) { from.insertBefore(found, a); patchNode(found, b); }
      else from.insertBefore(b, a);
    }
    b = nextB;
  }
  while (a) {
    const next = a.nextSibling;
    if (!leaving(a)) removeNode(a);
    a = next;
  }
}

function removeNode(n) {
  if (n.nodeType === 1 && n.hasAttribute('data-exit') && !reduceMotion()) {
    n.__leaving = true;
    n.classList.add('leaving');
    n.setAttribute('aria-hidden', 'true');
    n.style.pointerEvents = 'none';
    let done = false;
    const go = () => { if (!done) { done = true; n.remove(); } };
    n.addEventListener('animationend', (ev) => { if (ev.target === n) go(); });
    setTimeout(go, 320);
    return;
  }
  n.remove();
}

function reduceMotion() {
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function patchNode(a, b) {
  if (a.nodeType === 3 || a.nodeType === 8) {
    if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue;
    return;
  }
  if (a.nodeType !== 1) return;
  syncAttributes(a, b);
  const tag = a.nodeName;
  if (tag === 'INPUT') { syncInput(a, b); return; }
  if (tag === 'TEXTAREA') {
    const v = b.textContent;
    if (a.value !== v) setValueKeepCaret(a, v);
    return;
  }
  if (a.hasAttribute('data-keep')) return;
  patchChildren(a, b);
  if (tag === 'SELECT') {
    const sel = b.querySelector('option[selected]');
    const v = sel ? sel.value : (a.options[0] ? a.options[0].value : '');
    if (a.value !== v) a.value = v;
  }
}

function syncAttributes(a, b) {
  const keep = a.__leaving;
  if (keep) return;
  for (let i = a.attributes.length - 1; i >= 0; i--) {
    const name = a.attributes[i].name;
    if (!b.hasAttribute(name) && name !== 'style') a.removeAttribute(name);
  }
  for (let i = 0; i < b.attributes.length; i++) {
    const { name, value } = b.attributes[i];
    if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  }
  if (a.hasAttribute('style') && !b.hasAttribute('style') && !a.__dragging) a.removeAttribute('style');
}

function syncInput(a, b) {
  const type = (b.getAttribute('type') || 'text').toLowerCase();
  if (type === 'checkbox' || type === 'radio') {
    const c = b.hasAttribute('checked');
    if (a.checked !== c) a.checked = c;
    return;
  }
  if (type === 'file') return;
  const v = b.getAttribute('value') || '';
  if (a.value !== v) {
    // A date box being typed into keeps its own state until it is left (see app.js).
    if (type === 'date' && document.activeElement === a) return;
    setValueKeepCaret(a, v);
  }
}

function setValueKeepCaret(el, v) {
  const focused = document.activeElement === el;
  let s = null, e = null;
  try { if (focused) { s = el.selectionStart; e = el.selectionEnd; } } catch (x) { /* no caret on this type */ }
  el.value = v;
  if (focused && s !== null) {
    const p = Math.min(s, v.length), q = Math.min(e, v.length);
    try { el.setSelectionRange(p, q); } catch (x) { /* no caret on this type */ }
  }
}
