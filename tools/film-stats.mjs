// Reads every film table and works out four plain numbers per stock (contrast, colour punch, warmth, softness of highlights).
// Run: node tools/film-stats.mjs   -> writes app/films/stats.json
import fs from 'node:fs';
const G = 33, dir = new URL('../app/films/', import.meta.url).pathname;
const stocks = JSON.parse(fs.readFileSync(dir + 'stocks.json', 'utf8'));
const raw = {};
for (const s of stocks) {
  const b = fs.readFileSync(`${dir}luts/${s.key}.lut`).subarray(8);
  const at = (r, g, bl) => { const p = ((bl * G + g) * G + r) * 3; return [b[p], b[p + 1], b[p + 2]]; };
  const luma = ([r, g, bl]) => 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  const grey = (i) => luma(at(i, i, i));
  const contrast = (grey(24) - grey(8)) / 255;                  // how far the mid-tones are pulled apart
  const shoulder = (grey(30) - grey(24)) / (grey(24) - grey(18) || 1);   // low = highlights roll off gently
  let cin = 0, cout = 0, warm = 0, n = 0;
  for (let r = 4; r < 30; r += 2) for (let g = 4; g < 30; g += 2) for (let bl = 4; bl < 30; bl += 2) {
    const o = at(r, g, bl);
    cin += (Math.max(r, g, bl) - Math.min(r, g, bl)) / 32 * 255; cout += Math.max(...o) - Math.min(...o);
  }
  for (let i = 6; i < 28; i += 2) { const o = at(i, i, i); warm += o[0] - o[2]; n++; }
  raw[s.key] = { contrast, punch: cout / cin, warm: warm / n / 255, soft: shoulder, mono: !!s.mono };
}
// rank-based, so one odd film can't squash the rest: 1 is the lowest tenth, 10 the highest
const norm = (k, only) => {
  const keys = Object.keys(raw).filter((x) => !only || only(raw[x]));
  const sorted = keys.map((x) => raw[x][k]).sort((a, b) => a - b);
  return (key) => { const r = sorted.filter((v) => v < raw[key][k]).length / Math.max(1, sorted.length - 1); return 1 + Math.min(9, Math.round(r * 9)); };
};
const nC = norm('contrast'), nP = norm('punch', (r) => !r.mono), nW = norm('warm', (r) => !r.mono), nS = norm('soft');
const gr = stocks.map((s) => s.grain), gl = Math.min(...gr), gh = Math.max(...gr);
const ha = stocks.map((s) => s.halation), hl = Math.min(...ha), hh = Math.max(...ha);
const out = {};
for (const s of stocks) {
  out[s.key] = {
    contrast: nC(s.key), punch: s.mono ? 0 : nP(s.key), warmth: s.mono ? 0 : nW(s.key),
    grain: 1 + Math.round(((s.grain - gl) / (gh - gl || 1)) * 9), halation: 1 + Math.round(((s.halation - hl) / (hh - hl || 1)) * 9),
    speed: Math.max(1, Math.min(10, Math.round(Math.log2(s.iso / 25) * 1.45 + 1))),
  };
}
fs.writeFileSync(dir + 'stats.json', JSON.stringify(out));
if (process.env.RAW) console.log(JSON.stringify(raw, null, 0));
console.log(Object.entries(out).slice(0, 8).map(([k, v]) => k + ' ' + JSON.stringify(v)).join('\n'));
