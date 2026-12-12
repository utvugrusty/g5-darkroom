// Reading RAW files and getting frames developed.
import LibRaw from '../node_modules/libraw-wasm/dist/index.js';
import { filmBalance } from './engine/film.js';

const PREVIEW = 1600;           // long side of the frames shown on screen
let stocks = null;
export async function loadStocks() {
  if (!stocks) stocks = await (await fetch('films/stocks.json')).json();
  return stocks;
}

// ---- decoding (LibRaw runs in its own worker; one file at a time keeps memory sane)
let queue = Promise.resolve();
function serial(fn) { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; }

async function openRaw(file, settings) {
  const bytes = await api.readFile(file);
  const raw = new LibRaw();
  try {
    await raw.open(bytes, settings);
    return raw;
  } catch (e) { raw.dispose(); throw new Error(`Couldn't read ${file.split(/[\\/]/).pop()}: ${e.message || e}`); }
}

const decodeSettings = (half, daylight) => ({
  outputBps: 16, gamm: [1, 1], noAutoBright: true, useCameraWb: !daylight, outputColor: 1,
  highlight: 0, userQual: half ? 0 : 3, halfSize: half, userFlip: -1,
});

function shrink(id, long) {
  const sc = Math.max(1, Math.ceil(Math.max(id.width, id.height) / long));
  if (sc === 1) return { width: id.width, height: id.height, data: id.data };
  const w = Math.floor(id.width / sc), h = Math.floor(id.height / sc), src = id.data, W = id.width;
  const d = new Uint16Array(w * h * 3), n = sc * sc;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0;
      for (let yy = 0; yy < sc; yy++) {
        let p = ((y * sc + yy) * W + x * sc) * 3;
        for (let xx = 0; xx < sc; xx++, p += 3) { r += src[p]; g += src[p + 1]; b += src[p + 2]; }
      }
      const o = (y * w + x) * 3;
      d[o] = r / n; d[o + 1] = g / n; d[o + 2] = b / n;
    }
  return { width: w, height: h, data: d };
}

const metas = new Map();
// frame on screen: half-size decode, shrunk to PREVIEW
export function decodePreview(file, daylight) {
  return serial(async () => {
    const raw = await openRaw(file, decodeSettings(true, daylight));
    try {
      const meta = await raw.metadata();
      const id = await raw.imageData();
      metas.set(file, meta);
      return { meta, img: shrink(id, PREVIEW) };
    } finally { raw.dispose(); }
  });
}
// frame for export: every pixel. Not queued: exports run a few of these side by side.
export function decodeFull(file, daylight) {
  return (async () => {
    const raw = await openRaw(file, decodeSettings(false, daylight));
    try {
      const meta = await raw.metadata();
      const id = await raw.imageData();
      return { meta, img: { width: id.width, height: id.height, data: id.data } };
    } finally { raw.dispose(); }
  })();
}
// the camera's own little JPEG, for the filmstrip
export function thumbnail(file) {
  return serial(async () => {
    const raw = await openRaw(file, {});
    try {
      const meta = await raw.metadata();
      metas.set(file, meta);
      const t = await raw.thumbnailData().catch(() => null);
      if (!t || t.format !== 'jpeg') return { meta, url: null };
      return { meta, url: URL.createObjectURL(new Blob([t.data], { type: 'image/jpeg' })) };
    } finally { raw.dispose(); }
  });
}
export const metaFor = (file) => metas.get(file);

// ---- developing
// one worker for what's on screen, and a few more so an export develops frames side by side
export const LANES = Math.max(1, Math.min(3, Math.floor((navigator.hardwareConcurrency || 4) / 3)));
let nextId = 1;
const pending = new Map();
const workers = [];
for (let i = 0; i <= LANES; i++) {
  const w = new Worker(new URL('./engine/worker.js', import.meta.url), { type: 'module' });
  w.onmessage = ({ data }) => { const p = pending.get(data.id); if (p) { pending.delete(data.id); p(data); } };
  workers.push(w);
}
function ask(msg, transfer, lane = 0) {
  return new Promise((res) => { const id = nextId++; pending.set(id, res); workers[lane].postMessage({ ...msg, id }, transfer || []); });
}

