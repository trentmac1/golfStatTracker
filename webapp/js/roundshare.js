// The round's share picture (0.30.0): turning the picture's SVG into the
// JPEG that's shared (quality 0.95: a PNG of a picture this busy is 1.7 to
// 2.4 MB, slow to send), and sharing it. The drawings are views/shareart.js; the
// share sheet is views/sharesheet.js.
//
// The SVG is self-contained (no fonts, no pictures, nothing from the page),
// so it can be drawn onto a canvas as an image the moment it has decoded:
// Safari's habit of drawing an SVG before what's inside it has loaded
// (WebKit bugs 39059 and 219770) has nothing to catch. In case a browser
// still hands back an empty drawing, it's checked and drawn again.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// An SVG string as an <img> that has decoded. Resolves { img, url }; revoke
// the url when done with it.
export async function svgImage(svg) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  const img = new Image();
  img.decoding = 'async';
  try {
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error("The picture couldn't be drawn."));
      img.src = url;
    });
    try { await img.decode?.(); } catch { /* loaded is enough */ }
  } catch (e) { URL.revokeObjectURL(url); throw e; }
  return { img, url };
}

// Whether a canvas came out blank (the picture is opaque everywhere, so a
// transparent corner or middle means nothing was drawn).
function blank(ctx, w, h) {
  try {
    const pts = [[4, 4], [w - 5, 4], [w >> 1, h >> 1], [4, h - 5], [w - 5, h - 5]];
    return pts.every(([x, y]) => ctx.getImageData(x, y, 1, 1).data[3] === 0);
  } catch { return false; }
}

// The picture as a PNG or JPEG Blob, w × h pixels.
export async function svgToBlob(svg, w, h, { type = 'image/png', quality = 0.92 } = {}) {
  const { img, url } = await svgImage(svg);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  try {
    const ctx = canvas.getContext('2d');
    for (let i = 0; i < 4; i++) {
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      if (!blank(ctx, w, h)) break;
      await wait(80 + i * 120);
    }
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, quality));
    if (!blob) throw new Error("The picture couldn't be saved.");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
    // iPhones cap the memory all canvases share: hand this one back now.
    canvas.width = 0;
    canvas.height = 0;
  }
}

// The picture's file name: the course and the day, e.g.
// "Ashgrove-Golf-Club-2026-12-20.png".
export function pictureName(club, date, ext = 'png') {
  const d = String(date ?? '').slice(0, 10);
  const name = String(club ?? 'Round').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'Round';
  return `${name}${/^\d{4}-\d\d-\d\d$/.test(d) ? `-${d}` : ''}.${ext}`;
}

// Whether this browser can hand a picture to the phone's share sheet.
export function canSharePicture(file) {
  try { return !!navigator.canShare?.({ files: [file] }); } catch { return false; }
}

// Share the picture (Messages, Instagram, Save Image…), or download it where
// there's no share sheet. Resolves:
//   'shared'     handed to the share sheet and sent or saved
//   'cancelled'  the share sheet was closed
//   'again'      the browser wants a fresh tap
//   'saved'      downloaded (no share sheet here)
//   'failed'     the share sheet refused it
export async function sharePicture(file) {
  if (canSharePicture(file)) {
    // The file only: a title or text goes along as a second item, which
    // some apps (Instagram, Save Image) take badly.
    try { await navigator.share({ files: [file] }); return 'shared'; }
    catch (e) { return e?.name === 'AbortError' ? 'cancelled' : e?.name === 'NotAllowedError' ? 'again' : 'failed'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  return 'saved';
}
