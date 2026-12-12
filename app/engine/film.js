// Larproom film engine.
//
// Develops scene-linear sRGB (from LibRaw, white = 1.0) the way M-Film's darkroom does
// (ml-dev/filmos/fos_dev.c in https://github.com/HNGSeries/mfilm-canon-film-simulation,
// GPL-2.0): the scanner's exposure, halation, the film stock's 33^3 colour table over
// Cineon log code, then grain drawn in clumps and weighted to the mid tones. Push and
// pull are Larproom's own addition on top.

export const GRID = 33;
const CIN_BLACK = 0.0108;
const LOG_K = 300 / Math.LN10;           // 300 * log10(x) = LOG_K * ln(x)
const GRAIN_W = [0, 139, 223, 247, 253, 246, 203, 116, 0];

export function cineon(lin) {
  const x = (lin > 0 ? lin : 0) * (1 - CIN_BLACK) + CIN_BLACK;
  const v = (685 + LOG_K * Math.log(x)) / 1023;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
const MID = cineon(0.18);

// cineon() as a table: linear 0..16 in steps of 1/4096 (code is past 1 by 16, so it clips)
const CIN_STEPS = 4096, CIN_MAX = 16;
const CIN = new Float32Array(CIN_STEPS * CIN_MAX + 2);
for (let i = 0; i < CIN.length; i++) CIN[i] = cineon(i / CIN_STEPS);
function cin(v) {
  if (v <= 0) return CIN[0];
  const x = v * CIN_STEPS;
  if (x >= CIN_STEPS * CIN_MAX) return 1;
  const i = x | 0;
  return CIN[i] + (CIN[i + 1] - CIN[i]) * (x - i);
}

// The table file: "FOL1", a 4-byte hash, then 33^3 RGB bytes, red changing fastest.
export function parseLut(buf) {
  const b = new Uint8Array(buf);
  if (b[0] !== 0x46 || b[1] !== 0x4f || b[2] !== 0x4c || b[3] !== 0x31) throw new Error('not a film table');
  return b.subarray(8, 8 + GRID * GRID * GRID * 3);
}

// tetrahedral lookup; pr, pg, pb are grid positions 0..32
function lutApply(lut, pr, pg, pb, out) {
  let ir = pr | 0, ig = pg | 0, ib = pb | 0;
  if (ir > 31) ir = 31; if (ig > 31) ig = 31; if (ib > 31) ib = 31;
  const fr = pr - ir, fg = pg - ig, fb = pb - ib;
  const R = 3, G = 3 * GRID, B = 3 * GRID * GRID;
  const p = ((ib * GRID + ig) * GRID + ir) * 3;
  let o1, o2, w0, w1, w2, w3;
  if (fr >= fg) {
    if (fg >= fb) { o1 = R; o2 = R + G; w0 = 1 - fr; w1 = fr - fg; w2 = fg - fb; w3 = fb; }
    else if (fr >= fb) { o1 = R; o2 = R + B; w0 = 1 - fr; w1 = fr - fb; w2 = fb - fg; w3 = fg; }
    else { o1 = B; o2 = R + B; w0 = 1 - fb; w1 = fb - fr; w2 = fr - fg; w3 = fg; }
  } else {
    if (fb >= fg) { o1 = B; o2 = G + B; w0 = 1 - fb; w1 = fb - fg; w2 = fg - fr; w3 = fr; }
    else if (fb >= fr) { o1 = G; o2 = G + B; w0 = 1 - fg; w1 = fg - fb; w2 = fb - fr; w3 = fr; }
    else { o1 = G; o2 = R + G; w0 = 1 - fg; w1 = fg - fr; w2 = fr - fb; w3 = fb; }
  }
  const o3 = R + G + B;
  for (let c = 0; c < 3; c++)
    out[c] = w0 * lut[p + c] + w1 * lut[p + o1 + c] + w2 * lut[p + o2 + c] + w3 * lut[p + o3 + c];
}

// ---- white balance: a blackbody's colour in linear sRGB (Kim et al. Planckian locus)
function kelvinRGB(T) {
  const t = 1e3 / T, t2 = t * t, t3 = t2 * t;
  const x = T <= 4000 ? -0.2661239 * t3 - 0.2343589 * t2 + 0.8776956 * t + 0.179910
                      : -3.0258469 * t3 + 2.1070379 * t2 + 0.2226347 * t + 0.240390;
  const x2 = x * x, x3 = x2 * x;
  const y = T <= 2222 ? -1.1063814 * x3 - 1.34811020 * x2 + 2.18555832 * x - 0.20219683
          : T <= 4000 ? -0.9549476 * x3 - 1.37418593 * x2 + 2.09137015 * x - 0.16748867
                      : 3.0817580 * x3 - 5.87338670 * x2 + 3.75112997 * x - 0.37001483;
  const X = x / y, Z = (1 - x - y) / y;
  return [3.2404542 * X - 1.5371385 - 0.4985314 * Z,
          -0.9692660 * X + 1.8760108 + 0.0415560 * Z,
          0.0556434 * X - 0.2040259 + 1.0572252 * Z];
}
// what to multiply daylight-balanced light by so it looks as film balanced for `kelvin` sees it
export function filmBalance(kelvin) {
  if (!kelvin || kelvin === 5500) return [1, 1, 1];
  const d = kelvinRGB(5500), f = kelvinRGB(kelvin);
  const m = [d[0] / f[0], d[1] / f[1], d[2] / f[2]];
  return [m[0] / m[1], 1, m[2] / m[1]];
}

// ---- the scanner: the frame's key, as M-Film's lab reads it (every fourth pixel)
export function scannerEV(img) {
  const { width: w, height: h, data } = img;
  let acc = 0, n = 0;
  for (let y = 0; y < h; y += 4)
    for (let x = 0; x < w; x += 4) {
      const i = (y * w + x) * 3;
      let l = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 65535;
      if (l > 1) l = 1;
      acc += Math.log(l + 1e-4); n++;
    }
  const key = n ? Math.exp(acc / n) : 0.11;
  const ev = Math.log2(0.11 / key);
  return ev < -2 ? -2 : ev > 3.5 ? 3.5 : ev;
}

// ---- the lab's scanner: how the operator sets the scan up
export const SCAN = {
  neutral: { tint: [1, 1, 1], contrast: 1 },
  warm: { tint: [1.035, 1, 0.95], contrast: 0.95 },   // warm and soft
  cool: { tint: [0.97, 1, 1.04], contrast: 1.06 },    // cool and crisp
};

// ---- push / pull: development, not brightness
export function pushPull(p) {
  return {
    contrast: 1 + (p >= 0 ? 0.11 : 0.09) * p,       // slope of the curve, about mid grey
    sat: 1 + 0.05 * p,                               // pushed colour film goes bolder
    grain: p >= 0 ? Math.pow(1.28, p) : Math.pow(1.15, p),
    shadow: p > 0 ? 0.012 * p : 0,                   // shadows lose detail and sink
  };
}

function gaussKernel(sigma) {
  const r = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float32Array(2 * r + 1);
  let s = 0;
  for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-0.5 * (i / sigma) ** 2); s += k[i + r]; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  return { k, r };
}

