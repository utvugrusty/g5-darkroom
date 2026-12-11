// What a developed frame becomes on its way out: turned, cropped, dated, and put on
// paper or on G5's own film strip.

export const CROPS = { orig: null, '3:2': 3 / 2, '4:5': 5 / 4, '1:1': 1, '9:16': 16 / 9 };

// turn and crop; a ratio follows the frame's own way round (a tall frame cropped 4:5 is 4 wide, 5 tall)
export function shape(src, rot = 0, crop = 'orig') {
  const turn = ((rot % 360) + 360) % 360;
  const sw = src.width, sh = src.height;
  const w = turn % 180 ? sh : sw, h = turn % 180 ? sw : sh;
  let cw = w, ch = h;
  const r = CROPS[crop];
  if (r) {
    const want = w >= h ? r : 1 / r;
    if (w / h > want) cw = Math.round(h * want); else ch = Math.round(w / want);
  }
  const c = new OffscreenCanvas(cw, ch);
  const g = c.getContext('2d');
  g.translate(cw / 2, ch / 2);
  g.rotate((turn * Math.PI) / 180);
  g.drawImage(src, -sw / 2, -sh / 2);
  return c;
}

// ---- date stamp: orange seven-segment digits in the corner, like an old point-and-shoot back
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', "'": 'q' };
export function dateText(d) {
  const t = new Date(d);
  return `'${String(t.getFullYear()).slice(2)} ${t.getMonth() + 1} ${String(t.getDate()).padStart(2, ' ')}`;
}
export function stamp(canvas, when) {
  if (!when) return canvas;
  const g = canvas.getContext('2d');
  const H = Math.round(Math.min(canvas.width, canvas.height) * 0.034);   // digit height
  const W = H * 0.55, T = Math.max(1, H * 0.12), gap = H * 0.28;
  const text = dateText(when);
  let width = 0;
  for (const ch of text) width += ch === ' ' ? W * 0.6 : ch === "'" ? T * 2 : W + gap;
  let x = canvas.width - width - H * 1.6;
  const y = canvas.height - H * 2.2;
  g.save();
  g.fillStyle = '#ff9a2e';
  g.shadowColor = 'rgba(255,110,20,0.85)';
  g.shadowBlur = H * 0.35;
  g.globalAlpha = 0.92;
  const bar = (x0, y0, w, h) => { g.beginPath(); g.roundRect(x0, y0, w, h, T / 2); g.fill(); };
  for (const ch of text) {
    if (ch === ' ') { x += W * 0.6; continue; }
    const s = SEG[ch] || '';
    const sl = H * 0.08;   // a little slant
    const at = (px, py) => [px + sl * (1 - py / H), y + py];
    const hz = (py) => { const [a, b] = at(x + T * 0.6, py); bar(a, b - T / 2, W - T * 1.2, T); };
    const vt = (px, py) => { const [a, b] = at(px, py); bar(a - T / 2, b + T * 0.4, T, H / 2 - T * 0.8); };
    if (s.includes('q')) { const [a, b] = at(x, 0); bar(a, b, T, H * 0.3); x += T * 2; continue; }
    if (s.includes('a')) hz(0);
    if (s.includes('g')) hz(H / 2);
    if (s.includes('d')) hz(H);
    if (s.includes('f')) vt(x, 0);
    if (s.includes('b')) vt(x + W, 0);
    if (s.includes('e')) vt(x, H / 2);
    if (s.includes('c')) vt(x + W, H / 2);
    x += W + gap;
  }
  g.restore();
  return canvas;
}

// ---- white print: a plain paper border, a touch deeper at the bottom
export function whitePrint(src) {
  const pad = Math.round(Math.max(src.width, src.height) * 0.045);
  const c = new OffscreenCanvas(src.width + pad * 2, src.height + pad * 3);
  const g = c.getContext('2d');
  g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(src, pad, pad);
  return c;
}

// ---- G5 film strip. Sizes are in millimetres of 35mm film; the frame is 36 x 24.
const MM = { film: 35, frame: 24, gap: 2, holeAlong: 2.0, holeAcross: 2.8, pitch: 4.75, holeEdge: 1.1 };
export const frameNo = (i) => (i % 36) + 1;

