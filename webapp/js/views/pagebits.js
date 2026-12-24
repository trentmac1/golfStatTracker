// Small pieces the Backup, Tracker and Training data screens share (0.26.0):
// a title in letters (they rise one by one), counts in words, "today, 9:14 am",
// and the line icons on their glass cards.
import { esc } from '../ui.js';

export const letters = (t) => `<span class="sr-only">${esc(t)}</span><span class="ltrs" aria-hidden="true">${String(t).split(/(\s+)/).map((w) => (/^\s+$/.test(w) ? ' '
  : `<span class="wd">${[...w].map((c) => `<span class="ltr">${esc(c)}</span>`).join('')}</span>`)).join('')}</span>`;

export const plural = (n, w, many = `${w}s`) => `${Number(n).toLocaleString('en-AU')} ${n === 1 ? w : many}`;

// When something happened, as people say it: "today, 9:14 am", "yesterday,
// 6:02 pm", "Sat 20 Dec", with the year only when it isn't this year's.
export function whenText(iso, now = new Date()) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });
  const day = (x) => x.toDateString();
  if (day(d) === day(now)) return `today, ${time}`;
  if (day(d) === day(new Date(now.getTime() - 864e5))) return `yesterday, ${time}`;
  return d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}

const svgIc = (d) => `<svg class="ic" viewBox="0 0 20 20" aria-hidden="true">${d}</svg>`;
export const ICON = {
  up: svgIc('<path d="M10 14V3.6M5.6 8 10 3.6 14.4 8"/><path d="M3.6 12.4v2.8a1.8 1.8 0 0 0 1.8 1.8h9.2a1.8 1.8 0 0 0 1.8-1.8v-2.8"/>'),
  down: svgIc('<path d="M10 3.6V14M5.6 9.6 10 14l4.4-4.4"/><path d="M3.6 12.4v2.8a1.8 1.8 0 0 0 1.8 1.8h9.2a1.8 1.8 0 0 0 1.8-1.8v-2.8"/>'),
  table: svgIc('<rect x="3" y="3.6" width="14" height="12.8" rx="2"/><path d="M3 8h14M3 12.2h14M8 8v8.4"/>'),
  check: svgIc('<path d="M4.6 10.4 8.3 14l7.1-7.6"/>'),
  lock: svgIc('<rect x="4.4" y="9" width="11.2" height="8" rx="2"/><path d="M6.8 9V6.8a3.2 3.2 0 0 1 6.4 0V9"/>'),
  home: svgIc('<path d="M3.4 9.4 10 3.8l6.6 5.6"/><path d="M5.4 8v8.2h9.2V8"/>'),
  device: svgIc('<rect x="2.6" y="5" width="14.8" height="10" rx="3.4"/><rect x="5" y="7.4" width="4.4" height="5.2" rx="1"/><rect x="10.8" y="7.2" width="4.4" height="5.6" rx="1"/>'),
  wave: svgIc('<path d="M2.4 10h2.2l1.6-4 2.4 9 2.4-11 2.2 8 1.4-2h3.4"/>'),
  share: svgIc('<circle cx="10" cy="4.6" r="2"/><circle cx="4.4" cy="15" r="2"/><circle cx="15.6" cy="15" r="2"/><path d="M9 6.4 5.4 13.2M11 6.4l3.6 6.8M6.4 15h7.2"/>'),
  key: svgIc('<circle cx="6.6" cy="10" r="3.4"/><path d="M10 10h7.2M14.2 10v3M16.8 10v2.2"/>'),
  claude: svgIc('<path d="M4 5.6h12v8.2H9.4L6 16.6v-2.8H4z"/><path d="M7.2 9.6h5.6"/>'),
  pin: svgIc('<path d="M10 17.4s5.4-5 5.4-9.2a5.4 5.4 0 0 0-10.8 0c0 4.2 5.4 9.2 5.4 9.2z"/><circle cx="10" cy="8.2" r="1.9"/>'),
  chip: svgIc('<rect x="5" y="5" width="10" height="10" rx="1.8"/><path d="M8 2.6V5M12 2.6V5M8 15v2.4M12 15v2.4M2.6 8H5M2.6 12H5M15 8h2.4M15 12h2.4"/>'),
  bolt: svgIc('<path d="M11 2.6 4.8 11h4.6L8.8 17.4 15.2 9h-4.6z"/>'),
  light: svgIc('<circle cx="10" cy="10" r="3"/><path d="M10 2.4v2M10 15.6v2M2.4 10h2M15.6 10h2M4.6 4.6 6 6M14 14l1.4 1.4M4.6 15.4 6 14M14 6l1.4-1.4"/>'),
  moon: svgIc('<path d="M15.6 12.4A6.4 6.4 0 0 1 7.6 4.4a6.4 6.4 0 1 0 8 8z"/>'),
  unplug: svgIc('<path d="M7 3v4M13 3v4M5.4 7h9.2v2.6a4.6 4.6 0 0 1-9.2 0z"/><path d="M10 14.2v3.2"/>'),
  sync: svgIc('<path d="M15.6 8.4A5.8 5.8 0 0 0 5 6.4M4.4 11.6A5.8 5.8 0 0 0 15 13.6"/><path d="M4.6 3.4v3.2h3.2M15.4 16.6v-3.2h-3.2"/>'),
  erase: svgIc('<path d="M4 6h12M8 6V4.2h4V6M5.6 6l.8 10.2h7.2L14.4 6"/>'),
  flag: svgIc('<path d="M5.4 17.4V3"/><path d="M5.4 3.6h9l-2.4 3.2 2.4 3.2h-9"/>'),
  putt: svgIc('<ellipse cx="10" cy="16" rx="7.2" ry="2"/><path d="M8 16V3.4l6.6 2.6L8 8.6"/><circle cx="13.6" cy="15.2" r=".9"/>'),
  range: svgIc('<path d="M8.4 17.4h3.2M10 17.4v-3.6"/><circle cx="10" cy="11.6" r="2.2"/><path d="M12.4 9.6C13.8 6.6 15.6 4.6 17.6 3.8" stroke-dasharray="1.4 2.2"/>'),
  stop: svgIc('<rect x="5.4" y="5.4" width="9.2" height="9.2" rx="1.6"/>'),
  play: svgIc('<path d="M6.6 4.4v11.2l9-5.6z"/>'),
  spark: svgIc('<path d="M10 2.8 11.6 8.4 17.2 10l-5.6 1.6L10 17.2l-1.6-5.6L2.8 10l5.6-1.6z"/>'),
};
export const chev = '<i class="chev" aria-hidden="true"></i>';
