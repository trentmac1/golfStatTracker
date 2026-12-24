// Small DOM helpers shared by the views.
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const m = (d) => (d == null || !Number.isFinite(d) ? '–' : `${Math.round(d)}`);
export const signed = (n) => (n == null ? '–' : n === 0 ? 'E' : n > 0 ? `+${n}` : `${n}`);
export const pctText = (n) => (n == null ? '–' : `${n}%`);
export const one = (n) => (n == null || !Number.isFinite(n) ? '–' : n.toFixed(1));

// Colour class for a hole's score (card, review, home).
export function scoreClass(toPar) {
  if (toPar == null) return '';
  if (toPar <= -2) return 'eagle';
  if (toPar === -1) return 'birdie';
  if (toPar === 0) return 'par';
  if (toPar === 1) return 'bogey';
  return 'double';
}

export function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

let toastTimer = null;
export function toast(msg, kind = '') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 2600);
}

export function vibrate(ms = 15) {
  try { navigator.vibrate?.(ms); } catch { /* iOS has no vibration API */ }
}

// Bottom sheet built on <dialog>. `render(el)` fills it; returns a close fn.
// It slides up with a small bounce and always opens scrolled to the top
// (0.15.0); closing slides it back down before the dialog closes.
export function sheet(html, onMount) {
  const d = document.createElement('dialog');
  // On the pages that float over a scene, sheets are frosted glass too.
  d.className = document.body.classList.contains('fx-body') ? 'sheet fx-sheet' : 'sheet';
  d.tabIndex = -1;
  d.innerHTML = `<div class="sheet-grip" aria-hidden="true"></div>${html}`;
  document.body.appendChild(d);
  let closing = false;
  const close = () => {
    if (!d.open || closing) return;
    closing = true;
    if (reduced() || !d.animate) { d.close(); return; }
    d.classList.add('closing');
    let done = false;
    const finish = () => { if (!done) { done = true; d.close(); } };
    d.addEventListener('animationend', (e) => { if (e.target === d) finish(); });
    setTimeout(finish, 320); // in case the animation never runs
  };
  d.addEventListener('close', () => d.remove());
  d.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  d.addEventListener('click', (e) => { if (e.target === d) close(); });
  d.showModal();
  // showModal focuses the first button, which can scroll a long tray down.
  const toTop = () => { d.scrollTop = 0; for (const el of d.querySelectorAll('.sheet-list, .trend-rounds')) el.scrollTop = 0; };
  try { d.focus({ preventScroll: true }); } catch { /* fine */ }
  toTop();
  onMount?.(d, close);
  toTop();
  requestAnimationFrame(toTop);
  return close;
}

const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

export function confirmSheet(message, actionLabel, danger = true) {
  return new Promise((resolve) => {
    let answered = false;
    sheet(
      `<p class="sheet-msg">${esc(message)}</p>
       <div class="sheet-row">
         <button class="btn ghost" data-a="no">Cancel</button>
         <button class="btn ${danger ? 'danger' : 'primary'}" data-a="yes">${esc(actionLabel)}</button>
       </div>`,
      (d, close) => {
        d.addEventListener('click', (e) => {
          const a = e.target.closest('[data-a]')?.dataset.a;
          if (!a) return;
          answered = true;
          resolve(a === 'yes');
          close();
        });
        d.addEventListener('close', () => { if (!answered) resolve(false); });
      },
    );
  });
}

// Share a file on iOS (Save to Files, AirDrop, Mail), or download elsewhere.
// Resolves true once it's shared or downloaded, false if the share sheet was
// closed without saving (so "Last backup" only moves when there is one).
const fileOf = ({ name, text, type }) => new File([new Blob([text], { type })], name, { type });
function download(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
export async function saveFile(name, text, type) {
  const file = fileOf({ name, text, type });
  if (navigator.canShare?.({ files: [file] })) {
    // Files only: on iPhone a title (or text) is saved as an extra text file
    // next to the export when you pick Save to Files.
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  download(file);
  return true;
}

// Several files in one share sheet (the backup, the CSV and the training
// data, for Claude). Resolves:
//   'saved'      shared together, or downloaded where there's no share sheet
//   'cancelled'  the share sheet was closed
//   'again'      the browser wants a fresh tap (working the files out took too
//                long after the tap): call it again from the next tap
//   'one-by-one' this browser shares one file at a time (saveFile each)
export async function saveFiles(list) {
  const files = list.map(fileOf);
  if (navigator.canShare?.({ files })) {
    try { await navigator.share({ files }); return 'saved'; }
    catch (e) { return e.name === 'AbortError' ? 'cancelled' : e.name === 'NotAllowedError' ? 'again' : 'one-by-one'; }
  }
  if (navigator.canShare?.({ files: files.slice(0, 1) })) return 'one-by-one';
  for (const f of files) { download(f); await new Promise((r) => setTimeout(r, 350)); }
  return 'saved';
}

export function pickFile(accept) {
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = accept;
    i.onchange = () => resolve(i.files?.[0] ?? null);
    i.click();
  });
}

// Info buttons: a small blue ⓘ that shows a longer explanation when tapped,
// so screens stay tidy. info(key, html) gives { btn, body }: put btn in a
// heading or label and body where the text should open. `key` names the
// text on its screen; it stays open through redraws until tapped again.
const openInfo = new Set();
let infoSeq = 0;
export function info(key, html, cls = 'note') {
  const id = `info-${++infoSeq}`;
  const open = openInfo.has(key);
  return {
    btn: `<button type="button" class="info-btn" data-info="${esc(key)}" aria-controls="${id}" aria-expanded="${open}" aria-label="More information"><span aria-hidden="true">i</span></button>`,
    body: `<div class="${cls} info-body" id="${id}"${open ? '' : ' hidden'}>${html}</div>`,
  };
}

// A new screen starts with every explanation closed.
export function closeAllInfo() { openInfo.clear(); }

// One listener for every info button, run before the views' own click
// handlers so tapping ⓘ never counts as tapping the row or tile around it.
export function initInfoButtons(doc = document) {
  doc.addEventListener('click', (e) => {
    const b = e.target.closest?.('.info-btn');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    const body = doc.getElementById(b.getAttribute('aria-controls'));
    const open = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', String(open));
    if (body) body.hidden = !open;
    if (open) openInfo.add(b.dataset.info); else openInfo.delete(b.dataset.info);
  }, true);
}

// A heading with its explanation behind an info button:
// titled('h2', 'Backup', 'set-backup', 'Rounds live only on this phone…').
// `title` and `html` are HTML (escape any user text first).
export function titled(tag, title, key, html, attrs = '') {
  const i = info(key, html);
  return `<${tag}${attrs ? ` ${attrs}` : ''}>${title}${i.btn}</${tag}>${i.body}`;
}