// frames: [{ canvas, index }], drawn side by side on one strip; stock: { short, name, iso }
// cellH: the height (in px) of a frame's 24mm
export function strip(frames, stock, cellH, opts = {}) {
  const u = cellH / MM.frame;
  const cellW = Math.round(36 * u), gap = Math.round(MM.gap * u);
  const H = Math.round(MM.film * u);
  const W = frames.length * (cellW + gap) + gap;
  const c = new OffscreenCanvas(W, H);
  const g = c.getContext('2d');
  const top = Math.round((H - cellH) / 2);
  g.fillStyle = '#0e0c0b'; g.fillRect(0, 0, W, H);
  // sprocket holes, lit from behind: no two quite the same, edges a little rough and soft
  const ha = MM.holeAlong * u, hx = MM.holeAcross * u, pitch = MM.pitch * u, e = MM.holeEdge * u;
  const rnd = rng(frames.length ? frames[0].index * 7919 + 13 : 1);
  const soft = Math.max(0.4, u * 0.035);
  let drift = 0;
  for (let x = pitch * 0.35; x < W - ha; x += pitch) {
    drift = drift * 0.7 + (rnd() - 0.5) * u * 0.06;            // the perforator wanders a hair
    for (const y0 of [e, H - e - hx]) {
      const w = ha * (1 + (rnd() - 0.5) * 0.05), h = hx * (1 + (rnd() - 0.5) * 0.04);
      const hxp = x + drift + (rnd() - 0.5) * u * 0.05, hy = y0 + (rnd() - 0.5) * u * 0.06;
      const l = 222 + rnd() * 14;
      const grad = g.createLinearGradient(hxp, hy, hxp + w, hy + h);
      grad.addColorStop(0, `rgb(${l},${l - 6},${l - 18})`); grad.addColorStop(1, `rgb(${l - 10},${l - 15},${l - 26})`);
      g.save();
      g.filter = `blur(${soft.toFixed(2)}px)`;
      g.fillStyle = grad;
      g.fill(roughRect(hxp, hy, w, h, u * (0.3 + rnd() * 0.15), u * 0.014, rnd));
      g.restore();
      if (rnd() < 0.18) {                                       // a speck of dust in the hole
        g.fillStyle = `rgba(30,26,22,${0.35 + rnd() * 0.4})`;
        g.beginPath(); g.ellipse(hxp + w * (0.2 + rnd() * 0.6), hy + h * (0.2 + rnd() * 0.6), u * (0.04 + rnd() * 0.08), u * (0.03 + rnd() * 0.05), rnd() * 3, 0, 7); g.fill();
      }
    }
  }
  // tall frames lie on their side, the way they sit on a real negative
  const pics = frames.map((f) => (f.canvas.height > f.canvas.width ? shape(f.canvas, -90) : f.canvas));
  const fit = (c) => { const s = Math.min(cellW / c.width, cellH / c.height); return [Math.round(c.width * s), Math.round(c.height * s)]; };
  // the frames, each in its 36 x 24 window; the window's edges aren't machine-straight, and soft
  pics.forEach((c, k) => {
    const x0 = gap + k * (cellW + gap);
    const [w, h] = fit(c);
    const x = x0 + (cellW - w) / 2, y = top + (cellH - h) / 2;
    const r2 = rng((frames[k].index + 1) * 104729);
    const edge = roughRect(x, y, w, h, u * 0.35, u * 0.07, r2);
    g.save();
    g.clip(edge);
    g.drawImage(c, x, y, w, h);
    // the edge goes soft and a touch dark, the way the film gate shades it
    g.filter = `blur(${Math.max(0.5, u * 0.09).toFixed(2)}px)`;
    g.strokeStyle = 'rgba(10,8,7,0.85)';
    g.lineWidth = Math.max(1.2, u * 0.16);
    g.stroke(edge);
    g.restore();
  });
  // edge print: the stock along the top, frame numbers along the bottom
  const band = (top - e - hx);
  const ty = e + hx + band / 2, by = H - e - hx - band / 2;
  const fs = Math.max(6, band * 0.62);
  g.save();
  g.filter = `blur(${Math.max(0.3, u * 0.03).toFixed(2)}px)`;   // exposed onto the film, not printed on it: a little soft
  g.fillStyle = 'rgba(232,218,188,0.8)';
  g.textBaseline = 'middle';
  g.font = `500 ${fs}px ui-monospace, Menlo, Consolas, monospace`;
  const label = String(stock.name || stock.short).toUpperCase();
  const step = Math.max(cellW * 0.9, g.measureText(label + '    ').width + cellW * 0.25);
  for (let x = gap + cellW * 0.08; x < W - g.measureText(label).width; x += step) g.fillText(label, x, ty);
  frames.forEach((f, k) => {
    const x0 = gap + k * (cellW + gap);
    const n = frameNo(f.index);
    g.fillText(String(n), x0 + cellW * 0.12, by);
    g.fillText(`▶ ${n}A`, x0 + cellW * 0.6, by);
  });
  if (opts.push) { g.fillText(opts.push > 0 ? `+${opts.push}` : String(opts.push), W - cellW * 0.25, ty); }
  g.restore();
  return c;
}

