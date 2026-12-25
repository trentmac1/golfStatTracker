// The round's finish (0.29.0): what Finish round opens. The round's paper
// scorecard is filled in, totalled, signed in the player's own hand and
// stamped by the club (finishfx.js), over the round's day; under it, how the
// round went against your average; then any personal bests on an honour
// board, and what to practise, with a drill, over the Stats page's scene for
// that part of the game. Opened again later (Round summary on the
// scorecard), the card is already signed and stamped; a tap on it plays the
// whole thing again.
import * as db from '../db.js';
import { deriveRound } from '../stats.js';
import { esc, sheet, toast } from '../ui.js';
import { seasonOf, courseLat, SEASON_NAMES } from '../roundlist.js';
import { reducedMotion } from '../motion.js';
import { personalBests, verdict as roundVerdict } from '../bests.js';
import { practicePlan } from '../practice.js';
import { SIG_KEY, PAD, validSignature, packSignature, signaturePad } from '../signature.js';
import { takeFresh } from '../roundend.js';
import { letters, chev, ICON } from './pagebits.js';
import { bloom } from './roundsart.js';
import { C, cardLayout, cardHtml, stampHtml, pencilHtml, medalHtml, sigPaths, seedOf, finishStageHtml, FINISH_SCENES, MEDAL_ICONS, PRACTICE_SCENE } from './finishart.js';
import { mountCeremony, mountFinishFx, finishOpening, riseVerdict } from '../finishfx.js';

const pct = (v, of) => `${((v / of) * 100).toFixed(3)}%`;
const signedOne = (v) => { const t = Math.abs(v).toFixed(1); return t === '0.0' ? '0.0' : `${v > 0 ? '+' : '−'}${t}`; };
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five'];

// How long the round took, from its start to Finish: "4 h 12 min" (none
// for rounds typed in afterwards, or times that make no sense).
export function roundLength(round) {
  const a = Date.parse(round?.date), b = Date.parse(round?.finishedAt);
  if (!Number.isFinite(a) || !Number.isFinite(b) || round.entered) return '';
  const min = Math.round((b - a) / 60000);
  if (min < 30 || min > 10 * 60) return '';
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
}

// Under the card: how the round went against your average, and a few counts.
function verdictHtml(r, v, firstRound) {
  const vk = v?.kind ?? (firstRound ? 'first' : null);
  const text = v?.text ?? (firstRound ? 'Your first round in the app' : '');
  const icon = { best: MEDAL_ICONS.trophy, better: '<svg class="fin-mic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg>', worse: '<svg class="fin-mic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>', same: '<svg class="fin-mic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9.5h14M5 14.5h14"/></svg>', first: MEDAL_ICONS.flag }[vk] ?? '';
  const mini = [
    r.puttHoles ? [String(r.putts), 'Putts'] : null,
    r.fairwayChances ? [`${r.fairwaysHit}/${r.fairwayChances}`, 'Fairways'] : null,
    r.girChances ? [`${r.gir}/${r.girChances}`, 'Greens'] : null,
    r.holesPlayed ? [String(r.penalties), r.penalties === 1 ? 'Penalty' : 'Penalties'] : null,
  ].filter(Boolean);
  if (!text && !mini.length) return '';
  return `<div class="fin-verdict fin-hold" data-fx-id="verdict">
    ${text ? `<p class="fin-vline ${vk ?? ''}"><span class="fin-vic" aria-hidden="true">${icon}</span><span>${esc(text)}</span></p>` : ''}
    ${mini.length ? `<div class="fin-mini">${mini.map(([b, l]) => `<span><b>${esc(b)}</b>${esc(l)}</span>`).join('')}</div>` : ''}
  </div>`;
}

