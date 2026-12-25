// The share sheet (0.30.0): what Share on a finished round opens. The
// round's picture (views/shareart.js) fills the screen over the page,
// blurred and dimmed behind it, and builds itself as it arrives
// (js/sharefx.js). Swipe (or tap the names under it) between the two looks,
// Course and Scorecard; pick Story (Instagram) or Post (messages and
// feeds); the sun and moon turn the picture Light or Dark; Share hands it
// to the phone's share sheet (Messages, Instagram, Save Image). The
// picture is made into a JPEG as soon as it has built, so the share sheet
// opens straight from the tap. A press and hold on the picture saves it
// too, where the share sheet can't open. The last look, shape and theme
// picked are remembered.
import * as db from '../db.js';
import { deriveRound } from '../stats.js';
import { esc, toast, vibrate } from '../ui.js';
import { reducedMotion } from '../motion.js';
import { personalBests } from '../bests.js';
import { SIG_KEY, validSignature } from '../signature.js';
import { shareData, shareSvg, FORMATS } from './shareart.js';
import { svgImage, svgToBlob, pictureName, canSharePicture, sharePicture } from '../roundshare.js';
import { playBuild, springEasing } from '../sharefx.js';

export const LOOKS = [['course', 'Course'], ['card', 'Scorecard']];
export const KEYS = { look: 'shareLook', format: 'shareFormat', theme: 'shareTheme' };
const OUT = 'cubic-bezier(.16,1,.3,1)';
const GAP = 22;
const canMove = () => !reducedMotion() && 'animate' in Element.prototype;
const appTheme = () => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

const ICON = {
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  theme: `<svg class="shr-sun" viewBox="0 0 24 24" aria-hidden="true"><g class="shr-sunb"><circle cx="12" cy="12" r="4.6"/><path d="M12 1.8v2.4M12 19.8v2.4M1.8 12h2.4M19.8 12h2.4M4.8 4.8l1.7 1.7M17.5 17.5l1.7 1.7M4.8 19.2l1.7-1.7M17.5 6.5l1.7-1.7"/></g>
    <path class="shr-moon" d="M19.6 14.6A8.2 8.2 0 0 1 9.4 4.4a8.2 8.2 0 1 0 10.2 10.2Z"/></svg>`,
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5v11M8 7.2l4-3.9 4 3.9"/><path d="M8.6 10.4H7A1.9 1.9 0 0 0 5.1 12.3v6.3A1.9 1.9 0 0 0 7 20.5h10a1.9 1.9 0 0 0 1.9-1.9v-6.3A1.9 1.9 0 0 0 17 10.4h-1.6"/></svg>',
  save: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5v11.5M7.6 10.8l4.4 4.4 4.4-4.4"/><path d="M5 17.5v1.2A1.8 1.8 0 0 0 6.8 20.5h10.4a1.8 1.8 0 0 0 1.8-1.8v-1.2"/></svg>',
  tick: '<svg class="shr-tick" viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="M5.5 12.6l4.1 4.1 8.9-9.2"/></svg>',
};

// Everything the picture needs, from the phone: the round, its course and
// shots, the signature, and the round's personal bests (only rounds played
// before it count, as on its finish).
export async function shareInput(roundId) {
  const round = await db.get('rounds', roundId);
  if (!round) return null;
  const course = await db.get('courses', round.courseId);
  if (!course) return null;
  const r = deriveRound(course, round, await db.shotsForRound(roundId));
  const [rounds, courses] = await Promise.all([db.all('rounds'), db.all('courses')]);
  const byId = new Map(courses.map((c) => [c.id, c]));
  const others = [];
  for (const rd of rounds) {
    if (rd.id === roundId || !(String(rd.date) < String(round.date))) continue;
    const c = byId.get(rd.courseId);
    if (c) others.push({ round: rd, r: deriveRound(c, rd, await db.shotsForRound(rd.id)), course: c });
  }
  const saved = await db.getSetting(SIG_KEY, null);
  return shareData({ round, course, r, sig: validSignature(saved) ? saved : null, bests: personalBests({ round, r, course }, others) });
}