function blurGrid(g, gw, gh, sigma) {
  if (sigma < 0.3) return g;
  const { k, r } = gaussKernel(sigma);
  const tmp = new Float32Array(g.length);
  for (let y = 0; y < gh; y++)
    for (let x = 0; x < gw; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) { const xx = x + i < 0 ? 0 : x + i >= gw ? gw - 1 : x + i; s += k[i + r] * g[y * gw + xx]; }
      tmp[y * gw + x] = s;
    }
  for (let x = 0; x < gw; x++)
    for (let y = 0; y < gh; y++) {
      let s = 0;
      for (let i = -r; i <= r; i++) { const yy = y + i < 0 ? 0 : y + i >= gh ? gh - 1 : y + i; s += k[i + r] * tmp[yy * gw + x]; }
      g[y * gw + x] = s;
    }
  return g;
}

// M-Film's flat draw at one lattice point, -1..1 (fos_dev.c draw())
function draw(seed, i, j, c) {
  let h = (seed ^ Math.imul(i, 0x9e3779b1) ^ Math.imul(j, 0x85ebca77) ^ Math.imul(c, 0xc2b2ae3d)) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2545f491) >>> 0;
  h ^= h >>> 13; h = Math.imul(h, 0x9e3779b1) >>> 0;
  h ^= h >>> 16;
  return ((h >>> 16) - 32768) / 32768;
}

/**
 * Develop one frame.
 * img: { width, height, data: Uint16Array RGB, 65535 = sensor white }
 * stock: an entry of stocks.json; lut: parseLut() of its table
 * o: { ev, auto, push, halation (1 = the stock's), balance [r,g,b], scan, seed, fullWidth, fullShort, original }
 * returns { width, height, data: Uint8ClampedArray RGBA, ev }
 */