// What to practise: where the shots went (four bars from a middle line),
// what it says in words, and the one thing to practise, with a drill.
function practiceHtml(plan) {
  const tag = plan.mode === 'usual' ? `Against your last ${plan.rounds} rounds`
    : plan.mode === 'tour' ? 'Against a tour pro, for now'
      : 'Against your average';
  const shown = plan.bars.filter((b) => b.v != null);
  const max = Math.max(2, ...shown.map((b) => Math.abs(b.v)));
  const bars = shown.length ? `<div class="fin-where" data-fx-id="where">
      <h3 class="fin-cap">Where the shots went</h3>
      <div class="fin-rows">${plan.bars.map((b) => {
        const v = b.v, w = v == null ? 0 : Math.min(50, (Math.abs(v) / max) * 50);
        const cls = v == null ? 'none' : v >= 0.05 ? 'up' : v <= -0.05 ? 'down' : 'flat';
        return `<div class="fin-row ${cls}"><span class="fin-rl">${esc(b.label)}</span><span class="fin-bar"><i style="--w:${w.toFixed(1)}%"></i></span><b class="fin-sgv">${v == null ? '–' : signedOne(v)}</b></div>`;
      }).join('')}</div>
      <p class="fin-key">Shots ${plan.mode === 'tour' ? 'gained or lost against a tour pro' : 'gained or lost against your usual game'}, from the shots you marked and the putt tray.</p>
    </div>` : '';
  const lines = plan.lines.length ? `<ul class="fin-lines">${plan.lines.map((l) => `<li class="fin-line fin-l-${l.kind}"><i aria-hidden="true"></i><span>${esc(l.text)}</span></li>`).join('')}</ul>` : '';
  const f = plan.focus;
  const kind = f ? PRACTICE_SCENE[f.k] ?? 'putting' : null;
  const ic = { tee: MEDAL_ICONS.drive, approach: MEDAL_ICONS.flag, short: MEDAL_ICONS.holeout, putting: MEDAL_ICONS.putter }[kind] ?? MEDAL_ICONS.flag;
  const drill = f ? `<div class="fin-drill" data-fx-id="drill">
      <span class="fin-drill-ic" aria-hidden="true">${ic}</span>
      <p class="fin-cap">Practise next</p>
      <h3 class="fin-drill-h">${esc(f.label)}</h3>
      <p class="fin-drill-n">${esc(f.drill.name)}</p>
      <p class="fin-drill-t">${esc(f.drill.text)}</p>
      <p class="fin-basis">${esc(f.basis)}</p>
    </div>` : '';
  return { tag, html: `${bars}${lines}${drill}` };
}

// Signing: a pad in a sheet. Resolves the signature saved, 'later' for Not
// now, or null when closed.
function signSheet({ again = false } = {}) {
  return new Promise((resolve) => {
    let answer = null;
    sheet(`<h2 class="sheet-title">${again ? 'Sign again' : 'Sign your card'}</h2>
      <p class="sheet-msg sig-msg">Sign with your finger. The pencil signs every round's card with it, the way you signed.</p>
      <div class="sig-pad"><canvas class="sig-canvas" aria-label="Signature pad"></canvas><i class="sig-line" aria-hidden="true"></i><span class="sig-x" aria-hidden="true">×</span><span class="sig-hint" aria-hidden="true">Sign here</span></div>
      <div class="sheet-row"><button class="btn ghost" type="button" data-a="clear" disabled>Clear</button><button class="btn primary" type="button" data-a="save" disabled>Save signature</button></div>
      ${again ? '' : '<button class="sig-later" type="button" data-a="later">Not now</button>'}`,
    (d, close) => {
      const pad = signaturePad(d.querySelector('.sig-canvas'), {
        onChange(empty) {
          d.querySelector('[data-a="save"]').disabled = empty;
          d.querySelector('[data-a="clear"]').disabled = empty;
          d.querySelector('.sig-pad').classList.toggle('inked', !empty);
        },
      });
      d.addEventListener('click', (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (a === 'clear') pad.clear();
        else if (a === 'save') { answer = packSignature(pad.strokes(), PAD.w, PAD.h); close(); }
        else if (a === 'later') { answer = 'later'; close(); }
      });
      d.addEventListener('close', () => { pad.destroy(); resolve(answer); });
    });
  });
}

