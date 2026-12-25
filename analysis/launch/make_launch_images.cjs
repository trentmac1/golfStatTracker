// Draws the iPhone launch images (webapp/launch/*.png) from the app's own
// launch screen, so the Home Screen app goes from the picture iOS shows to the
// page without a jump. Run it again after changing the launch screen
// (index.html #launch, the .launch rules in css/app.css):
//
//   node analysis/launch/make_launch_images.cjs
//
// Needs Playwright with Chromium (the Claude sandbox has both). The sizes come
// from the apple-touch-startup-image links in webapp/index.html: one picture
// per link in each theme (Light as light-WxH.png, Dark as dark-WxH.png), drawn
// at the phone's size in points and its pixel ratio, the flag at rest.

const fs = require('fs');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const { chromium } = require('playwright');

const WEBAPP = path.resolve(__dirname, '../../webapp');
const OUT = path.join(WEBAPP, 'launch');
const THEMES = { light: 'golf', dark: 'dark' };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

// [{ file, w, h, dpr }] from the links in index.html.
function sizes(html) {
  const out = [];
  for (const m of html.matchAll(/<link rel="apple-touch-startup-image" href="launch\/light-(\d+)x(\d+)\.png" media="([^"]+)">/g)) {
    const [, pw, ph, media] = m;
    const w = +/device-width: (\d+)px/.exec(media)[1];
    const h = +/device-height: (\d+)px/.exec(media)[1];
    const dpr = +/-webkit-device-pixel-ratio: (\d+)/.exec(media)[1];
    if (w * dpr !== +pw || h * dpr !== +ph) throw new Error(`launch/light-${pw}x${ph}.png doesn't match its media (${media})`);
    out.push({ file: `${pw}x${ph}`, w, h, dpr });
  }
  return out;
}