export function develop(img, stock, lut, o = {}) {
  const { width: w, height: h, data } = img;
  const N = w * h;
  const out = new Uint8ClampedArray(N * 4);
  let ev = o.ev || 0;
  if (o.auto) ev += stock.slide ? 0 : scannerEV(img);
  const k = Math.pow(2, ev + (o.original ? 0 : stock.ev)) / 65535;
  const scan = SCAN[o.scan] || SCAN.neutral;
  const b0 = o.balance || [1, 1, 1];
  const bal = [b0[0] * scan.tint[0], b0[1] * scan.tint[1], b0[2] * scan.tint[2]];
  const m0 = k * bal[0], m1 = k * bal[1], m2 = k * bal[2];

  if (o.original) {                              // the RAW as it is: plain sRGB, no film
    for (let i = 0, j = 0; i < N; i++, j += 3) {
      out[i * 4] = srgb(data[j] * m0); out[i * 4 + 1] = srgb(data[j + 1] * m1); out[i * 4 + 2] = srgb(data[j + 2] * m2); out[i * 4 + 3] = 255;
    }
    return { width: w, height: h, data: out, ev };
  }

  const pp = pushPull(o.push || 0);
  const halAmt = stock.halation * (o.halation ?? 1);
  const thr = stock.hal_thr, tint = stock.hal_tint;

  // halation: the highlights over the threshold, gathered on a grid a quarter the size
  let glow = null, gw = 0, gh = 0;
  if (halAmt > 0) {
    gw = Math.ceil(w / 4); gh = Math.ceil(h / 4);
    glow = new Float32Array(gw * gh);
    const cnt = new Float32Array(gw * gh);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const j = (y * w + x) * 3;
        const l = 0.2126 * data[j] * m0 + 0.7152 * data[j + 1] * m1 + 0.0722 * data[j + 2] * m2;
        const g = (y >> 2) * gw + (x >> 2);
        if (l > thr) glow[g] += l - thr;
        cnt[g]++;
      }
    for (let i = 0; i < glow.length; i++) glow[i] /= cnt[i] || 1;
    blurGrid(glow, gw, gh, (0.0056 * w) / 4);
  }

  const res = [0, 0, 0];
  const A = o.adj ? { contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, sat: 0, ...o.adj } : null;                       // the editor's sliders, each -1 to 1
  const csc = pp.contrast * scan.contrast * (A ? 1 + 0.6 * (A.contrast || 0) : 1), sat = pp.sat * (A ? Math.max(0, 1 + (A.sat || 0)) : 1), sh = pp.shadow;
  const tone = !!(A && (A.highlights || A.shadows || A.whites || A.blacks));
  const bump = (c, mid, wid) => { const d = (c - mid) / wid; return Math.exp(-d * d); };
  const toneC = (c) => {
    c += A.shadows * 0.16 * bump(c, 0.27, 0.2) + A.highlights * 0.16 * bump(c, 0.74, 0.2);
    if (A.blacks) { const t = Math.max(0, 1 - c / 0.3); c += A.blacks * 0.08 * t * t; }
    if (A.whites) { const t = Math.max(0, (c - 0.7) / 0.3); c += A.whites * 0.08 * t * t; }
    return c < 0 ? 0 : c > 1 ? 1 : c;
  };
  for (let y = 0; y < h; y++) {
    const gy = Math.min(gh - 1.001, Math.max(0, (y - 1.5) / 4));
    const gy0 = gy | 0, fy = gy - gy0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, j = i * 3;
      let r = data[j] * m0, g = data[j + 1] * m1, b = data[j + 2] * m2;
      if (sat !== 1) {
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
      }
      if (glow) {
        const gx = Math.min(gw - 1.001, Math.max(0, (x - 1.5) / 4));
        const gx0 = gx | 0, fx = gx - gx0, p = gy0 * gw + gx0;
        let gv = (glow[p] * (1 - fx) + glow[p + 1] * fx) * (1 - fy) + (glow[p + gw] * (1 - fx) + glow[p + gw + 1] * fx) * fy;
        const own = 0.2126 * r + 0.7152 * g + 0.0722 * b - thr;
        if (own > 0) { gv -= own; if (gv < 0) gv = 0; }
        gv *= halAmt;
        r += gv * tint[0]; g += gv * tint[1]; b += gv * tint[2];
      }
      let cr = cin(r), cg = cin(g), cb = cin(b);
      if (csc !== 1 || sh) {
        cr = MID + (cr - MID) * csc; cg = MID + (cg - MID) * csc; cb = MID + (cb - MID) * csc;
        if (sh) { cr -= sh * Math.max(0, MID - cr); cg -= sh * Math.max(0, MID - cg); cb -= sh * Math.max(0, MID - cb); }
        cr = cr < 0 ? 0 : cr > 1 ? 1 : cr; cg = cg < 0 ? 0 : cg > 1 ? 1 : cg; cb = cb < 0 ? 0 : cb > 1 ? 1 : cb;
      }
      if (tone) { cr = toneC(cr); cg = toneC(cg); cb = toneC(cb); }
      lutApply(lut, cr * 32, cg * 32, cb * 32, res);
      out[i * 4] = res[0]; out[i * 4 + 1] = res[1]; out[i * 4 + 2] = res[2]; out[i * 4 + 3] = 255;
    }
  }

  addGrain(out, w, h, stock, pp.grain * (o.grainMul ?? 1), o);
  return { width: w, height: h, data: out, ev };
}