export async function finishView(root, { roundId }) {
  const round = await db.get('rounds', roundId);
  if (!round) { root.innerHTML = `<p class="empty">That round isn't on this phone.</p>`; return {}; }
  if (round.status !== 'done') { location.replace(`#/round/${roundId}/card`); return {}; }
  const course = await db.get('courses', round.courseId);
  if (!course) { root.innerHTML = `<p class="empty">That round's course isn't on this phone.</p>`; return {}; }
  const r = deriveRound(course, round, await db.shotsForRound(roundId));
  const item = { round, r, course };

  // The rounds before this one (bests and your usual game count only those).
  const [rounds, courses] = await Promise.all([db.all('rounds'), db.all('courses')]);
  const byId = new Map(courses.map((c) => [c.id, c]));
  const others = [];
  for (const rd of rounds) {
    if (rd.id === roundId || !(String(rd.date) < String(round.date))) continue;
    const c = byId.get(rd.courseId);
    if (!c) continue;
    others.push({ round: rd, r: deriveRound(c, rd, await db.shotsForRound(rd.id)), course: c });
  }
  const bests = personalBests(item, others);
  const verdict = roundVerdict(item, others, bests);
  const plan = practicePlan(item, others);
  const practice = plan.mode !== 'none' && (plan.lines.length || plan.focus);
  const saved = await db.getSetting(SIG_KEY, null);
  let sig = validSignature(saved) ? saved : null;
  const fresh = takeFresh(roundId);

  const L = cardLayout(r);
  const seed = seedOf(round.id);
  const season = seasonOf(round.date, courseLat(course));
  const d = new Date(round.date);
  const day = Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const played = r.holesPlayed, n = r.holes.length;
  const sub = [played === n ? `${n} holes` : `${played} of ${n} holes`, round.tee?.name ? `${round.tee.name} tees` : '', roundLength(round)].filter(Boolean).join(' · ');
  const best = bests.some((b) => ['milestone', 'par', 'best'].includes(b.kind));
  const tp = r.toPar;
  const said = played
    ? `Your card: ${r.score}, ${tp === 0 ? 'level par' : `${Math.abs(tp)} ${tp < 0 ? 'under' : 'over'} par`}${L.one ? '' : `; ${L.blocks.filter((b) => b.any).map((b) => `${b.label === 'OUT' ? 'out' : b.label === 'IN' ? 'in' : 'next nine'} ${b.score}`).join(', ')}`}. Signed and stamped.`
    : 'Your card, with no holes finished.';
  const pr = practice ? practiceHtml(plan) : null;
  const actions = `<div class="btn-col fin-actions">
      <a class="btn primary" href="#/rounds">Done</a>
      <button class="btn ghost fin-shr" type="button" data-a="share">${ICON.up}Share a picture</button>
      <a class="btn ghost" href="#/round/${esc(roundId)}/card">See the scorecard</a>
      <button class="btn ghost" type="button" data-a="sign">${sig ? 'Sign again' : 'Sign your card'}</button>
    </div>`;
  const sb = L.sigBox;
  root.innerHTML = `<div class="fx-stage" aria-hidden="true">${finishStageHtml({ season, round, bests, club: course.name, practice: practice ? plan.focus?.k ?? 'p4' : null })}</div><div class="fx-cap" aria-hidden="true"></div>
    <section class="page fin-page">
      <div class="fin-grp" data-grp="day">
        <header class="fin-head">
          <div class="fin-top">
            <a class="pr-back fin-back" href="#/round/${esc(roundId)}/card">${chev}Scorecard</a>
            <span class="fin-tr"><button class="fin-share" type="button" data-a="share" aria-label="Share a picture of this round">${ICON.up}</button><a class="fin-done" href="#/rounds">Done</a></span>
          </div>
          <p class="fin-kicker"><i class="sdot s-${season}" aria-hidden="true"></i><span>${esc(course.name)}</span><span class="fin-when"> · ${esc(day)}</span></p>
          <h1 class="fin-title">${letters('Round complete')}</h1>
          <p class="fin-sub">${esc(sub)}<span class="sr-only"> · ${esc(SEASON_NAMES[season] ?? season)}</span></p>
        </header>
        <div class="fin-stage" data-fx-mark="card">
          <div class="fin-card" style="aspect-ratio:${C.W} / ${L.H}">
            ${cardHtml({ L, course, round, r, sig, when: `${n} HOLES` })}
            ${stampHtml(L, { club: course.name, date: round.date, best, seed })}
            <button class="fin-sign" type="button" data-a="sign" style="left:${pct(sb.x - 6, C.W)};top:${pct(sb.y - 2, L.H)};width:${pct(sb.w + 12, C.W)};height:${pct(sb.h + 8, L.H)}" hidden><span>Sign your card</span></button>
          </div>
          ${pencilHtml()}
        </div>
        <p class="sr-only">${esc(said)}</p>
        ${verdictHtml(r, verdict, !others.length)}
        ${!bests.length && !practice ? actions : ''}
      </div>
      ${bests.length ? `<div class="fin-grp" data-grp="bests">
        <div class="grp-hero fin-sec">
          <h2 class="grp-title">${letters(bests.length === 1 ? 'Personal best' : 'Personal bests')}</h2>
          <p class="grp-tag">${WORDS[bests.length] ?? bests.length} from this round</p>
        </div>
        <ol class="fin-bests">${bests.map(medalHtml).join('')}</ol>
        ${!practice ? actions : ''}
      </div>` : ''}
      ${practice ? `<div class="fin-grp" data-grp="practice">
        <div class="grp-hero fin-sec">
          <h2 class="grp-title">${letters('What to practise')}</h2>
          <p class="grp-tag">${esc(pr.tag)}</p>
        </div>
        ${pr.html}
        ${actions}
      </div>` : ''}
    </section>`;

  document.body.classList.add('fx-body');
  const stage = root.querySelector('.fx-stage');
  const fx = mountFinishFx(root, { scenes: FINISH_SCENES });
  const page = root.querySelector('.fin-page');
  finishOpening(page);
  const bloomTimer = setTimeout(() => bloom(stage), reducedMotion() ? 0 : 650);
  const signBtn = root.querySelector('.fin-sign');
  const verdictEl = root.querySelector('.fin-verdict');
  const cer = mountCeremony(root.querySelector('.fin-stage'), {
    L, sig, best, mode: fresh ? 'fresh' : 'again',
    onWait(on) { signBtn.hidden = !on; },
    onEnd() { riseVerdict(verdictEl, fresh ? 0 : 280); fx.refresh(); },
  });

  // Sign (or sign again): the pad, then the pencil writes it on the card.
  let signing = false;
  const sign = async () => {
    if (signing) return;
    signing = true;
    try {
      const again = !!sig;
      const got = await signSheet({ again });
      if (got && got !== 'later') {
        sig = got;
        await db.setSetting(SIG_KEY, got);
        cer.sign(got, sigPaths(L, got));
        root.querySelectorAll('.fin-actions [data-a="sign"]').forEach((b) => { b.textContent = 'Sign again'; });
        if (again) toast('Signature saved');
      } else if (got === 'later' || !sig) cer.decline();
    } finally { signing = false; }
  };

  const onClick = (e) => {
    if (e.target.closest('[data-a="sign"]')) { e.preventDefault(); sign(); return; }
    // The round as a picture for Messages or Instagram (views/sharesheet.js).
    if (e.target.closest('[data-a="share"]')) { e.preventDefault(); import('./sharesheet.js').then((m) => m.openShareSheet(roundId)); return; }
    // A tap on the card: skip to the end while it plays; sign it while the
    // pencil waits; play it all again once it's over.
    if (e.target.closest('.fin-stage')) {
      if (cer.state === 'playing') cer.skip();
      else if (cer.state === 'waiting') sign();
      else if (cer.state === 'done') cer.replay();
    }
  };
  root.addEventListener('click', onClick);

  return {
    destroy() {
      clearTimeout(bloomTimer);
      root.removeEventListener('click', onClick);
      cer.destroy();
      fx.destroy();
      document.body.classList.remove('fx-body');
    },
  };
}