let openNow = null;
let uid = 0;

// Opens the sheet for a round. opts.input: shareData() already made (for
// tests and films). Resolves once it has closed.
export async function openShareSheet(roundId, { input = null } = {}) {
  if (openNow) return openNow;
  let release;
  openNow = new Promise((r) => { release = r; });
  try { await runSheet(roundId, input); } finally { openNow = null; release(); }
}

async function runSheet(roundId, given) {
  const settings = {
    look: await db.getSetting(KEYS.look, 'course'),
    format: await db.getSetting(KEYS.format, 'story'),
    theme: await db.getSetting(KEYS.theme, null),
  };
  const S = {
    look: LOOKS.some(([k]) => k === settings.look) ? settings.look : 'course',
    format: FORMATS[settings.format] ? settings.format : 'story',
    theme: settings.theme === 'dark' || settings.theme === 'light' ? settings.theme : appTheme(),
  };
  let shareable = false;
  try { shareable = !!navigator.canShare?.({ files: [new File(['x'], 'round.jpg', { type: 'image/jpeg' })] }); } catch { shareable = false; }
  const d = document.createElement('dialog');
  d.className = 'shr';
  d.setAttribute('aria-label', 'Share a picture of this round');
  d.innerHTML = `<div class="shr-veil"></div>
    <div class="shr-body">
      <div class="shr-top">
        <button class="shr-btn shr-x" type="button" data-a="close" aria-label="Close">${ICON.close}</button>
        <p class="shr-title">Share round</p>
        <button class="shr-btn shr-theme${S.theme === 'dark' ? ' dark' : ''}" type="button" data-a="theme" aria-pressed="${S.theme === 'dark'}" aria-label="Dark picture">${ICON.theme}</button>
      </div>
      <div class="shr-stage">
        <div class="shr-track">${LOOKS.map(([k, label]) => `<figure class="shr-item" data-look="${k}"><div class="shr-frame" role="img" aria-label="${esc(label)} picture"><div class="shr-skel"><i></i></div><i class="shr-sheen" aria-hidden="true"></i></div></figure>`).join('')}</div>
      </div>
      <div class="shr-looks" role="tablist" aria-label="Look"><div class="shr-looks-row">${LOOKS.map(([k, label]) => `<button class="shr-look" type="button" role="tab" data-look="${k}" aria-selected="${k === S.look}">${esc(label)}</button>`).join('')}</div></div>
      <div class="shr-seg" role="radiogroup" aria-label="Shape"><i class="shr-thumb" aria-hidden="true"></i>${Object.entries(FORMATS).map(([k, F]) => `<button type="button" role="radio" data-format="${k}" aria-checked="${k === S.format}"><b>${F.label}</b><small>${k === 'story' ? '9:16' : '4:5'}</small></button>`).join('')}</div>
      <button class="shr-go" type="button" data-a="share"><span class="shr-go-ic">${shareable ? ICON.share : ICON.save}</span><span class="shr-go-t">${shareable ? 'Share picture' : 'Save picture'}</span>${ICON.tick}<i class="shr-spin" aria-hidden="true"></i></button>
      <p class="shr-hint" aria-live="polite"></p>
    </div>`;
  document.body.appendChild(d);
  document.documentElement.classList.add('shr-open');
  const $ = (s) => d.querySelector(s);
  const stage = $('.shr-stage'), track = $('.shr-track');
  const items = LOOKS.map(([k]) => ({ look: k, el: d.querySelector(`.shr-item[data-look="${k}"]`) }));
  items.forEach((it) => { it.frame = it.el.querySelector('.shr-frame'); });
  const go = $('.shr-go'), hint = $('.shr-hint');
  const cache = new Map(); // look|format|theme → { pic, fullUrl, file, jpegUrl }
  const urls = new Set();
  let D = given, closed = false, build = null, gen = 0;

  // ---------- sizes ----------
  let fw = 0, fh = 0, stageW = 0;
  const measure = () => {
    const box = stage.getBoundingClientRect();
    stageW = box.width;
    const F = FORMATS[S.format];
    const a = F.w / F.h;
    fh = Math.max(120, Math.min(box.height - 26, (box.width * (S.format === 'story' ? 0.66 : 0.76)) / a));
    fw = fh * a;
    d.style.setProperty('--fw', `${fw.toFixed(1)}px`);
    d.style.setProperty('--fh', `${fh.toFixed(1)}px`);
    d.style.setProperty('--gap', `${GAP}px`);
  };

  // ---------- the carousel ----------
  const idxOf = (look) => Math.max(0, LOOKS.findIndex(([k]) => k === look));
  const slotX = (i) => stageW / 2 - fw / 2 - i * (fw + GAP);
  let x = 0, vx = 0, target = 0, springRaf = 0;
  const lookRow = $('.shr-looks-row'), lookBtns = [...d.querySelectorAll('.shr-look')];
  const place = () => {
    track.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`;
    const pos = (slotX(0) - x) / (fw + GAP); // 0 at Course, 1 at Scorecard
    items.forEach((it, i) => {
      const dd = i - pos, a = Math.min(1, Math.abs(dd));
      it.el.style.transform = `translate3d(0, 0, 0) rotateY(${(-dd * 14).toFixed(2)}deg) scale(${(1 - 0.13 * a).toFixed(4)})`;
      it.el.style.opacity = (1 - 0.5 * a).toFixed(3);
    });
    // The names under it slide with it, the one in front in the flag's colour.
    const centres = lookBtns.map((b) => b.offsetLeft + b.offsetWidth / 2);
    const c = centres[0] + (centres[1] - centres[0]) * Math.max(0, Math.min(1, pos));
    lookRow.style.transform = `translate3d(${(-c).toFixed(2)}px, 0, 0)`;
    lookBtns.forEach((b, i) => b.style.setProperty('--on', Math.max(0, 1 - Math.abs(i - pos)).toFixed(3)));
  };
  const springTo = (i, v0 = 0) => {
    target = slotX(i);
    vx = v0;
    cancelAnimationFrame(springRaf);
    if (!canMove()) { x = target; place(); return; }
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(0.032, (now - last) / 1000);
      last = now;
      const a = -260 * (x - target) - 30 * vx;
      vx += a * dt;
      x += vx * dt;
      if (Math.abs(x - target) < 0.3 && Math.abs(vx) < 8) { x = target; vx = 0; place(); return; }
      place();
      springRaf = requestAnimationFrame(step);
    };
    springRaf = requestAnimationFrame(step);
  };

  // ---------- pictures ----------
  const keyOf = (look) => `${look}|${S.format}|${S.theme}`;
  const entry = (look) => {
    const key = keyOf(look);
    if (!cache.has(key)) cache.set(key, { key, look, pic: shareSvg(D, { format: S.format, look, theme: S.theme, id: `shr${++uid}` }) });
    return cache.get(key);
  };
  const track1 = (u) => { urls.add(u); return u; };
  const fullImg = async (e) => {
    if (!e.fullUrl) {
      const { url } = await svgImage(e.pic.svg);
      e.fullUrl = track1(url);
    }
    return e.fullUrl;
  };
  const jpeg = async (e) => {
    if (!e.file) {
      const blob = await svgToBlob(e.pic.svg, e.pic.w, e.pic.h, { type: 'image/jpeg', quality: 0.95 });
      e.file = new File([blob], pictureName(D.club, D.round.date, 'jpg'), { type: 'image/jpeg' });
      e.jpegUrl = track1(URL.createObjectURL(e.file));
    }
    return e.file;
  };
  // A layer of the frame: an image, or the base and the overlay for a build.
  // It comes in hidden and stays so until swapIn shows it, so a picture that
  // loads before its fade has begun never flashes up whole.
  const layer = (frame, html) => {
    const lay = document.createElement('div');
    lay.className = 'shr-lay';
    lay.style.opacity = '0';
    lay.innerHTML = html;
    frame.insertBefore(lay, frame.querySelector('.shr-sheen'));
    return lay;
  };
  const decoded = async (lay) => { for (const img of lay.querySelectorAll('img')) { try { await img.decode(); } catch { /* shown when it loads */ } } };
  // Story or Post, as a camera changes shape: the old picture goes first
  // (setFormat), then the new one comes up in the new shape, settling from a
  // touch larger, so the two never show over each other.
  let shapeAt = 0;
  const shapeIn = (lay) => {
    const delay = Math.max(0, shapeAt + 130 - performance.now());
    lay.animate([{ transform: 'scale(1.045)' }, { transform: 'none' }], { duration: 700, easing: OUT, delay, fill: 'backwards' });
    return lay.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out', delay, fill: 'backwards' });
  };
  // Swaps in a new layer over the old ones, fading it in (round from a
  // corner, for a new theme; settling into the new shape, for Story or
  // Post), then drops the old.
  const swapIn = async (frame, lay, how = 'fade') => {
    const old = [...frame.querySelectorAll('.shr-lay')].filter((l) => l !== lay);
    const skel = frame.querySelector('.shr-skel');
    if (canMove() && how !== 'cut') {
      const a = how === 'reveal'
        ? lay.animate([{ clipPath: 'circle(0% at 100% 0%)' }, { clipPath: 'circle(150% at 100% 0%)' }], { duration: 720, easing: 'cubic-bezier(.6,.05,.25,1)' })
        : how === 'shape' ? shapeIn(lay)
          : lay.animate([{ opacity: 0 }, { opacity: 1 }], { duration: how === 'slow' ? 420 : 200, easing: 'ease-out' });
      lay.style.opacity = '';
      if (skel) skel.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' });
      try { await a.finished; } catch { /* cut short */ }
    }
    lay.style.opacity = '';
    old.forEach((l) => l.remove());
    skel?.remove();
  };
  // The picture as it is, or (for a look not built yet, off to the side)
  // only its base, so its parts can still come in when it's brought round.
  // it.shown says what the frame shows or is about to; a later call that
  // wants something else wins, and an earlier one still loading drops out.
  const showStill = async (it, how = 'fade', { base = false } = {}) => {
    const e = entry(it.look);
    const want = `${e.key}${base ? '|base' : ''}`;
    it.shown = want;
    let src;
    if (base) {
      if (!e.baseUrl) e.baseUrl = track1((await svgImage(e.pic.base)).url);
      src = e.baseUrl;
    } else src = e.jpegUrl ?? await fullImg(e);
    if (closed || it.shown !== want) return;
    const lay = layer(it.frame, `<img class="shr-pic" alt="" src="${src}">`);
    await decoded(lay);
    if (closed || it.shown !== want) { lay.remove(); return; }
    await swapIn(it.frame, lay, how);
  };
  // The other look, made ready behind the one in front: its base if it
  // hasn't built yet (its parts still to come in), else as it is.
  const readyOthers = async (it, my) => {
    for (const other of items) {
      if (other === it || closed || my !== gen) continue;
      const k = keyOf(other.look), want = seen.has(other.look) ? k : `${k}|base`;
      if (other.shown !== want && other.shown !== `${k}|jpeg`) await showStill(other, 'slow', { base: !seen.has(other.look) });
    }
  };
  const sheen = (it) => {
    if (!canMove()) return;
    it.frame.querySelector('.shr-sheen')?.animate([{ transform: 'translate3d(-75%, 0, 0)', opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.8 }, { transform: 'translate3d(75%, 0, 0)', opacity: 0 }],
      { duration: 1100, easing: 'cubic-bezier(.45,0,.25,1)' });
  };
  // Each look builds itself the first time it comes to the front; after
  // that (and after a change of shape or theme) it shows as it is.
  const seen = new Set();
  const present = async (it, { how = 'fade' } = {}) => {
    const my = ++gen;
    build?.skip();
    const e = entry(it.look);
    if (seen.has(it.look) || !canMove()) {
      seen.add(it.look);
      if (it.shown !== e.key && it.shown !== `${e.key}|jpeg`) await showStill(it, how);
    } else {
      seen.add(it.look);
      if (!e.baseUrl) e.baseUrl = track1((await svgImage(e.pic.base)).url);
      if (closed || my !== gen) return;
      const lay = layer(it.frame, `<img class="shr-base" alt="" src="${e.baseUrl}">${e.pic.overlay}`);
      const svg = lay.querySelector('svg');
      svg.removeAttribute('width');
      svg.removeAttribute('height');
      svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
      svg.classList.add('shr-over');
      it.shown = e.key;
      await decoded(lay);
      if (closed || my !== gen) { lay.remove(); return; }
      build = playBuild(svg, it.look, {
        onImpact: () => {
          vibrate(18);
          if (canMove()) it.frame.animate([{ transform: 'none' }, { transform: 'translate3d(0, 3px, 0) scale(.995)' }, { transform: 'translate3d(0, -1px, 0)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
        },
      });
      swapIn(it.frame, lay, 'fast');
      await build.done;
      if (closed || my !== gen) return;
      sheen(it);
      // The other look comes ready now (not after the file is made), so a
      // swipe straight after the build brings in a picture, not an empty pane.
      readyOthers(it, my);
      await new Promise((r) => setTimeout(r, 1150));
      if (closed || my !== gen) return;
    }
    // Made ready to share, then shown as that very file (so a press and hold
    // saves it), and the other look made ready behind.
    try {
      await jpeg(e);
      if (closed || my !== gen) return;
      if (it.shown !== `${e.key}|jpeg`) {
        await showStill(it, 'cut');
        if (closed || my !== gen) return;
        it.shown = `${e.key}|jpeg`;
      }
    } catch { /* made again when Share is tapped */ }
    await readyOthers(it, my);
  };
  const front = () => items[idxOf(S.look)];

  // ---------- opening ----------
  d.showModal();
  measure();
  x = slotX(idxOf(S.look));
  place();
  try { $('.shr-go').focus({ preventScroll: true }); } catch { /* fine */ }
  const setHint = () => {
    const F = FORMATS[S.format];
    hint.textContent = shareable ? `${F.w} × ${F.h} · ${S.format === 'story' ? 'for an Instagram story' : 'for a post or a message'}` : 'Or press and hold the picture to save it';
  };
  setHint();
  const placeThumb = () => { $('.shr-seg').style.setProperty('--at', S.format === 'post' ? '1' : '0'); };
  placeThumb();
  if (canMove()) {
    const spring = springEasing({ f: 1.5, z: 0.62 });
    $('.shr-veil').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, easing: 'ease-out' });
    front().frame.animate([{ opacity: 0, transform: 'translate3d(0, 70px, 0) rotateX(16deg) scale(.88)' }, { opacity: 1, transform: 'none' }],
      { duration: spring.duration, easing: spring.easing, delay: 40, fill: 'backwards' });
    items.filter((it) => it !== front()).forEach((it) => it.frame.animate([{ opacity: 0, transform: 'translate3d(60px, 30px, 0) scale(.9)' }, { opacity: 1, transform: 'none' }],
      { duration: 900, easing: OUT, delay: 220, fill: 'backwards' }));
    [$('.shr-top'), $('.shr-looks'), $('.shr-seg'), go, hint].forEach((el, j) => el.animate(
      [{ opacity: 0, transform: `translate3d(0, ${j ? 18 : -10}px, 0)` }, { opacity: 1, transform: 'none' }],
      { duration: 700, easing: OUT, delay: 120 + j * 55, fill: 'backwards' },
    ));
  }

  // ---------- closing ----------
  let resolveClosed;
  const whenClosed = new Promise((r) => { resolveClosed = r; });
  const close = async () => {
    if (closed) return;
    closed = true;
    build?.stop();
    cancelAnimationFrame(springRaf);
    if (canMove()) {
      const out = { duration: 240, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' };
      front().frame.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(0, 40px, 0) scale(.94)' }], out);
      d.querySelector('.shr-body').animate([{ opacity: 1 }, { opacity: 0 }], { ...out, duration: 200 });
      await $('.shr-veil').animate([{ opacity: 1 }, { opacity: 0 }], { ...out, duration: 300 }).finished.catch(() => {});
    }
    d.close();
  };
  d.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  d.addEventListener('close', () => {
    closed = true;
    removeEventListener('resize', onResize);
    removeEventListener('hashchange', close);
    for (const u of urls) URL.revokeObjectURL(u);
    urls.clear();
    cache.clear();
    d.remove();
    document.documentElement.classList.remove('shr-open');
    resolveClosed();
  });
  const onResize = () => { measure(); x = slotX(idxOf(S.look)); place(); };
  addEventListener('resize', onResize);
  addEventListener('hashchange', close);

  // ---------- choices ----------
  const setLook = (look, { spring = true, v0 = 0 } = {}) => {
    const changed = look !== S.look;
    S.look = look;
    lookBtns.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.look === look)));
    if (spring) springTo(idxOf(look), v0);
    if (changed) {
      vibrate(8);
      db.setSetting(KEYS.look, look);
      if (D) present(front());
    }
  };
  const restyle = async (how) => {
    seen.add(S.look);
    await present(front(), { how });
  };
  const setFormat = async (format) => {
    if (format === S.format || !D) return;
    vibrate(8);
    const from = { w: fw, h: fh };
    S.format = format;
    db.setSetting(KEYS.format, format);
    d.querySelectorAll('[data-format]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.format === format)));
    placeThumb();
    setHint();
    measure();
    x = slotX(idxOf(S.look));
    place();
    // The frames change shape, not jump; the picture in front dips out as
    // they go and the new one settles in (shapeIn).
    if (canMove()) {
      shapeAt = performance.now();
      for (const l of front().frame.querySelectorAll('.shr-lay')) l.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
      for (const it of items) it.el.animate([{ width: `${from.w}px`, height: `${from.h}px` }, { width: `${fw}px`, height: `${fh}px` }], { duration: 460, easing: OUT });
      track.animate([{ transform: `translate3d(${(stageW / 2 - from.w / 2 - idxOf(S.look) * (from.w + GAP)).toFixed(1)}px, 0, 0)` }, { transform: track.style.transform }], { duration: 460, easing: OUT });
    }
    await restyle('shape');
  };
  const setTheme = async () => {
    if (!D) return;
    S.theme = S.theme === 'dark' ? 'light' : 'dark';
    vibrate(8);
    db.setSetting(KEYS.theme, S.theme);
    const btn = $('.shr-theme');
    btn.classList.toggle('dark', S.theme === 'dark');
    btn.setAttribute('aria-pressed', String(S.theme === 'dark'));
    await restyle('reveal');
  };

  // ---------- sharing ----------
  let goTimer = 0, sharing = false;
  const goState = (state, label) => {
    clearTimeout(goTimer);
    go.classList.toggle('busy', state === 'busy');
    go.classList.toggle('done', state === 'done');
    go.querySelector('.shr-go-t').textContent = label ?? (shareable ? 'Share picture' : 'Save picture');
    if (state === 'done') goTimer = setTimeout(() => goState('idle'), 2200);
  };
  const doShare = async (ev) => {
    if (sharing || !D) return;
    sharing = true;
    // The green comes from where the button was tapped (its middle, from a key).
    const box = go.getBoundingClientRect();
    const tap = ev?.detail > 0 && ev.clientX ? [ev.clientX - box.left, ev.clientY - box.top] : [box.width / 2, box.height / 2];
    go.style.setProperty('--tx', `${tap[0].toFixed(0)}px`);
    go.style.setProperty('--ty', `${tap[1].toFixed(0)}px`);
    try {
      build?.skip();
      const e = entry(S.look);
      if (!e.file) {
        goState('busy', 'Getting it ready');
        try { await jpeg(e); } catch { goState('idle'); toast("The picture couldn't be made."); return; }
      }
      goState('busy', shareable ? 'Opening' : 'Saving');
      const res = await sharePicture(e.file);
      if (closed) return;
      if (res === 'shared' || res === 'saved') { goState('done', res === 'shared' ? 'Shared' : 'Saved'); vibrate([10, 60, 14]); }
      else if (res === 'again') { goState('idle'); toast('Tap Share again to send it'); }
      else if (res === 'failed') { goState('idle'); toast("It couldn't be shared. Press and hold the picture to save it."); }
      else goState('idle');
    } finally { sharing = false; }
  };

  // ---------- touch ----------
  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || !D) return;
    cancelAnimationFrame(springRaf);
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, from: x, moved: false, pts: [[e.timeStamp, e.clientX]], item: e.target.closest('.shr-item') };
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x0;
    if (!drag.moved && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(e.clientY - drag.y0)) {
      drag.moved = true;
      try { stage.setPointerCapture(e.pointerId); } catch { /* fine */ }
    }
    if (!drag.moved) return;
    let nx = drag.from + dx;
    const lo = slotX(LOOKS.length - 1), hi = slotX(0);
    if (nx > hi) nx = hi + (nx - hi) * 0.32;
    if (nx < lo) nx = lo + (nx - lo) * 0.32;
    x = nx;
    place();
    drag.pts.push([e.timeStamp, e.clientX]);
    if (drag.pts.length > 6) drag.pts.shift();
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const g = drag;
    drag = null;
    if (!g.moved) {
      // A tap: on the picture in front, finish its build; on the other, bring it round.
      const i = g.item ? items.findIndex((it) => it.el === g.item) : -1;
      if (i >= 0 && LOOKS[i][0] !== S.look) setLook(LOOKS[i][0]);
      else if (build?.playing) build.skip();
      else springTo(idxOf(S.look));
      return;
    }
    const [t0, x0] = g.pts[0], [t1, x1] = g.pts.at(-1);
    const v = t1 > t0 ? (x1 - x0) / (t1 - t0) : 0; // px per ms
    const pos = (slotX(0) - (x + v * 160)) / (fw + GAP);
    const i = Math.max(0, Math.min(LOOKS.length - 1, Math.round(pos)));
    setLook(LOOKS[i][0], { v0: v * 1000 });
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);

  d.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'close') close();
    else if (a === 'share') doShare(e);
    else if (a === 'theme') setTheme();
    const lk = e.target.closest('.shr-look');
    if (lk) setLook(lk.dataset.look);
    const fm = e.target.closest('[data-format]');
    if (fm) setFormat(fm.dataset.format);
  });
  d.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const i = Math.max(0, Math.min(LOOKS.length - 1, idxOf(S.look) + (e.key === 'ArrowRight' ? 1 : -1)));
      setLook(LOOKS[i][0]);
    }
  });

  // ---------- the round ----------
  try {
    D ??= await shareInput(roundId);
  } catch { D = null; }
  if (!D) {
    toast("That round couldn't be drawn.");
    close();
    return whenClosed;
  }
  if (!closed) {
    // A moment for the frame to arrive before the picture builds in it.
    if (canMove()) await new Promise((r) => setTimeout(r, 260));
    if (!closed) present(front());
  }
  return whenClosed;
}