// run job(item) over items, LANES at a time, each lane with its own worker; stops at the first error
export async function runLanes(items, job) {
  let next = 0, failed = null;
  const lane = async (l) => {
    while (!failed && next < items.length) {
      const i = next++;
      try { await job(items[i], l + 1, i); } catch (e) { failed = failed || e; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(LANES, items.length) }, (_, l) => lane(l)));
  if (failed) throw failed;
}

// white balance: 'shot' = the camera's; 'film' = fixed at the stock's own balance (daylight or tungsten);
// 'tungsten' = fixed at 3200K
export const wbDaylight = (wb) => wb !== 'shot';
export function wbBalance(wb, stock) {
  if (wb === 'film') return filmBalance(stock.balance);
  if (wb === 'tungsten') return filmBalance(3200);
  return [1, 1, 1];
}

const previews = new Map();   // key -> { meta, img }, a few kept so the worker can be refilled
export async function developPreview(file, roll, frame, stock, extra = {}) {
  const daylight = wbDaylight(roll.wb);
  const key = `${file}|${daylight}`;
  let pv = previews.get(key);
  if (!pv) {
    pv = await decodePreview(file, daylight);
    previews.set(key, pv);
    while (previews.size > 6) previews.delete(previews.keys().next().value);
  }
  const opts = devOpts(roll, frame, stock, pv.meta, extra);
  let r = await ask({ key, stock, opts });
  if (r.missing) r = await ask({ key, stock, opts, img: { ...pv.img, data: pv.img.data.slice() } });
  if (r.error) throw new Error(r.error);
  return { ...r, meta: pv.meta };
}

export async function developFull(file, roll, frame, stock, extra = {}, lane = 1) {
  const { meta, img } = await decodeFull(file, wbDaylight(roll.wb));
  const opts = devOpts(roll, frame, stock, meta, extra);
  const r = await ask({ stock, opts, img }, [img.data.buffer], lane);
  if (r.error) throw new Error(r.error);
  return { ...r, meta };
}

function devOpts(roll, frame, stock, meta, extra) {
  const fw = meta.flip >= 5 ? meta.height : meta.width, fh = meta.flip >= 5 ? meta.width : meta.height;
  return {
    ev: roll.mode === 'larp' ? 0 : frame.ev || 0,
    auto: roll.mode === 'larp',
    push: roll.push || 0,
    halation: roll.halation ?? 1,
    balance: tempTint(wbBalance(roll.wb, stock), roll.mode === 'larp' ? null : frame.adj),
    adj: roll.mode === 'larp' || !frame.adj ? null : Object.fromEntries(Object.entries(frame.adj).map(([k, v]) => [k, v / 100])),
    grainMul: roll.mode === 'larp' ? 1 : roll.grain ?? 1,
    scan: roll.scan || 'neutral',
    seed: hash(frame.name || 'x'),
    fullWidth: fw, fullShort: Math.min(fw, fh),
    ...extra,
  };
}
function tempTint(b, a) {
  if (!a || (!a.temp && !a.tint)) return b;
  const t = (a.temp || 0) / 100, n = (a.tint || 0) / 100;
  return [b[0] * (1 + 0.3 * t), b[1] * (1 - 0.2 * n), b[2] * (1 - 0.3 * t)];
}
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }

export function toCanvas(r) {
  const c = new OffscreenCanvas(r.width, r.height);
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.data.buffer, r.data.byteOffset, r.data.length), r.width, r.height), 0, 0);
  return c;
}

// a stock's colour chip: what its table does to a few everyday colours
export async function chipColours(stock) {
  const { parseLut, cineon } = await import('./engine/film.js');
  const lut = parseLut(await (await fetch(`films/luts/${stock.key}.lut`)).arrayBuffer());
  const at = (r, g, b) => {
    const i = [r, g, b].map((v) => Math.round(cineon(v * Math.pow(2, stock.ev)) * 32));
    const p = ((i[2] * 33 + i[1]) * 33 + i[0]) * 3;
    return `rgb(${lut[p]},${lut[p + 1]},${lut[p + 2]})`;
  };
  return [at(0.45, 0.25, 0.16), at(0.18, 0.18, 0.18), at(0.1, 0.2, 0.42), at(0.07, 0.14, 0.04)];
}