function serve() {
  const server = http.createServer((req, res) => {
    const p = path.join(WEBAPP, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(WEBAPP) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)] ?? 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// A screenshot of the page with some extra CSS for the moment.
async function shot(page, css, clear = false) {
  const tag = await page.addStyleTag({ content: css });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const png = await page.screenshot({ omitBackground: clear });
  await tag.evaluate((el) => el.remove());
  return png;
}

// Chromium dithers gradients (each pixel a level up or down at random),
// which is invisible but leaves a PNG of the plain background at 2 MB. So
// the background is smoothed (a box blur, wider than the dither and far
// narrower than the gradient's slope), then the mark is laid back on it with
// its own edges: the same picture, at a tenth of the size.
async function compose(page, ground, mark) {
  const out = await page.evaluate(async ({ ground, mark }) => {
    const load = async (s) => createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
    const [g, m] = await Promise.all([load(ground), load(mark)]);
    const W = g.width, H = g.height, R = 8;
    const c = new OffscreenCanvas(W, H);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(g, 0, 0);
    const img = x.getImageData(0, 0, W, H);
    const d = img.data;
    const tmp = new Float32Array(W * H * 3);
    // Rows, then columns: a running mean over 2R+1 pixels, edges held.
    for (let y = 0; y < H; y++) {
      for (let ch = 0; ch < 3; ch++) {
        let s = 0;
        for (let k = -R; k <= R; k++) s += d[(y * W + Math.min(W - 1, Math.max(0, k))) * 4 + ch];
        for (let i = 0; i < W; i++) {
          tmp[(y * W + i) * 3 + ch] = s / (2 * R + 1);
          s += d[(y * W + Math.min(W - 1, i + R + 1)) * 4 + ch] - d[(y * W + Math.max(0, i - R)) * 4 + ch];
        }
      }
    }
    for (let i = 0; i < W; i++) {
      for (let ch = 0; ch < 3; ch++) {
        let s = 0;
        for (let k = -R; k <= R; k++) s += tmp[(Math.min(H - 1, Math.max(0, k)) * W + i) * 3 + ch];
        for (let y = 0; y < H; y++) {
          d[(y * W + i) * 4 + ch] = Math.round(s / (2 * R + 1));
          s += tmp[(Math.min(H - 1, y + R + 1) * W + i) * 3 + ch] - tmp[(Math.max(0, y - R) * W + i) * 3 + ch];
        }
      }
    }
    x.putImageData(img, 0, 0);
    x.drawImage(m, 0, 0);
    // Back as plain RGB (the canvas's own PNG keeps an alpha channel and
    // compresses lightly): png() below packs it.
    const px = x.getImageData(0, 0, W, H).data;
    const rgb = new Uint8Array(W * H * 3);
    for (let i = 0, j = 0; i < px.length; i += 4, j += 3) { rgb[j] = px[i]; rgb[j + 1] = px[i + 1]; rgb[j + 2] = px[i + 2]; }
    let bin = '';
    for (let i = 0; i < rgb.length; i += 0x8000) bin += String.fromCharCode(...rgb.subarray(i, i + 0x8000));
    return { b64: btoa(bin), W, H };
  }, { ground: ground.toString('base64'), mark: mark.toString('base64') });
  return png(Buffer.from(out.b64, 'base64'), out.W, out.H);
}

// An RGB PNG, each row with the filter that suits it best, deflated hard.
function png(rgb, w, h) {
  const stride = w * 3;
  const raw = Buffer.alloc((stride + 1) * h);
  const zero = Buffer.alloc(stride);
  const row = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const cur = rgb.subarray(y * stride, (y + 1) * stride);
    const up = y ? rgb.subarray((y - 1) * stride, y * stride) : zero;
    let bestCost = Infinity;
    for (let f = 0; f < 5; f++) {
      let cost = 0;
      for (let i = 0; i < stride; i++) {
        const a = i >= 3 ? cur[i - 3] : 0, b = up[i], c = i >= 3 ? up[i - 3] : 0;
        let pred = 0;
        if (f === 1) pred = a;
        else if (f === 2) pred = b;
        else if (f === 3) pred = (a + b) >> 1;
        else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        const v = (cur[i] - pred) & 255;
        row[i] = v;
        cost += v < 128 ? v : 256 - v;
      }
      if (cost < bestCost) { bestCost = cost; raw[y * (stride + 1)] = f; row.copy(raw, y * (stride + 1) + 1); }
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9, memLevel: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

(async () => {
  const list = sizes(fs.readFileSync(path.join(WEBAPP, 'index.html'), 'utf8'));
  if (!list.length) throw new Error('no apple-touch-startup-image links in index.html');
  fs.mkdirSync(OUT, { recursive: true });
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const tool = await browser.newPage();
  try {
    for (const [name, theme] of Object.entries(THEMES)) {
      for (const { file, w, h, dpr } of list) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
        await ctx.addInitScript((t) => { try { localStorage.setItem('golfTheme', t); } catch { /* none */ } }, theme);
        // The app itself would clear the launch screen: leave it out.
        await ctx.route('**/js/app.js', (r) => r.abort());
        const page = await ctx.newPage();
        await page.goto(`${base}/index.html`);
        // The first frame iOS hands over to: the flag at rest, nothing fading.
        await page.addStyleTag({ content: '.launch, .launch * { animation: none !important; transition: none !important; }' });
        // Two shots: the background alone, and the flag and name alone on
        // nothing (with their soft edges), put together below.
        const ground = await shot(page, '.ls-mark, .ls-word { visibility: hidden !important; }');
        const mark = await shot(page, 'html, body, .launch { background: none !important; } body > :not(.launch) { display: none !important; }', true);
        const target = path.join(OUT, `${name}-${file}.png`);
        fs.writeFileSync(target, await compose(tool, ground, mark));
        console.log(`${path.relative(WEBAPP, target)}  ${w}x${h} pt @${dpr}x  ${(fs.statSync(target).size / 1024).toFixed(0)} KB`);
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