// a little seeded randomness, so a frame always comes out the same
function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// a rounded rectangle whose sides wander a little, smoothly, like a cut or filed edge
function roughRect(x, y, w, h, r, amp, rnd) {
  const p = new Path2D();
  const step = Math.max(2, amp * 6);
  const side = (len) => {            // smooth wobble along one side: a few soft bumps plus fine grit
    const n = Math.max(2, Math.ceil(len / step)), pts = [];
    const ph1 = rnd() * 6.28, ph2 = rnd() * 6.28, f1 = 1 + rnd() * 2, f2 = 4 + rnd() * 5;
    for (let i = 0; i <= n; i++) {
      const t = i / n, taper = Math.min(1, t * 6, (1 - t) * 6);
      pts.push(taper * amp * (0.6 * Math.sin(ph1 + t * f1 * 6.28) + 0.3 * Math.sin(ph2 + t * f2 * 6.28) + 0.35 * (rnd() - 0.5)));
    }
    return pts;
  };
  const T = side(w - 2 * r), R = side(h - 2 * r), B = side(w - 2 * r), L = side(h - 2 * r);
  p.moveTo(x + r, y + T[0]);
  T.forEach((d, i) => p.lineTo(x + r + (w - 2 * r) * i / (T.length - 1), y + d));
  p.quadraticCurveTo(x + w, y, x + w - R[0], y + r);
  R.forEach((d, i) => p.lineTo(x + w - d, y + r + (h - 2 * r) * i / (R.length - 1)));
  p.quadraticCurveTo(x + w, y + h, x + w - r, y + h - B[0]);
  B.forEach((d, i) => p.lineTo(x + w - r - (w - 2 * r) * i / (B.length - 1), y + h - d));
  p.quadraticCurveTo(x, y + h, x + L[0], y + h - r);
  L.forEach((d, i) => p.lineTo(x + d, y + h - r - (h - 2 * r) * i / (L.length - 1)));
  p.quadraticCurveTo(x, y, x + r, y + T[0]);
  p.closePath();
  return p;
}

// one frame on the strip; a tall photo lies on its side, so the strip always runs across
export function stripFrame(canvas, index, stock, opts) {
  const long = Math.max(canvas.width, canvas.height), short = Math.min(canvas.width, canvas.height);
  const cellH = Math.min(short, Math.round(long / 1.5));
  return strip([{ canvas, index }], stock, cellH, opts);
}

// ---- contact sheet: strips of six on white paper, 36 frames a sheet
export function contactSheets(frames, stock, roll) {
  const PAPER_W = 4200, margin = 180, cols = 6, rows = 6;
  const inner = PAPER_W - margin * 2;
  const cellH = Math.floor(inner / (cols * 1.5 + (cols + 1) * (MM.gap / MM.frame)));
  const sheets = [];
  for (let s = 0; s * 36 < frames.length; s++) {
    const page = frames.slice(s * 36, s * 36 + 36);
    const stripH = Math.round(MM.film * cellH / MM.frame);
    const head = 220, space = 70;
    const H = margin + head + rows * stripH + (rows - 1) * space + margin;
    const c = new OffscreenCanvas(PAPER_W, H);
    const g = c.getContext('2d');
    g.fillStyle = '#f6f4ef'; g.fillRect(0, 0, PAPER_W, H);
    g.fillStyle = '#1a1816';
    g.font = '600 64px ui-sans-serif, system-ui, sans-serif';
    g.textBaseline = 'alphabetic';
    const pushTxt = roll.push ? ` · ${roll.push > 0 ? '+' : ''}${roll.push} ${roll.push > 0 ? 'push' : 'pull'}` : '';
    g.fillText(`G5 LarpLab · ${roll.name} · ${stock.brand} ${stock.name}${pushTxt}`, margin, margin + 70);
    g.font = '400 44px ui-sans-serif, system-ui, sans-serif';
    g.fillStyle = '#5a554e';
    const sheetTxt = frames.length > 36 ? ` · sheet ${s + 1} of ${Math.ceil(frames.length / 36)}` : '';
    g.fillText(`${new Date(roll.developedAt || Date.now()).toLocaleDateString()}${sheetTxt}`, margin, margin + 140);
    for (let r = 0; r * cols < page.length; r++) {
      const row = page.slice(r * cols, r * cols + cols);
      const st = strip(row, stock, cellH, { push: roll.push });
      g.drawImage(st, margin, margin + head + r * (stripH + space));
    }
    sheets.push(c);
  }
  return sheets;
}

// the whole finish for one frame: turn, crop, date, border
export function finish(canvas, frame, index, roll, stock, when) {
  let c = shape(canvas, frame.rot || 0, roll.crop || 'orig');
  if (roll.date && when) stamp(c, when);
  if (roll.border === 'white') c = whitePrint(c);
  else if (roll.border === 'strip') c = stripFrame(c, index, stock, { push: roll.push });
  return c;
}

export async function jpeg(canvas, quality = 0.92) {
  const b = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  return new Uint8Array(await b.arrayBuffer());
}