function srgb(v) {
  if (v <= 0) return 0;
  if (v >= 1) return 255;
  return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
}

// Grain as M-Film draws it: a flat draw at every point spread into clumps, a field shared by
// the three colours and one of each colour's own (mono: one field), strongest in the mid tones.
// The clumped fields are made once as tiles (a few prime sizes, so the four never line up and
// nothing repeats you could see) and laid over the frame from a spot each frame picks.
const TILE = [1009, 1013, 1019, 1021];
const tiles = new Map();
function grainTile(f, sigma) {
  const key = `${f}|${sigma.toFixed(3)}`;
  if (tiles.has(key)) return tiles.get(key);
  const T = TILE[f];
  const { k, r } = sigma >= 0.2 ? gaussKernel(sigma) : { k: new Float32Array([1]), r: 0 };
  let ss = 0; for (let i = 0; i < k.length; i++) ss += k[i] * k[i];
  const norm = 1 / ss;                       // back to the draw's own deviation after the spread
  const a = new Float32Array(T * T), b = new Float32Array(T * T);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) a[y * T + x] = draw(0x6735, x, y, f);
  for (let y = 0; y < T; y++) {
    const row = y * T;
    for (let x = 0; x < T; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += k[i + r] * a[row + ((x + i + T) % T)];
      b[row + x] = s;
    }
  }
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += k[i + r] * b[((y + i + T) % T) * T + x];
      a[y * T + x] = s * norm;
    }
  tiles.set(key, a);
  while (tiles.size > 12) tiles.delete(tiles.keys().next().value);
  return a;
}

function addGrain(out, w, h, stock, mult, o) {
  let amount = stock.grain * mult;
  if (amount <= 0) return;
  const fullW = o.fullWidth || w, fullShort = o.fullShort || Math.min(w, h);
  const sigma = Math.round(Math.min(4, (stock.grain_size * w) / fullShort) * 50) / 50;
  const half = fullW / 2;
  if (w < half) amount *= w / half;                 // a small print averages the clumps away
  const strength = amount * 255 * 1.7320508;          // the flat draw's deviation is 1/sqrt 3
  const nf = stock.mono ? 1 : 4;
  const seed = (o.seed >>> 0) || 1;
  const F = [], OX = [], OY = [];
  for (let f = 0; f < nf; f++) {
    F.push(grainTile(f, sigma));
    OX.push((Math.imul(seed, 2654435761 + f * 40503) >>> 7) % TILE[f]);
    OY.push((Math.imul(seed ^ 0x5bd1e995, 2246822519 + f * 9973) >>> 9) % TILE[f]);
  }
  const W = new Float32Array(256);
  for (let l = 0; l < 256; l++) { const gi = l >> 5, gf = (l & 31) / 32; W[l] = strength * (GRAIN_W[gi] + (GRAIN_W[gi + 1] - GRAIN_W[gi]) * gf) / 256; }
  const T0 = TILE[0], F0 = F[0];
  if (nf === 1) {
    for (let y = 0; y < h; y++) {
      const r0 = ((y + OY[0]) % T0) * T0;
      let x0 = OX[0] % T0, p = y * w * 4;
      for (let x = 0; x < w; x++, p += 4) {
        const d = F0[r0 + x0] * W[(out[p] * 54 + out[p + 1] * 183 + out[p + 2] * 19) >> 8];
        out[p] += d; out[p + 1] += d; out[p + 2] += d;
        if (++x0 === T0) x0 = 0;
      }
    }
    return;
  }
  const [T1, T2, T3] = [TILE[1], TILE[2], TILE[3]], [F1, F2, F3] = [F[1], F[2], F[3]];
  for (let y = 0; y < h; y++) {
    const r0 = ((y + OY[0]) % T0) * T0, r1 = ((y + OY[1]) % T1) * T1, r2 = ((y + OY[2]) % T2) * T2, r3 = ((y + OY[3]) % T3) * T3;
    let x0 = OX[0], x1 = OX[1], x2 = OX[2], x3 = OX[3], p = y * w * 4;
    for (let x = 0; x < w; x++, p += 4) {
      const s = W[(out[p] * 54 + out[p + 1] * 183 + out[p + 2] * 19) >> 8];
      const k0 = F0[r0 + x0] * 0.866;
      out[p] += (k0 + F1[r1 + x1] * 0.5) * s;
      out[p + 1] += (k0 + F2[r2 + x2] * 0.5) * s;
      out[p + 2] += (k0 + F3[r3 + x3] * 0.5) * s;
      if (++x0 === T0) x0 = 0; if (++x1 === T1) x1 = 0; if (++x2 === T2) x2 = 0; if (++x3 === T3) x3 = 0;
    }
  }
}
