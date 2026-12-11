// Larproom's own film canister: flat and simple. A solid body in the stock's own colour (sampled from its
// look, so warm films come out warm and cool films cool), a label with the name and speed, plain caps.

const cache = new Map();

function rgb(s) { return s.match(/\d+/g).map(Number); }
function hsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// one solid colour per kind of look, so a glance tells you what the film does
export const LOOKS = {
  warm: { colour: '#d9822b', word: 'Warm' },
  soft: { colour: '#c9a08a', word: 'Soft' },
  pastel: { colour: '#7fb5a4', word: 'Pastel' },
  vivid: { colour: '#d23a4a', word: 'Vivid' },
  cool: { colour: '#3f8f5a', word: 'Cool & green' },
  neutral: { colour: '#5d7fa8', word: 'True colour' },
  tungsten: { colour: '#1f5f86', word: 'Tungsten' },
  xpro: { colour: '#9bc23a', word: 'Cross-processed' },
  red: { colour: '#b8321e', word: 'Redscale' },
  bw: { colour: '#2c2a28', word: 'Black & white' },
  bwsoft: { colour: '#6b6661', word: 'Soft B&W' },
  ir: { colour: '#4a2f4f', word: 'Infrared' },
};
const LOOK_OF = {
  warm: ['portra400', 'portra800', 'gold200', 'ultra100', 'kodachrome25', 'kodachrome64', 'kodachrome200', 'vista200', 'superia1600', 'elite200'],
  soft: ['portra160', 'portra160nc', 'portra400nc', 'astia100f', 'reala100'],
  pastel: ['pro400h', 'pro160c', 'pro800z'],
  vivid: ['ektar100', 'velvia50', 'velvia100', 'e100vs', 'portra160vc', 'portra400vc', 'portra400uc', 'extracolor100', 'elitechrome200', 'elitechrome400', 'precisa100', 'elite400'],
  cool: ['superia100', 'superia200', 'superia400', 'superia800', 'xtra800', 'sensia100', 'provia400x'],
  neutral: ['provia100f', 'provia400f', 'e100gx'],
  tungsten: ['cinestill800t', 'cinestill400t'],
  xpro: ['elite100xpro', 'superia200xpro', 'xproslide200'],
  red: ['redscale100'],
  bwsoft: ['xp2', 'bw400cn', 'retro100', 'panf50'],
  ir: ['hie', 'ir400'],
};
export function lookOf(stock) {
  for (const [k, list] of Object.entries(LOOK_OF)) if (list.includes(stock.key)) return LOOKS[k];
  if (stock.kind === 'bw' || stock.mono) return LOOKS.bw;
  if (stock.kind === 'xpro') return LOOKS.xpro;
  if (stock.balance === 3200) return LOOKS.tungsten;
  return LOOKS.neutral;
}

export function canister(stock) {
  if (!cache.has(stock.key)) cache.set(stock.key, svg(stock, lookOf(stock)));
  return cache.get(stock.key);
}

// the name without its speed, on one or two lines
function labelLines(stock) {
  const iso = String(stock.iso);
  let t = stock.name.split(' ').map((w) => (w.startsWith(iso) && w.length > iso.length && /^[A-Za-z]{2,}$/.test(w.slice(iso.length)) ? w.slice(iso.length) : w)).filter((w) => w !== iso).join(' ');
  if (t.replace(/[^A-Za-z]/g, '').length < 3) t = `${stock.brand} ${stock.name}`;
  if (t.length <= 9) return [t];
  const w = t.split(' ');
  let best = [t], bl = Infinity;
  for (let i = 1; i < w.length; i++) {
    const l = [w.slice(0, i).join(' '), w.slice(i).join(' ')], m = Math.max(l[0].length, l[1].length);
    if (m < bl) { bl = m; best = l; }
  }
  return best;
}

const charW = (c) => (/[A-Z0-9]/.test(c) ? 0.7 : c === ' ' ? 0.3 : 0.57);
function svg(stock, look) {
  const lines = labelLines(stock);
  const widest = Math.max(...lines.map((l) => [...l].reduce((a, c) => a + charW(c), 0)));
  const size = Math.min(lines.length > 1 ? 16 : 19, Math.floor(80 / widest));
  const font = 'font-family="ui-sans-serif, system-ui, sans-serif" text-anchor="middle"';
  const y0 = lines.length === 1 ? 84 : 75;
  const name = lines.map((l, i) => `<text x="56" y="${y0 + i * (size + 1)}" ${font} font-weight="800" font-size="${size}" fill="#1b1714">${esc(l)}</text>`).join('');
  const word = esc(look.word.toUpperCase());
  const s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160" width="120" height="160">
  <rect x="47" y="2" width="26" height="12" rx="2" fill="#2a2a2c"/>
  <path d="M104 40 h12 a3 3 0 0 1 3 3 v40 a3 3 0 0 1 -3 3 h-12 z" fill="#3a2a20"/>
  <rect x="6" y="12" width="100" height="12" rx="4" fill="#2e2e31"/>
  <rect x="9" y="22" width="94" height="118" fill="${look.colour}"/>
  <rect x="9" y="58" width="94" height="52" fill="#f4efe6"/>
  ${name}
  <text x="56" y="105" ${font} font-weight="600" font-size="8.5" fill="#7a7068" letter-spacing="1">${esc(stock.process)}</text>
  <text x="56" y="48" ${font} font-weight="800" font-size="21" fill="#fff">${stock.iso}</text>
  <text x="56" y="${word.length > 12 ? 126 : 127}" ${font} font-weight="700" font-size="${word.length > 12 ? 7.5 : 9}" fill="#ffffffd0" letter-spacing="1">${word}</text>
  <rect x="6" y="138" width="100" height="12" rx="4" fill="#2e2e31"/>
</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
}

// the canister as an <img>
export function canImg(stock, cls = 'can-img') {
  const img = document.createElement('img');
  img.className = cls;
  img.alt = '';
  img.draggable = false;
  img.src = canister(stock);
  return img;
}
