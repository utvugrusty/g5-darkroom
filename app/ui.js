// Larproom's screens: Home, Edit with film, Shoot blind, and the sheets that open over them.
import * as input from './input.js';
import * as lab from './lab.js';
import * as render from './render.js';
import { canImg, lookOf, LOOKS } from './icons.js';
import { cameraSVG, printSVG } from './scenes.js';
import { createStrip } from './strip.js';

// ---------- little helpers
function h(tag, attrs = {}, ...kids) {
  const [t, ...cls] = tag.split('.');
  const el = document.createElement(t || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') for (const [p, x] of Object.entries(v)) { if (p.startsWith('--')) el.style.setProperty(p, x); else el.style[p] = x; }
    else if (k === 'nav') el.dataset.nav = '';
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
const $ = (s, r = document) => r.querySelector(s);
const top = $('#top'), screenEl = $('#screen'), hintsEl = $('#hints'), overlaysEl = $('#overlays');
let toastT;
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fmtEV = (v) => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(1);
const fmtPush = (p) => (p === 0 ? 'Box speed' : p > 0 ? `Push +${p}` : `Pull ${p}`);
const dayText = (t) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

// ---------- app state
let INFO, SETTINGS, STOCKS, SEP = '/';
const byKey = (k) => STOCKS.find((s) => s.key === k) || STOCKS[0];
function saveSettings() { api.setSettings(SETTINGS); }
const isPinned = (k) => (SETTINGS.pinned || []).includes(k);
function togglePin(k) {
  const p = new Set(SETTINGS.pinned || []); p.has(k) ? p.delete(k) : p.add(k);
  SETTINGS.pinned = STOCKS.map((s) => s.key).filter((x) => p.has(x)); saveSettings();
  toast(p.has(k) ? `${byKey(k).name} is pinned.` : `${byKey(k).name} is unpinned.`, 1600);
}
function framePath(dir, f) { return /^([a-zA-Z]:[\\/]|\/)/.test(f.file) ? f.file : dir + SEP + f.file.split('/').join(SEP); }

// ---------- motion
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
function replay(el, cls) { if (!el || REDUCED) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
function pressFx(el) { if (!el) return; el.classList.add('pressed'); setTimeout(() => el.classList.remove('pressed'), 130); }
// light up the hint for whatever was just pressed
const HINT_FOR = { up: ['dpad', 'updown'], down: ['dpad', 'updown'], left: ['dpad', 'leftright'], right: ['dpad', 'leftright'], adjust: ['trig'], lb: ['bumpers'], rb: ['bumpers'], peek: ['x'], wheel: ['y'] };
function flashHint(a) {
  const want = HINT_FOR[a] || [a];
  hintsEl.querySelectorAll('.hint').forEach((b) => { if (want.includes(b.dataset.b) || b.dataset.act === a) replay(b, 'fire'); });
}

// ---------- screens and overlays
let current = null;          // { actions(a, v), hints(), leave() }
const stack = [];            // overlays, last on top
// each area of the app (Home, the darkroom side, the editor side) can be set to the clean Min look or the Max look
function go(scr) {
  if (current && current.leave) current.leave();
  while (stack.length) closeOverlay();
  current = scr;
  screenEl.replaceChildren();
  document.body.classList.toggle('larp', !!scr.larp);
  scr.mount(screenEl);
  replay(screenEl, 'enter');
  setTop(scr.title || []);
  paintHints();
  focusFirst(screenEl);
}
function setTop(crumbs) {
  top.replaceChildren(h('span.brand', {}, 'Larproom'), ...crumbs.map((c) => h('span.crumb', {}, '/ ' + c)), h('span.sp'),
    h('span.tag', {}, INFO.portable ? 'Portable' : 'Data in your user folder'));
}
function openOverlay(ov) {
  const el = h('div.ov');
  el.addEventListener('pointerdown', (e) => { if (e.target === el && !ov.modal) { closeOverlay(); } });
  ov.el = el;
  ov.mount(el);
  overlaysEl.append(el);
  stack.push(ov);
  paintHints();
  if (!ov.noFocus) focusFirst(el);
  return ov;
}
function closeOverlay() {
  const ov = stack.pop();
  if (!ov) return;
  if (REDUCED) ov.el.remove();
  else { ov.el.classList.add('out'); setTimeout(() => ov.el.remove(), 150); }
  if (ov.closed) ov.closed();
  paintHints();
}
const activeRoot = () => (stack.length ? stack[stack.length - 1].el : screenEl);

// spatial navigation over [data-nav] elements
function focusFirst(root) {
  const el = root.querySelector('[data-nav].want') || root.querySelector('[data-nav]');
  setFocus(el);
}
function setFocus(el, quiet) {
  const root = activeRoot();
  root.querySelectorAll('[data-nav].focus').forEach((e) => { if (e !== el) e.classList.remove('focus'); });
  if (el) { el.classList.add('focus'); if (!quiet) el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' }); }
}
addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse') return;
  const el = e.target.closest && e.target.closest('[data-nav]');
  if (el && activeRoot().contains(el) && !el.classList.contains('focus')) setFocus(el, true);
});
function navMove(dir) {
  const root = activeRoot();
  const all = [...root.querySelectorAll('[data-nav]')].filter((e) => e.offsetParent !== null);
  const cur = root.querySelector('[data-nav].focus');
  if (!cur) { setFocus(all[0]); return; }
  const a = cur.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best = null, bd = Infinity;
  for (const e of all) {
    if (e === cur) continue;
    const b = e.getBoundingClientRect();
    const bx = b.left + b.width / 2, by = b.top + b.height / 2;
    const dx = bx - ax, dy = by - ay;
    // how far apart side to side: nothing if they overlap, so a wide button right below is the one you get
    const gapX = Math.max(0, b.left - a.right, a.left - b.right), gapY = Math.max(0, b.top - a.bottom, a.top - b.bottom);
    let main, side;
    if (dir === 'left') { main = a.left - b.right; side = gapY * 3 + Math.abs(b.top - a.top) * 0.1; if (b.right > a.left + 2) continue; }
    else if (dir === 'right') { main = b.left - a.right; side = gapY * 3 + Math.abs(b.top - a.top) * 0.1; if (b.left < a.right - 2) continue; }
    else if (dir === 'up') { main = a.top - b.bottom; side = gapX * 3 + Math.abs(b.left - a.left) * 0.1; if (b.bottom > a.top + 2) continue; }
    else { main = b.top - a.bottom; side = gapX * 3 + Math.abs(b.left - a.left) * 0.1; if (b.top < a.bottom - 2) continue; }
    const d = Math.max(0, main) + side;
    if (d < bd) { bd = d; best = e; }
  }
  if (best) setFocus(best);
}
function navPress() { const f = activeRoot().querySelector('[data-nav].focus'); if (f) { pressFx(f); input.rumble(0.25, 0, 35); f.click(); } }

// one place every input arrives
input.onAction((a, v) => route(a, v));
function route(a, v) {
  if (a === 'del') {           // Delete deletes where something can be deleted, and is Back everywhere else
    const ov = stack[stack.length - 1];
    const took = ov ? ov.actions && ov.actions('del') !== false : current && current.actions && current.actions('del') !== false;
    if (took) return;
    a = 'b';
  }
  if (a !== 'adjust' && a !== 'pan' && !(a === 'wheel' && v && v.phase === 'aim')) flashHint(a);
  const ov = stack[stack.length - 1];
  if (ov) {
    if (ov.actions && ov.actions(a, v) !== false) return;
    if (['up', 'down', 'left', 'right'].includes(a)) return navMove(a);
    if (a === 'a') return navPress();
    if (a === 'b') return closeOverlay();
    return;
  }
  if (current && current.actions && current.actions(a, v) !== false) return;
  if (['up', 'down', 'left', 'right'].includes(a)) return navMove(a);
  if (a === 'a') return navPress();
  if (a === 'b' && current.back) return current.back();
}
input.onKind((k) => { document.body.classList.toggle('touch', k === 'touch'); paintHints(); });

// hints along the bottom; tap one to do it
function paintHints() {
  const ov = stack[stack.length - 1];
  const list = (ov && ov.hints ? ov.hints() : ov ? [['a', 'Choose'], ['b', 'Back']] : current && current.hints ? current.hints() : []);
  hintsEl.replaceChildren(...list.map((x) => {
    if (x === '|') return h('span.sp');
    const [b, label, act] = x;
    const face = input.isFace(b);
    const btn = h('button.hint', {}, h(`span.key${face ? '.face.f' + b : ''}`, {}, input.glyph(b)), label);
    btn.dataset.b = b; btn.dataset.act = act || b;
    if (b === 'x') {
      btn.addEventListener('pointerdown', () => input.onAction && fireAct('peek', true));
      btn.addEventListener('pointerup', () => fireAct('peek', false));
      btn.addEventListener('pointerleave', () => fireAct('peek', false));
    } else if (act !== null) {
      btn.addEventListener('click', () => fireAct(act || b, b === 'y' ? { phase: 'open', sticky: true } : undefined));
    }
    return btn;
  }));
}
let dispatch;
function fireAct(a, v) { dispatch(a, v); }

// ---------- HOME: a light table for Edit with film, a safelit room for Shoot blind
const coverCache = new Map();
async function cover(dir, roll) {
  const key = `${dir}|${roll.saved || roll.developedAt || ''}`;
  if (coverCache.has(key)) return coverCache.get(key);
  const tries = roll.mode === 'larp' ? (roll.developed ? [`${dir}${SEP}.scans${SEP}0001.jpg`] : []) : [`${dir}${SEP}.cover.jpg`];
  let url = null;
  for (const p of tries) { try { url = URL.createObjectURL(new Blob([await api.readFile(p)], { type: 'image/jpeg' })); break; } catch {} }
  coverCache.set(key, url);
  return url;
}
async function scanUrls(dir, n) {
  const out = [];
  for (let i = 1; i <= n; i++) { try { out.push(URL.createObjectURL(new Blob([await api.readFile(`${dir}${SEP}.scans${SEP}${String(i).padStart(4, '0')}.jpg`)], { type: 'image/jpeg' }))); } catch { break; } }
  return out;
}
const PRINTS = [   // stand-ins until there's a roll to show
  'linear-gradient(180deg,#e9b77a 0%,#d98c52 45%,#6f7a45 46%,#4e5a30 100%)',
  'radial-gradient(40% 30% at 50% 38%,#d9a07a 0%,#b97e5c 60%,transparent 62%),linear-gradient(180deg,#8fb4d8 0%,#c9dcea 60%,#6b8a4a 61%)',
  'linear-gradient(180deg,#2f6fc8 0%,#9fcaf0 48%,#2f5a33 49%,#5f9a3a 100%)',
  'linear-gradient(180deg,#0b1222 0%,#1b2236 70%,#e2464688 71%,#141417 100%)',
];
const SPOTS = [['5%', '9%', -6, 40], ['47%', '4%', 4, 30], ['14%', '50%', 2, 41], ['55%', '52%', -3, 34]];
const TANK = `<svg viewBox="0 0 150 190" aria-hidden="true"><rect x="18" y="0" width="114" height="34" rx="8" fill="#2a1512"/><rect x="58" y="-4" width="34" height="12" rx="4" fill="#3a1e18"/><rect x="10" y="30" width="130" height="160" rx="14" fill="#1c0f0d"/><rect x="10" y="70" width="130" height="10" fill="#2c1714"/><rect x="10" y="150" width="130" height="10" fill="#2c1714"/></svg>`;
function Home() {
  let rolls = [];
  return {
    title: [],
    mount(root) {
      const table = h('div.scene.lighttable', {}, ...PRINTS.map((bg, i) => h('div.print', { style: { left: SPOTS[i][0], top: SPOTS[i][1], width: `${SPOTS[i][3]}%`, '--rot': `${SPOTS[i][2]}deg`, background: bg, animationDelay: `${i * 60}ms` } })),
        h('div.loupe'));
      const nowIn = h('div.nowin');
      const grain = h('button.mode.grain', { nav: true, class: 'mode grain want', onclick: () => go(Importer('grain')) },
        table, nowIn,
        h('div.cap', {}, h('div.kick', {}, 'See every frame as you go'), h('h2', {}, 'Edit with film'), h('p', {}, 'Bring in a roll, try films on it and fine-tune each frame before you print.')));
      const shelf = h('div.loaded');
      const tag = h('div.waiting');
      const larp = h('button.mode.larp', { nav: true, onclick: () => go(LarpLoad()) },
        h('div.scene.safelight', {}, h('div.lamp'), h('div.bench'), shelf, Object.assign(h('div.tank'), { innerHTML: TANK }), tag),
        h('div.cap', {}, h('div.kick', {}, 'No peeking until it’s developed'), h('h2', {}, 'Shoot blind'), h('p', {}, 'Load a film, import without looking and see the roll when it comes out of the tank.')));
      const recent = h('div.recent', {}, h('div.empty', {}, 'Loading rolls…'));
      root.append(h('div.home', {}, grain, larp, h('div.side', {},
        h('h3', {}, 'Your rolls'), recent,
        h('div.row3', {},
          h('button.btn.small', { nav: true, onclick: () => openOverlay(SettingsSheet()) }, 'Settings'),
          h('button.btn.small', { nav: true, onclick: () => openOverlay(UpdateSheet()) }, 'Updates'),
          h('button.btn.small', { nav: true, onclick: () => openOverlay(CreditsSheet()) }, 'Credits')))));
      if (SETTINGS.updateWaiting) setTimeout(() => markUpdate(SETTINGS.updateWaiting), 0);
      api.rolls().then(async (r) => {
        rolls = r;
        const items = (dir, roll) => [['Open', () => openRoll(dir, roll)], ['Show in folder', () => api.open(dir)], [`Delete ${roll.name}…`, () => deleteRoll(dir, roll, () => go(Home())), true]];
        const thumbOf = (dir, roll) => {
          const t = h('span.rthumb');
          if (roll.mode === 'larp' && !roll.developed) t.append(canImg(byKey(roll.stock), 'can-img tiny'));
          else if (roll.mode === 'larp') { t.classList.add('strip'); scanUrls(dir, 3).then((u) => t.append(...u.map((src) => h('img', { src, alt: '' })))); }
          else { t.classList.add('cover'); cover(dir, roll).then((src) => { if (src) t.append(h('img', { src, alt: '' })); else t.append(canImg(byKey(roll.stock), 'can-img tiny')); }); }
          return t;
        };
        recent.replaceChildren(...(r.length ? r.slice(0, 30).map(({ dir, roll }, n) => h('div.rollwrap', { style: { animationDelay: `${Math.min(n, 8) * 35}ms` } }, h('button.rollrow', { nav: true, 'data-dir': dir, onclick: () => openRoll(dir, roll), oncontextmenu: (e) => popAt(items(dir, roll), e) },
          thumbOf(dir, roll),
          h('span.n', {}, roll.name), h(`span.t${roll.mode === 'larp' ? '.larp' : ''}`, {}, roll.mode === 'larp' ? 'Shoot blind' : 'Edit'),
          h('span.m', {}, `${byKey(roll.stock).short} · ${roll.frames ? roll.frames.length : 0} ${roll.mode === 'larp' && !roll.developed ? 'shots · waiting' : 'frames'}`)),
          h('button.more', { title: 'More', 'aria-label': `More for ${roll.name}`, onclick: (e) => popAt(items(dir, roll), e) }, '⋯'))) :
          [h('div.empty', {}, 'No rolls yet. Pick a side to bring one in.')]));
        // the light table: your latest frames, where there are some
        const edits = r.filter((x) => x.roll.mode !== 'larp' || x.roll.developed).slice(0, 4);
        const urls = (await Promise.all(edits.map((x) => cover(x.dir, x.roll)))).filter(Boolean);
        const prints = table.querySelectorAll('.print');
        urls.forEach((u, i) => { prints[i].style.background = `#ddd center / cover url(${u})`; });
        const lastEdit = r.find((x) => x.roll.mode !== 'larp');
        if (lastEdit) nowIn.replaceChildren(canImg(byKey(lastEdit.roll.stock), 'can-img tiny'), h('span', {}, `${lastEdit.roll.name} in ${byKey(lastEdit.roll.stock).name}`));
        else nowIn.remove();
        // the safelit room: the roll in the tank, or the last film you loaded
        const waiting = r.find((x) => x.roll.mode === 'larp' && !x.roll.developed);
        const lastBlind = waiting || r.find((x) => x.roll.mode === 'larp');
        const film = lastBlind ? byKey(lastBlind.roll.stock) : byKey(SETTINGS.lastFilm?.stock || 'portra400') || STOCKS[0];
        shelf.append(canImg(film, 'can-img'));
        if (waiting) tag.textContent = `${waiting.roll.name} · ${waiting.roll.frames.length} shots, not developed`; else tag.remove();
      });
    },
    hints: () => [['dpad', 'Move', null], ['a', 'Open'], '|', ['menu', 'Menu', 'menu']],
    cmd(id) {
      if (id !== 'delete') return false;
      const dir = screenEl.querySelector('.rollrow.focus')?.dataset.dir, hit = dir && rolls.find((x) => x.dir === dir);
      if (hit) deleteRoll(hit.dir, hit.roll, () => go(Home())); else toast('Highlight a roll first.');
    },
    actions(a) {
      if (a === 'del') { const dir = screenEl.querySelector('.rollrow.focus')?.dataset.dir; if (!dir) return false; return this.cmd('delete'); }
      if (a === 'menu') {
        const dir = screenEl.querySelector('.rollrow.focus')?.dataset.dir;
        const hit = dir && rolls.find((x) => x.dir === dir);
        openOverlay(Menu('Larproom', [
          ...(hit ? [[`Open ${hit.roll.name}`, () => openRoll(hit.dir, hit.roll)], [`Delete ${hit.roll.name}…`, () => deleteRoll(hit.dir, hit.roll, () => go(Home()))]] : []),
          ['Open the Rolls folder', () => api.open(INFO.rolls)],
          ['Quit', () => api.quit()],
        ]));
        return;
      }
      return false;
    },
  };
}
function openRoll(dir, roll) {
  if (roll.mode === 'larp') go(roll.developed ? LarpResults(dir, roll) : LarpDevelop(dir, roll));
  else go(GrainLab(dir, roll));
}

// ---------- IMPORT (Edit with film shows what's on the card; Shoot blind only counts it)
function Importer(mode, film) {
  const larp = mode === 'larp';
  let cards = null, picked = new Set();
  const days = [];      // { key, label, files, fresh }
  let body;
  function group() {
    days.length = 0;
    for (const c of cards) {
      const by = new Map();
      for (const f of c.files) {
        const d = new Date(f.mtime); const k = `${c.root}|${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
        if (!by.has(k)) by.set(k, { key: k, card: c.name, label: dayText(f.mtime), files: [], fresh: 0 });
        const g = by.get(k); g.files.push(f); if (!f.imported) g.fresh++;
      }
      days.push(...[...by.values()].reverse());
    }
    picked = new Set(days.filter((d) => d.fresh).map((d) => d.key));
  }
  function paint() {
    body.replaceChildren();
    if (!cards) { body.append(h('div.card', {}, 'Looking for a memory card…')); return; }
    if (!cards.length) body.append(h('div.card', {}, h('div.ttl', {}, 'No card found'), h('div', { style: { color: 'var(--dim)' } }, 'Put a card in (it needs a DCIM folder), then look again. Or bring in a folder from this computer.')));
    for (const c of cards) {
      const ds = days.filter((d) => d.key.startsWith(c.root + '|'));
      body.append(h('div.card', {}, h('div.ttl', {}, c.name, h('span', {}, `${c.files.length} RAW files`)),
        ...ds.map((d) => h(`button.day${picked.has(d.key) ? '.on' : ''}${d.fresh || picked.has(d.key) ? '' : '.none'}`, { nav: true, onclick: () => { picked.has(d.key) ? picked.delete(d.key) : picked.add(d.key); paintKeep(); } },
          h('span', {}, d.label), h('span.c', {}, dayNote(d)),
          h('span.box', {}, picked.has(d.key) ? '✓' : '')))));
    }
    const n = chosen().length;
    body.append(h('div.row3', { style: { gridTemplateColumns: '2fr 1fr 1fr', padding: 0 } },
      h('button.btn.primary', { nav: true, class: 'btn primary want', disabled: !n, onclick: () => n && importCard() }, n ? `Bring in ${n} ${larp ? 'exposures' : 'photos'}` : 'Pick a day'),
      h('button.btn', { nav: true, onclick: importFolder }, 'Folder or photos'),
      h('button.btn', { nav: true, onclick: scan }, 'Look again')));
  }
  // a day with new photos brings in just the new ones; a day that's all in already brings them all in again
  const take = (d) => (d.fresh ? d.files.filter((f) => !f.imported) : d.files);
  const chosen = () => days.filter((d) => picked.has(d.key)).flatMap(take).sort((a, b) => a.mtime - b.mtime || a.name.localeCompare(b.name));
  function dayNote(d) {
    const rolls = [...new Set(d.files.filter((f) => f.importedIn).map((f) => f.importedIn))];
    const where = rolls.length ? ` in ${rolls.slice(0, 2).join(', ')}${rolls.length > 2 ? '\u2026' : ''}` : '';
    if (!d.fresh) return picked.has(d.key) ? `all ${d.files.length} again (already${where})` : `${d.files.length} already${where}`;
    if (larp) return `${d.fresh} new exposures`;
    return `${d.fresh} new${d.files.length > d.fresh ? ` \u00B7 ${d.files.length - d.fresh} already${where}` : ''}`;
  }
  function paintKeep() { const i = [...body.querySelectorAll('[data-nav]')].indexOf(body.querySelector('.focus')); paint(); const all = body.querySelectorAll('[data-nav]'); setFocus(all[Math.max(0, i)]); }
  async function scan() { cards = null; paint(); cards = await api.cards(); group(); paint(); focusFirst(body); }
  function meta() {
    return larp ? { mode: 'larp', stock: film.stock, push: film.push, date: film.date, wb: 'film', border: 'strip', crop: 'orig', halation: 1, scan: SETTINGS.scan || 'neutral', developed: false }
      : { mode: 'grain', stock: SETTINGS.lastStock || STOCKS[0].key, push: 0, date: false, wb: 'shot', border: 'none', crop: 'orig', halation: 1, scan: 'neutral' };
  }
  async function make(files, copy) {
    const prog = openOverlay(larp ? RollProgress('wind', `${files.length} exposures`, byKey(film.stock)) : Progress(copy ? 'Copying from the card' : 'Making the roll', `${files.length} files`));
    const off = api.onProgress((p) => prog.set(p.done / p.of, `${p.done} of ${p.of}`));
    try {
      const { dir, roll } = await api.newRoll(meta(), files, copy);
      off(); closeOverlay();
      if (larp) go(LarpDevelop(dir, roll, true)); else openRoll(dir, roll);
    } catch (e) { off(); closeOverlay(); toast('Import failed: ' + e.message, 5000); }
  }
  function importCard() {
    make(chosen(), true);
  }
  async function importFolder() {
    const r = await api.pickFolder();
    if (!r) return;
    if (!r.files.length) { toast('No RAW photos in that pick.'); return; }
    make(r.files, false);
  }
  return {
    larp, title: [larp ? 'Shoot blind' : 'Edit with film', larp ? 'Load the camera' : 'Bring in a roll'],
    mount(root) {
      body = h('div');
      root.append(h('div.pageform', {}, h('h1', {}, larp ? 'What did you shoot?' : 'Bring in a roll'),
        h('p.sub', {}, larp ? `Film loaded: ${byKey(film.stock).brand} ${byKey(film.stock).name}${film.push ? `, ${fmtPush(film.push).toLowerCase()}` : ''}. Pick the days to develop. You won't see them until they come out of the tank.`
          : 'Photos on your card, by the day they were taken. Days with new photos are picked for you. A day that\u2019s already in a roll can still be picked to bring it in again. Photos from a card are copied into the roll; photos from a folder stay where they are.'),
        body));
      scan();
    },
    hints: () => [['dpad', 'Move', null], ['a', 'Choose'], ['b', 'Back'], '|', ['view', 'Folder or photos', 'view']],
    actions(a) { if (a === 'view') { importFolder(); return; } return false; },
    back: () => go(larp ? LarpLoad(film) : Home()),
  };
}
function Progress(title, sub) {
  let bar, txt;
  return {
    modal: true,
    mount(el) { bar = h('i'); txt = h('p.sub', {}, sub || ''); el.append(h('div.sheet', {}, h('h2', {}, title), h('div.bar', {}, bar), txt)); },
    set(f, t) { bar.style.width = `${Math.round(f * 100)}%`; if (t) txt.textContent = t; },
    hints: () => [],
    actions: () => true,
  };
}

// ---------- darkroom rituals: small animated scenes with changing titles (the Shoot blind side only; the editor stays plain)
function cycle(el, lines, every = 1500) {
  let i = 0; el.textContent = lines[0];
  const t = setInterval(() => { i = (i + 1) % lines.length; el.textContent = lines[i]; replay(el, 'titleIn'); }, every);
  return () => clearInterval(t);
}
const RITUAL_LINES = {
  wind: ['Winding on…', 'Exposing frame by frame…', 'Checking the light meter…', 'Advancing the film…'],
  print: ['Warming up the enlarger…', 'Dodging and burning…', 'Into the stop bath…', 'Hanging prints to dry…'],
};
function RollProgress(kind, sub, stock) {
  const CELLS = 14;
  let txt, ttl, stop, cells, stage, lcd, phase = -1, lever, reveal, last = -1;
  // loading the roll in is shown as the film going into the camera, and it only moves as fast as the real import does
  const PHASES = [[0, 'Opening the back'], [0.04, 'Dropping in the canister'], [0.15, 'Threading the leader'], [0.35, 'Winding on'], [0.97, 'Closing the back']];
  return {
    modal: true,
    mount(el) {
      ttl = h('h2.rtitle'); txt = h('p.sub', {}, sub || '');
      if (kind === 'wind') {
        lcd = h('b', {}, '0');
        stage = h('div.ld.cam', {}, h('div.ld-svg'), h('div.ld-can', {}, canImg(stock, 'can-img')), h('div.ld-door', {}, h('span', {}, 'LARPROOM')), h('div.ld-lcd', {}, lcd));
        stage.firstChild.innerHTML = cameraSVG(); lever = stage.querySelector('.cm-lever'); reveal = stage.querySelector('.cm-reveal'); last = -1;
        ttl.textContent = PHASES[0][1];
        el.append(h('div.sheet.ritual', {}, ttl, stage, txt));
        return;
      }
      stage = h('div.ld.pr', {}); stage.innerHTML = printSVG(CELLS); cells = [...stage.querySelectorAll('.pc')];
      el.append(h('div.sheet.ritual', {}, ttl, stage, txt));
      stop = cycle(ttl, RITUAL_LINES[kind]);
    },
    set(f, t) {
      if (t) txt.textContent = t;
      if (kind === 'wind') {
        stage.style.setProperty('--p', f);
        reveal.setAttribute('width', String(Math.round(Math.min(1, f / 0.35) * 290)));
        stage.classList.toggle('shut', f >= 0.97);
        const n = parseInt(t, 10); if (n >= 0) { lcd.textContent = String(n); if (n !== last) { last = n; replay(lever, 'flick'); } }
        let at = 0; PHASES.forEach(([p], i) => { if (f >= p) at = i; });
        if (at !== phase) { phase = at; ttl.textContent = PHASES[at][1]; replay(ttl, 'titleIn'); sfx('click'); }
        return;
      }
      const n = Math.floor(f * CELLS);
      stage.style.setProperty('--q', f >= 1 ? 1 : (f * CELLS) % 1);
      cells.forEach((c, i) => c.classList.toggle('lit', i < n));
    },
    closed() { if (stop) stop(); },
    hints: () => [],
    actions: () => true,
  };
}

// ---------- GRAIN LAB
function GrainLab(dir, roll) {
  const frames = roll.frames || [];
  let idx = 0, setting = 0, zoom = 1, pan = { x: 0, y: 0 }, peek = false;
  let canvas, badge, busy, strip, shelf, panel, stockIdx = Math.max(0, STOCKS.findIndex((s) => s.key === roll.stock));
  let shown = null, original = null, rendering = false, again = false, saveT, fade = false, ghost;
  const thumbs = new Map();
  const SETTINGS_LIST = [
    { name: 'Exposure', get: () => frames[idx]?.ev || 0, set: (v) => { frames[idx].ev = Math.round(clamp(v, -3, 3) * 100) / 100; }, min: -3, max: 3, speed: 2.2, fmt: fmtEV, ticks: ['−3', '0', '+3'] },
    { name: 'Push / Pull', get: () => roll.push || 0, set: (v) => { roll.push = clamp(Math.round(v), -2, 3); }, min: -2, max: 3, step: 1, fmt: fmtPush, ticks: ['−2', '0', '+3'] },
    { name: 'Halation', get: () => roll.halation ?? 1, set: (v) => { roll.halation = Math.round(clamp(v, 0, 2) * 100) / 100; }, min: 0, max: 2, speed: 1.4, fmt: (v) => (v === 1 ? 'As the stock' : `${Math.round(v * 100)}%`), ticks: ['Off', 'Stock', '2×'] },
  ];
  let stepAcc = 0;
  const stock = () => STOCKS[stockIdx];
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => api.saveRoll(dir, roll), 400); };

  async function draw() {
    if (!frames.length) return;
    if (rendering) { again = true; return; }
    rendering = true; busy.classList.add('on');
    const i = idx, f = frames[i];
    try {
      const file = framePath(dir, f);
      if (peek) {
        if (!original || original.i !== i || original.wb !== roll.wb) {
          const r = await lab.developPreview(file, roll, f, stock(), { original: true });
          original = { i, wb: roll.wb, canvas: lab.toCanvas(r), meta: r.meta };
        }
        paint(render.shape(original.canvas, f.rot || 0, 'orig'));
      } else {
        const r = await lab.developPreview(file, roll, f, stock());
        const when = r.meta.timestamp && +r.meta.timestamp > 0 ? r.meta.timestamp : f.time;
        shown = render.finish(lab.toCanvas(r), f, i, roll, stock(), when);
        if (fade && !REDUCED && canvas.width) crossfade();
        fade = false;
        paint(shown);
      }
      badge.textContent = peek ? 'Original' : `${i + 1} / ${frames.length} · ${f.name}`;
      badge.classList.toggle('on', peek);
    } catch (e) {
      console.error(e);
      badge.textContent = e.message;
    }
    rendering = false; busy.classList.remove('on');
    if (again) { again = false; draw(); }
  }
  // keep what was on screen on a canvas above, then let it fade off the new one
  function crossfade() {
    ghost.width = canvas.width; ghost.height = canvas.height;
    ghost.getContext('2d').drawImage(canvas, 0, 0);
    ghost.classList.remove('go'); ghost.style.opacity = 1; void ghost.offsetWidth;
    ghost.classList.add('go'); ghost.style.opacity = 0;
  }
  function paint(src) {
    const dpr = devicePixelRatio || 1;
    const W = canvas.clientWidth * dpr, H = canvas.clientHeight * dpr;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const g = canvas.getContext('2d');
    g.fillStyle = '#070606'; g.fillRect(0, 0, W, H);
    const fit = Math.min((W - 40 * dpr) / src.width, (H - 40 * dpr) / src.height);
    const s = fit * zoom, w = src.width * s, hh = src.height * s;
    pan.x = clamp(pan.x, -Math.max(0, (w - W) / 2), Math.max(0, (w - W) / 2));
    pan.y = clamp(pan.y, -Math.max(0, (hh - H) / 2), Math.max(0, (hh - H) / 2));
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, (W - w) / 2 + pan.x, (H - hh) / 2 + pan.y, w, hh);
  }

  // the roll is the same continuous strip here; the big preview above is the frame under the camera
  const bmps = new Map();
  async function getThumb(j) {
    if (bmps.has(j)) return bmps.get(j);
    const p = (async () => {
      const { url, meta } = await lab.thumbnail(framePath(dir, frames[j]));
      thumbs.set(j, { url, flip: meta.flip });
      if (!url) return null;
      const img = new Image(); img.src = url; await img.decode();
      return { img, flip: meta.flip };
    })().catch(() => { thumbs.set(j, { url: null }); return null; });
    bmps.set(j, p);
    return p;
  }
  async function cell(j) {
    const t = await getThumb(j), f = frames[j];
    let src = new OffscreenCanvas(520, 347);
    if (t) {
      const turn = (({ 3: 180, 5: -90, 6: 90 }[t.flip] || 0) + (f.rot || 0) + 360) % 360;
      const k = Math.min(1, 520 / Math.max(t.img.naturalWidth, t.img.naturalHeight));
      const w = Math.round(t.img.naturalWidth * k), hh = Math.round(t.img.naturalHeight * k), sw = turn % 180 ? hh : w, sh = turn % 180 ? w : hh;
      src = new OffscreenCanvas(sw, sh);
      const g = src.getContext('2d'); g.translate(sw / 2, sh / 2); g.rotate(turn * Math.PI / 180); g.drawImage(t.img, -w / 2, -hh / 2, w, hh);
    }
    const c = render.stripFrame(src, j, stock(), { push: roll.push, hole: true, marks: { [j]: { rating: 0, keep: f.mark === 'fav', cut: f.mark === 'skip' } } });
    const cv = h('canvas', { width: c.width, height: c.height }); cv.getContext('2d').drawImage(c, 0, 0); return cv;
  }
  const blankCell = (kind) => { const c = render.stripFrame(new OffscreenCanvas(520, 347), 0, stock(), { hole: true, blank: true, tail: kind === 'tail' }); const cv = h('canvas', { width: c.width, height: c.height }); cv.getContext('2d').drawImage(c, 0, 0); return cv; };
  let reT;
  const refreshThumb = () => { clearTimeout(reT); reT = setTimeout(() => { if (st) st.each((i) => st.redraw(i)); }, 120); };
  let st = null;
  function markCur() { if (st && st.index !== idx) st.to(idx); }

  async function paintShelf() {
    shelf.replaceChildren(...STOCKS.map((s, i) => {
      return h('button.chip', { onclick: () => toStock(i), oncontextmenu: (e) => popAt([
        [`Load ${s.name}`, () => toStock(i)],
        [isPinned(s.key) ? 'Unpin' : 'Pin to the door', () => togglePin(s.key)],
      ], e) }, canImg(s), h('span.tx', {}, h('span.nm', {}, s.short), h('span.is', {}, `${s.iso} · ${s.process}`)));
    }));
    markStock();
  }
  function markStock() {
    [...shelf.children].forEach((c, i) => c.classList.toggle('cur', i === stockIdx));
    shelf.children[stockIdx]?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' });
  }
  let cardKey = null;
  function paintPanel() {
    const s = stock();
    let card;
    panel.replaceChildren(
      card = h('div.stockcard', {}, h('div.top', {}, canImg(s, 'can-img incard'), h('div', {}, h('div.b', {}, s.brand), h('div.n', {}, s.name))), h('div.d', {}, s.note),
        h('div.p', {}, h('span.pill', {}, `ISO ${s.iso}`), h('span.pill', {}, s.process), s.balance === 3200 ? h('span.pill', {}, 'Tungsten') : null, s.slide ? h('span.pill', {}, 'Slide') : null)),
      ...SETTINGS_LIST.map((st, i) => {
        const v = st.get(), f = (v - st.min) / (st.max - st.min);
        const knob = h('span.knob', { style: { left: `${f * 100}%` } });
        const zero = h('span.zero', { style: { left: `${((st.name === 'Halation' ? 1 : 0) - st.min) / (st.max - st.min) * 100}%` } });
        const track = h('div.track', {}, zero, knob, h('div.ticks', {}, ...st.ticks.map((t) => h('span', {}, t))));
        const drag = (e) => { const r = track.getBoundingClientRect(); st.set(st.min + clamp((e.clientX - r.left) / r.width, 0, 1) * (st.max - st.min)); setting = i; changed(i); };
        track.addEventListener('pointerdown', (e) => { track.setPointerCapture(e.pointerId); drag(e); track.onpointermove = drag; });
        track.addEventListener('pointerup', () => { track.onpointermove = null; });
        return h(`div.set${i === setting ? '.cur' : ''}`, { onclick: () => { setting = i; paintPanel(); } }, h('div.h', {}, st.name, h('b.num', {}, st.fmt(v))), track);
      }),
      h('div.looks', {},
        h('span.pill', {}, `Crop ${roll.crop === 'orig' ? 'as shot' : roll.crop}`),
        h('span.pill', {}, { none: 'No border', white: 'White print', strip: 'Film strip' }[roll.border]),
        roll.date ? h('span.pill', {}, 'Date stamp') : null,
        h('span.pill', {}, { shot: 'WB as shot', film: 'WB: film', tungsten: 'WB: tungsten' }[roll.wb])),
    );
    if (cardKey !== s.key) { if (cardKey) replay(card, 'swap'); cardKey = s.key; }
  }
  function changed(i) { save(); paintPanel(); if (i === 1) refreshThumb(); draw(); }
  function toFrame(i, fromStrip) {
    if (!frames.length) return;
    idx = clamp(i, 0, frames.length - 1); zoom = 1; pan = { x: 0, y: 0 }; original = null; fade = true;
    if (!fromStrip) markCur(); paintPanel(); draw();
  }
  // the fridge shows the frame you're on, in whichever film you're looking at
  function openFridge() {
    openOverlay(StockBrowser(roll.stock, (k) => toStock(STOCKS.findIndex((s) => s.key === k)), frames.length ? async (k, cv) => {
      const f = frames[idx];
      const r = await lab.developPreview(framePath(dir, f), roll, f, byKey(k));
      const c = render.shape(lab.toCanvas(r), f.rot || 0, roll.crop || 'orig');
      const W = cv.clientWidth * (devicePixelRatio || 1), H = cv.clientHeight * (devicePixelRatio || 1);
      cv.width = W; cv.height = H;
      const g = cv.getContext('2d'), sc = Math.max(W / c.width, H / c.height);
      g.drawImage(c, (W - c.width * sc) / 2, (H - c.height * sc) / 2, c.width * sc, c.height * sc);
    } : null));
  }
  function toStock(i) {
    stockIdx = (i + STOCKS.length) % STOCKS.length;
    roll.stock = stock().key; SETTINGS.lastStock = roll.stock; saveSettings();
    input.rumble(0.18, 0, 25);
    markStock(); save(); paintPanel(); fade = true; draw(); refreshThumb();
  }

  const wheelSlots = () => [
    { ic: '▦', name: 'Shelf', v: stock().short, run: () => openFridge() },
    { ic: '★', name: 'Pinned', v: `${(SETTINGS.pinned || []).length} stocks`, run: () => {
      const p = SETTINGS.pinned || [];
      if (!p.length) { toast('No pinned stocks yet. Pin some from the shelf.'); return; }
      openOverlay(Picker('Pinned stocks', p.map((k) => [k, `${byKey(k).brand} ${byKey(k).name}`]), roll.stock, (k) => toStock(STOCKS.findIndex((s) => s.key === k))));
    } },
    { ic: '✂', name: 'Crop', v: roll.crop === 'orig' ? 'As shot' : roll.crop, run: () => openOverlay(Picker('Crop', [['orig', 'As shot'], ['3:2', '3:2'], ['4:5', '4:5'], ['1:1', '1:1 square'], ['9:16', '9:16']], roll.crop, (v) => { roll.crop = v; changed(); }, 'Follows the way the frame is turned.')) },
    { ic: '↻', name: 'Rotate', v: `${frames[idx]?.rot || 0}°`, run: () => openOverlay(Picker('Rotate this frame', [['90', 'Turn right'], ['-90', 'Turn left'], ['180', 'Turn over'], ['0', 'As the camera saved it']], null, (v) => {
      const f = frames[idx]; f.rot = v === '0' ? 0 : (((f.rot || 0) + +v) % 360 + 360) % 360; refreshThumb(idx); changed();
    })) },
    { ic: '▢', name: 'Borders', v: { none: 'None', white: 'White print', strip: 'Film strip' }[roll.border], run: () => openOverlay(Picker('Borders', [['none', 'None'], ['white', 'White print'], ['strip', 'Film strip']], roll.border, (v) => { roll.border = v; changed(); })) },
    { ic: '③', name: 'Date stamp', v: roll.date ? 'On' : 'Off', run: () => openOverlay(Picker('Date stamp', [['on', 'On, orange in the corner'], ['off', 'Off']], roll.date ? 'on' : 'off', (v) => { roll.date = v === 'on'; changed(); })) },
    { ic: '☀', name: 'White balance', v: { shot: 'As shot', film: 'Film', tungsten: 'Tungsten' }[roll.wb], run: () => openOverlay(Picker('White balance', [['shot', 'As shot', 'What the camera set'], ['film', 'Film stock', stock().balance === 3200 ? 'Tungsten film: daylight goes blue' : 'Daylight film: indoor light goes warm'], ['tungsten', 'Tungsten', 'Fixed at 3200K']], roll.wb, (v) => { roll.wb = v; original = null; changed(); })) },
    { ic: '⚑', name: 'Mark', v: { fav: 'Favorite', skip: 'Skip' }[frames[idx]?.mark] || 'None', run: () => openOverlay(Picker('Mark this frame', [['fav', '★ Favorite'], ['skip', '✕ Skip when developing'], ['none', 'No mark']], frames[idx]?.mark || 'none', (v) => { frames[idx].mark = v === 'none' ? null : v; refreshThumb(idx); save(); })) },
  ];

  function developRoll() {
    const todo = frames.map((f, i) => [f, i]).filter(([f]) => f.mark !== 'skip');
    openOverlay(Confirm('Develop the roll?', `${todo.length} frames on ${stock().brand} ${stock().name}${roll.push ? `, ${fmtPush(roll.push).toLowerCase()}` : ''}, full size, into ${roll.name}/Developed. Skipped frames stay out.`, 'Develop', async () => {
      const prog = openOverlay(Progress('Developing', `0 of ${todo.length}`));
      const out = `${dir}${SEP}Developed`;
      let n = 0;
      try {
        const st = stock(), t0 = performance.now();
        await lab.runLanes(todo, async ([f, i], lane) => {
          const r = await lab.developFull(framePath(dir, f), roll, f, st, {}, lane);
          const when = r.meta.timestamp && +r.meta.timestamp > 0 ? r.meta.timestamp : f.time;
          let c = render.finish(lab.toCanvas(r), f, i, roll, st, when);
          c = sized(c);
          const base = f.name.replace(/\.[^.]+$/, '');
          await api.writeFile(`${out}${SEP}${base} ${st.short}.jpg`, await render.jpeg(c, (SETTINGS.quality || 92) / 100));
          n++;
          prog.set(n / todo.length, `${n} of ${todo.length}${eta(t0, n, todo.length)}`);
        });
        closeOverlay();
        openOverlay(Confirm('Developed', `${n} frames are in ${roll.name}/Developed.`, 'Show the folder', () => api.open(out), 'Done'));
      } catch (e) { closeOverlay(); toast('Developing stopped: ' + e.message, 6000); }
    }));
  }

  return {
    title: ['Edit with film', roll.name],
    mount(root) {
      canvas = h('canvas'); ghost = h('canvas.ghost'); badge = h('div.badge'); busy = h('div.busy');
      const view = h('div.view', {}, canvas, ghost, badge, busy);
      view.addEventListener('dblclick', () => this.actions('zoom'));
      let drag = null;
      view.addEventListener('pointerdown', (e) => { if (zoom > 1) { drag = { x: e.clientX, y: e.clientY }; view.setPointerCapture(e.pointerId); } });
      view.addEventListener('pointermove', (e) => { if (drag) { pan.x += (e.clientX - drag.x) * devicePixelRatio; pan.y += (e.clientY - drag.y) * devicePixelRatio; drag = { x: e.clientX, y: e.clientY }; if (shown) paint(peek && original ? original.canvas : shown); } });
      view.addEventListener('pointerup', () => { drag = null; });
      st = createStrip({ n: frames.length, leader: 2, tail: true, start: 0, stage: 'band', cell: (i) => cell(i), blank: (k) => blankCell(k),
        onIndex: (i) => { if (i !== idx) toFrame(i, true); }, onTap: (i) => { st.to(i); } });
      strip = h('div.filmstrip.sband', {}, st.el); shelf = h('div.shelf'); panel = h('div.panel');
      root.append(h('div.lab', {}, h('div.left', {}, view, strip, shelf), panel));
      paintShelf(); paintPanel();
      new ResizeObserver(() => { if (shown) paint(shown); }).observe(view);
      if (!frames.length) badge.textContent = 'This roll has no frames.';
      draw();
    },
    leave() {
      if (st) st.destroy();
      clearTimeout(saveT); api.saveRoll(dir, roll);
      if (shown) {                                              // a small print of where you left off, for the light table at home
        const k = Math.min(1, 640 / Math.max(shown.width, shown.height));
        const c = new OffscreenCanvas(Math.round(shown.width * k), Math.round(shown.height * k));
        c.getContext('2d').drawImage(shown, 0, 0, c.width, c.height);
        render.jpeg(c, 0.85).then((b) => api.writeFile(`${dir}${SEP}.cover.jpg`, b)).catch(() => {});
      }
    },
    cmd(id) {
      if (id === 'export') return developRoll();
      if (id === 'delete') return deleteRoll(dir, roll, () => { clearTimeout(saveT); current.leave = null; go(Home()); });
      if (id === 'fridge') return openFridge();
      return false;
    },
    hints: () => [['leftright', 'Frame', null], ['updown', 'Setting', null], ['trig', 'Adjust', null], ['bumpers', 'Stock', null], ['y', 'Wheel'], ['x', 'Original'], '|', ['view', 'Roll'], ['menu', 'Menu']],
    actions(a, v) {
      if (a === 'left') return toFrame(idx - 1);
      if (a === 'right') return toFrame(idx + 1);
      if (a === 'up') { setting = (setting + SETTINGS_LIST.length - 1) % SETTINGS_LIST.length; return paintPanel(); }
      if (a === 'down') { setting = (setting + 1) % SETTINGS_LIST.length; return paintPanel(); }
      if (a === 'lb') return toStock(stockIdx - 1);
      if (a === 'rb') return toStock(stockIdx + 1);
      if (a === 'adjust') {
        const st = SETTINGS_LIST[setting];
        if (!frames.length) return;
        if (st.step) {
          stepAcc += v * 2.2;
          if (Math.abs(stepAcc) >= 1) { st.set(st.get() + Math.sign(stepAcc)); stepAcc = 0; changed(setting); }
        } else { st.set(st.get() + v * st.speed); changed(setting); }
        return;
      }
      if (a === 'peek') { if (peek !== v) { peek = v; draw(); } return; }
      if (a === 'zoom') { zoom = zoom > 1 ? 1 : 2.5; pan = { x: 0, y: 0 }; if (shown) paint(peek && original ? render.shape(original.canvas, frames[idx].rot || 0) : shown); return; }
      if (a === 'pan') { if (zoom > 1 && shown) { pan.x -= v.dx * 1400; pan.y -= v.dy * 1400; paint(shown); } return; }
      if (a === 'wheel') { if (v.phase === 'open') openOverlay(Wheel(wheelSlots(), v.sticky)); return; }
      if (a === 'view') { openOverlay(RollGrid(frames, thumbs, idx, (i) => toFrame(i))); return; }
      if (a === 'menu') {
        openOverlay(Menu('Edit with film', [
          ['Develop roll…', developRoll],
          [`Scan style: ${{ neutral: 'Neutral', warm: 'Warm & soft', cool: 'Cool & crisp' }[roll.scan || 'neutral']}`, () => openOverlay(Picker('Scan style', [['neutral', 'Neutral'], ['warm', 'Warm & soft'], ['cool', 'Cool & crisp']], roll.scan || 'neutral', (s) => { roll.scan = s; changed(); }))],
          ['Settings', () => openOverlay(SettingsSheet())],
          ['Home', () => go(Home())],
          [`Delete ${roll.name}\u2026`, () => deleteRoll(dir, roll, () => { clearTimeout(saveT); current.leave = null; go(Home()); })],
        ]));
        return;
      }
      if (a === 'b') return go(Home());
      if (a === 'a') return;
      return false;
    },
  };
}
function eta(t0, n, total) {
  if (n < 2 || n >= total) return '';
  const left = ((performance.now() - t0) / n) * (total - n) / 1000;
  return left < 60 ? ` \u00B7 under a minute left` : ` \u00B7 about ${Math.round(left / 60)} min left`;
}
function sized(c) {
  const max = SETTINGS.size === 'web' ? 2048 : 0;
  if (!max || Math.max(c.width, c.height) <= max) return c;
  const s = max / Math.max(c.width, c.height);
  const o = new OffscreenCanvas(Math.round(c.width * s), Math.round(c.height * s));
  const g = o.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, o.width, o.height);
  return o;
}

// ---------- deleting a roll
function deleteRoll(dir, roll, after) {
  const n = roll.frames ? roll.frames.length : 0;
  const copied = (roll.frames || []).some((f) => !/^([a-zA-Z]:[\\/]|\/)/.test(f.file));
  openOverlay(Confirm(`Delete ${roll.name}?`, copied
    ? `This moves the roll to the Trash: the ${n} RAW copies in it and anything developed from it. The photos on your card aren\u2019t touched, and they can be brought in again.`
    : `This moves the roll and anything developed from it to the Trash. The ${n} photos in the folder you brought them in from aren\u2019t touched.`,
  'Delete roll', async () => {
    try {
      const how = await api.deleteRoll(dir);
      toast(how === 'trash' ? `${roll.name} is in the Trash.` : `${roll.name} is deleted.`);
      after();
    } catch (e) { toast('Couldn\u2019t delete it: ' + e.message, 5000); }
  }));
}

// ---------- sheets that open over things
function Picker(title, items, cur, pick, sub) {
  return {
    mount(el) {
      el.append(h('div.sheet', {}, h('h2', {}, title), sub ? h('p.sub', {}, sub) : null,
        h('div.list', {}, ...items.map(([v, label, note]) => h('button.item', { nav: true, class: v === cur ? 'item want' : 'item', onclick: () => { closeOverlay(); pick(v); } },
          h('span', {}, label, note ? h('div', { style: { fontSize: '12px', color: 'var(--dim)', marginTop: '2px' } }, note) : null), v === cur ? h('span.ck', {}, '✓') : null)))));
    },
  };
}
// a small menu right where you clicked: right-click and the ⋯ buttons
function Popup(items, x, y) {
  return {
    mount(el) {
      el.classList.add('pop');
      const box = h('div.popmenu', {}, ...items.filter(Boolean).map(([label, run, danger]) =>
        h(`button.popitem${danger ? '.danger' : ''}`, { nav: true, onclick: () => { closeOverlay(); run(); } }, label)));
      el.append(box);
      requestAnimationFrame(() => {
        const r = box.getBoundingClientRect();
        box.style.left = `${clamp(x, 8, innerWidth - r.width - 8)}px`;
        box.style.top = `${clamp(y, 8, innerHeight - r.height - 8)}px`;
      });
    },
    hints: () => [['dpad', 'Move', null], ['a', 'Choose'], ['b', 'Close']],
  };
}
function popAt(items, e) {
  e.preventDefault(); e.stopPropagation();
  const t = e.currentTarget && e.currentTarget.getBoundingClientRect ? e.currentTarget.getBoundingClientRect() : null;
  const x = e.type === 'contextmenu' || !t ? e.clientX : t.right - 4, y = e.type === 'contextmenu' || !t ? e.clientY : t.bottom + 4;
  openOverlay(Popup(items, x, y));
}
function Menu(title, items) { return Picker(title, items.map(([l, f], i) => [i, l, null]), null, (i) => items[i][1]()); }
function Confirm(title, sub, yes, run, no = 'Cancel') {
  return {
    mount(el) {
      el.append(h('div.sheet', {}, h('h2', {}, title), h('p.sub', {}, sub),
        h('div.row3', { style: { gridTemplateColumns: '1fr 1fr', padding: 0 } },
          h('button.btn.primary', { nav: true, onclick: () => { closeOverlay(); run(); } }, yes),
          h('button.btn', { nav: true, onclick: () => closeOverlay() }, no))));
    },
  };
}
function Wheel(slots, sticky) {
  let sel = null, els = [], hold = !sticky;
  const N = slots.length;
  const choose = () => { if (sel == null) return; const s = slots[sel]; pressFx(els[sel]); input.rumble(0.35, 0.15, 50); closeOverlay(); s.run(); };
  let marked = null;
  const mark = () => { els.forEach((e, i) => e.classList.toggle('sel', i === sel)); if (sel !== marked && sel != null) input.rumble(0.12, 0, 18); marked = sel; };
  return {
    noFocus: true,
    mount(el) {
      const R = 175;
      els = slots.map((s, i) => {
        const ang = -Math.PI / 2 + (i * 2 * Math.PI) / N;
        return h('button.slot', { style: { left: `${230 + R * Math.cos(ang)}px`, top: `${230 + R * Math.sin(ang)}px`, '--dx': `${-R * Math.cos(ang)}px`, '--dy': `${-R * Math.sin(ang)}px`, animationDelay: `${i * 22}ms` }, onclick: () => { sel = i; choose(); }, onpointerenter: () => { sel = i; mark(); } },
          h('span.ic', {}, s.ic), s.name, h('span.v', {}, s.v));
      });
      el.append(h('div.wheel', {}, ...els, h('div.hub', {}, input.kind === 'pad' && hold ? 'Aim, then let go' : 'Pick one')));
    },
    hints: () => [['dpad', 'Aim', null], ['a', 'Choose'], ['b', 'Close']],
    actions(a, v) {
      if (a === 'wheel') {
        if (v.phase === 'aim') {
          if (v.angle == null) return;
          let t = v.angle + Math.PI / 2; t = ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
          sel = Math.round(t / (2 * Math.PI / N)) % N; mark();
        } else if (v.phase === 'release') {
          if (sel != null && hold) choose();
          else if (!v.quick && !v.keyboard && hold) closeOverlay();
          hold = false;
        }
        return;
      }
      const step = { right: 1, down: 1, left: -1, up: -1 }[a];
      if (step) { sel = sel == null ? 0 : (sel + step + N) % N; mark(); return; }
      if (a === 'a') return choose();
      if (a === 'b' || a === 'menu') return closeOverlay();
      return true;
    },
  };
}
// the film fridge: shelves by look, the door holds your pinned films, and the picked can lifts out
const SHELVES = [['Warm & soft', ['warm', 'soft', 'pastel']], ['Vivid & true', ['vivid', 'neutral', 'cool']], ['Night & cine', ['tungsten']],
  ['Strange chemistry', ['xpro', 'red', 'ir']], ['Black & white', ['bw', 'bwsoft']]];
function StockBrowser(cur, pick, preview) {
  let root, focusKey = cur, pv, pvT, info, loadBtn, door;
  const lookKey = (s) => Object.keys(LOOKS).find((k) => LOOKS[k] === lookOf(s));
  const shelfOf = (s) => SHELVES.findIndex(([, ls]) => ls.includes(lookKey(s)));
  function can(s, where) {
    return h(`button.fcan${s.key === cur ? '.cur' : ''}`, { nav: true, 'data-key': s.key, 'data-where': where, title: `${s.brand} ${s.name}`,
      onclick: () => { if (focusKey === s.key || input.kind === 'touch') { closeOverlay(); pick(s.key); } else show(s.key); },
      ondblclick: () => { closeOverlay(); pick(s.key); },
      oncontextmenu: (e) => popAt([[`Load ${s.name}`, () => { closeOverlay(); pick(s.key); }], [isPinned(s.key) ? 'Take off the door' : 'Pin to the door', () => { togglePin(s.key); paintDoor(); }]], e) },
    canImg(s, 'can-img'), where === 'door' ? h('span.dn', {}, s.name) : null);
  }
  function paintDoor() {
    const P = (SETTINGS.pinned || []).map(byKey);
    door.replaceChildren(h('div.dl', {}, 'Door · pinned'), ...(P.length ? P.map((s) => can(s, 'door')) : [h('div.dempty', {}, 'Nothing pinned yet.')]),
      h('div.dhelp', {}, `${input.glyph('menu')} or right-click a film to pin it here.`));
    root.querySelectorAll('.fcan').forEach((e) => e.classList.toggle('pinned', isPinned(e.dataset.key)));
  }
  function show(k) {
    focusKey = k;
    const s = byKey(k), look = lookOf(s);
    root.querySelectorAll('.fcan').forEach((e) => e.classList.toggle('lift', e.dataset.key === k));
    info.replaceChildren(h('div.br', {}, s.brand), h('h2', {}, s.name),
      h('div.tags', {}, h('span.tag', { style: { background: look.colour, color: '#fff' } }, look.word), s.iso ? h('span.tag', {}, `ISO ${s.iso}`) : null, s.process ? h('span.tag', {}, s.process) : null,
        isPinned(k) ? h('span.tag', {}, '★ On the door') : null));
    loadBtn.textContent = `Load ${s.name}`;
    if (preview && pv) {
      clearTimeout(pvT);
      pv.classList.add('busy');
      pvT = setTimeout(async () => {
        try { await preview(k, pv.querySelector('canvas')); } catch {}
        if (focusKey === k) { pv.classList.remove('busy'); pv.querySelector('.lbl').textContent = `Your frame in ${s.name}`; }
      }, 180);
    }
  }
  return {
    noFocus: true,
    mount(el) {
      el.classList.add('full');
      door = h('div.door');
      info = h('div.finfo');
      loadBtn = h('button.btn.primary.load', { nav: true, onclick: () => { closeOverlay(); pick(focusKey); } });
      pv = preview ? h('div.fpv.busy', {}, h('canvas'), h('div.lbl', {}, 'Developing a preview…')) : h('div.fpv.blind', {}, h('div.lbl', {}, 'Shooting blind: you’ll see it in the tank.'));
      const body = h('div.fbody', {}, ...SHELVES.map(([label], i) => {
        const list = STOCKS.filter((s) => shelfOf(s) === i);
        if (!list.length) return null;
        const row = h('div.frow', { onwheel: (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { row.scrollLeft += e.deltaY; e.preventDefault(); } } }, ...list.map((s) => can(s, 'shelf')));
        return h('div.fshelf', {}, h('div.fl', {}, label), row, h('div.glass'));
      }));
      root = h('div.fridge', {}, door, h('div.fcase', {}, body), h('div.fside', {}, pv, info, loadBtn));
      el.append(root);
      paintDoor();
      // hovering looks, clicking again (or double-clicking) loads
      root.addEventListener('pointerover', (e) => { const c = e.target.closest && e.target.closest('.fcan'); if (c && e.pointerType === 'mouse' && c.dataset.key !== focusKey) show(c.dataset.key); });
      const start = root.querySelector(`.fcan[data-key="${cur}"][data-where="shelf"]`) || root.querySelector('.fcan');
      show(start.dataset.key); queueMicrotask(() => setFocus(start));
    },
    hints: () => [['dpad', 'Move', null], ['lb', 'Shelf', null], ['a', 'Load'], ['menu', 'Pin'], ['b', 'Back']],
    actions(a) {
      const f = root.querySelector('.fcan.focus');
      if ((a === 'left' || a === 'right') && f && f.dataset.where === 'shelf') {
        const sib = a === 'left' ? f.previousElementSibling : f.nextElementSibling;
        if (sib) { setFocus(sib); show(sib.dataset.key); input.rumble(0.1, 0, 15); return; }
        if (a === 'right') return;
      }
      if (['up', 'down', 'left', 'right'].includes(a)) { navMove(a); const n = root.querySelector('.fcan.focus'); if (n && n.dataset.key !== focusKey) { show(n.dataset.key); input.rumble(0.1, 0, 15); } return; }
      if (a === 'lb' || a === 'rb') {
        const rows = [...root.querySelectorAll('.frow')]; const at = Math.max(0, rows.findIndex((r) => r.contains(f)));
        const n = rows[(at + (a === 'rb' ? 1 : -1) + rows.length) % rows.length].querySelector('.fcan');
        setFocus(n); show(n.dataset.key); return;
      }
      if (a === 'a') { if (f) { closeOverlay(); pick(f.dataset.key); } return; }
      if (a === 'menu') { if (f) { togglePin(f.dataset.key); paintDoor(); show(focusKey); } return; }
      return false;
    },
  };
}
function RollGrid(frames, thumbs, cur, pick) {
  return {
    mount(el) {
      el.append(h('div.sheet.wide', {}, h('h2', {}, 'The roll'), h('p.sub', {}, `${frames.length} frames`),
        h('div.grid', {}, ...frames.map((f, i) => {
          const t = thumbs.get(i);
          const turn = t ? ({ 3: 180, 5: -90, 6: 90 }[t.flip] || 0) + (f.rot || 0) : 0;
          return h(`button.thumb${f.mark === 'skip' ? '.skip' : ''}`, { nav: true, class: i === cur ? 'thumb want' : 'thumb', onclick: () => { closeOverlay(); pick(i); } },
            t && t.url ? h('img', { src: t.url, style: { transform: `translate(-50%,-50%) rotate(${turn}deg)` + (turn % 180 ? ' scale(0.66)' : '') } }) : null,
            h('span.no', {}, i + 1), f.mark ? h('span.mk', {}, f.mark === 'fav' ? '★' : '✕') : null);
        }))));
    },
    hints: () => [['dpad', 'Move', null], ['a', 'Go to frame'], ['b', 'Back']],
  };
}
function SettingsSheet() {
  let root;
  function paint() {
    const f = [...root.querySelectorAll('[data-nav]')].indexOf(root.querySelector('.focus'));
    root.replaceChildren(h('h2', {}, 'Settings'), h('p.sub', {}, INFO.portable ? `Everything lives next to the app, in ${INFO.home}` : `Your rolls are in ${INFO.rolls}. (The app couldn't write next to itself, so it uses your user folder.)`),
      h('div.list', {},
        h('button.item', { nav: true, onclick: () => { SETTINGS.size = SETTINGS.size === 'web' ? 'full' : 'web'; saveSettings(); paint(); } }, 'Developed size', h('span.r', {}, SETTINGS.size === 'web' ? '2048 px, for posting' : 'Full size')),
        h('button.item', { nav: true, onclick: () => { SETTINGS.quality = (SETTINGS.quality || 92) === 92 ? 97 : 92; saveSettings(); paint(); } }, 'JPEG quality', h('span.r', {}, `${SETTINGS.quality || 92}%`)),
        h('button.item', { nav: true, onclick: () => { SETTINGS.sounds = !SETTINGS.sounds; saveSettings(); if (SETTINGS.sounds) sfx('click'); paint(); } }, 'Darkroom sounds', h('span.r', {}, SETTINGS.sounds ? 'On' : 'Off')),
        h('button.item', { nav: true, onclick: () => { SETTINGS.scan = { neutral: 'warm', warm: 'cool', cool: 'neutral' }[SETTINGS.scan || 'neutral']; saveSettings(); paint(); } }, 'Shoot blind scan style', h('span.r', {}, { neutral: 'Neutral', warm: 'Warm & soft', cool: 'Cool & crisp' }[SETTINGS.scan || 'neutral'])),
        h('button.item', { nav: true, onclick: () => api.open(INFO.rolls) }, 'Open the Rolls folder', h('span.r', {}, '↗')),
        h('button.item', { nav: true, onclick: () => api.open(INFO.data) }, 'Open the data folder', h('span.r', {}, '↗'))));
    setFocus(root.querySelectorAll('[data-nav]')[Math.max(0, f)]);
  }
  return { noFocus: true, mount(el) { root = h('div.sheet'); el.append(root); paint(); } };
}
function UpdateSheet() {
  let root;
  const say = (title, sub, ...btns) => { root.replaceChildren(h('h2', {}, title), h('p.sub', {}, sub), ...btns); focusFirst(root); };
  const okBtn = () => h('button.btn', { nav: true, onclick: () => closeOverlay() }, 'OK');
  async function install(u) {
    let off = api.onProgress((p) => { if (p.what === 'update') { bar.style.width = `${p.of ? Math.round(p.done / p.of * 100) : 50}%`; txt.textContent = `${p.name ? p.name + ': ' : ''}${(p.done / 1048576).toFixed(0)} of ${(p.of / 1048576).toFixed(0)} MB`; } });
    const bar = h('i'), txt = h('p.sub', {}, 'Starting\u2026');
    root.replaceChildren(h('h2', {}, `Downloading ${u.latest}`), h('div.bar', {}, bar), txt);
    try {
      await api.downloadUpdate(u.asset);
      off();
      say(`${u.latest} is ready`, 'Larproom will close, swap in the new version, and open again. Your rolls and settings stay as they are.',
        h('div.row3', { style: { gridTemplateColumns: '1fr 1fr', padding: 0 } },
          h('button.btn.primary', { nav: true, onclick: () => { say('Updating\u2026', 'See you in a second.'); api.installUpdate().catch((e) => say('Couldn\u2019t install', e.message, okBtn())); } }, 'Restart now'),
          h('button.btn', { nav: true, onclick: () => closeOverlay() }, 'Later')));
    } catch (e) { off(); say('Download stopped', e.message, okBtn()); }
  }
  return {
    mount(el) {
      root = h('div.sheet', {}, h('h2', {}, 'Updates'), h('p.sub', {}, `You have version ${INFO.version}. Looking for a newer one\u2026`));
      el.append(root);
      api.checkUpdate().then((u) => {
        if (!u.latest || !u.newer) return say('You\u2019re up to date', `Version ${u.current} is the latest.`, okBtn());
        const notes = u.notes ? h('div', { style: { whiteSpace: 'pre-wrap', color: 'var(--dim)', fontSize: '14px', maxHeight: '30vh', overflow: 'auto', margin: '0 0 14px' } }, u.notes.slice(0, 1500)) : null;
        if (u.canInstall) {
          root.replaceChildren(h('h2', {}, `Version ${u.latest} is out`), h('p.sub', {}, `You have ${u.current}.`), notes,
            h('div.row3', { style: { gridTemplateColumns: '1fr 1fr', padding: 0 } },
              h('button.btn.primary', { nav: true, onclick: () => install(u) }, 'Download and install'),
              h('button.btn', { nav: true, onclick: () => closeOverlay() }, 'Not now')));
          focusFirst(root);
        } else {
          say(`Version ${u.latest} is out`, INFO.platform === 'darwin'
            ? 'This copy can\u2019t update itself: macOS is running it from a locked spot (that happens when it\u2019s opened straight from Downloads). Move Larproom into a folder of its own, open it from there, and updates will install themselves. Or get it from the release page.'
            : 'Get it from the release page and put it in place of this one. Your Rolls and data folders stay as they are.',
          h('button.btn.primary', { nav: true, onclick: () => api.openExternal(u.url) }, 'Open the release page'));
        }
      }).catch((e) => say('Couldn\u2019t check', `No answer from GitHub (${e.message}). Are you online?`, okBtn()));
    },
  };
}
// a quiet look for updates once a day, on launch
async function quietCheck() {
  const day = new Date().toDateString();
  if (SETTINGS.lastUpdateCheck === day) { if (SETTINGS.updateWaiting) markUpdate(SETTINGS.updateWaiting); return; }
  try {
    const u = await api.checkUpdate();
    SETTINGS.lastUpdateCheck = day;
    SETTINGS.updateWaiting = u.newer ? u.latest : null;
    saveSettings();
    if (u.newer) { markUpdate(u.latest); toast(`Larproom ${u.latest} is out. Home \u2192 Updates to install it.`, 5000); }
  } catch {}
}
function markUpdate(v) {
  if (v && v.localeCompare(INFO.version, undefined, { numeric: true }) <= 0) { SETTINGS.updateWaiting = null; return; }
  const b = [...document.querySelectorAll('.home .btn')].find((x) => x.textContent.startsWith('Updates'));
  if (b) b.textContent = 'Update \u25CF';
}
function CreditsSheet() {
  const link = (t, u) => h('a', { href: '#', onclick: (e) => { e.preventDefault(); api.openExternal(u); } }, t);
  return {
    mount(el) {
      el.append(h('div.sheet.credits', {}, h('h2', {}, 'Credits'),
        h('p', {}, 'Larproom by Willy.G5. Version ', INFO.version, '. Free software under the GNU GPL v2: ', link('source on GitHub', 'https://github.com/utvugrusty/larproom'), '.'),
        h('p', {}, 'The film stocks, their colour tables and the darkroom’s maths (exposure, halation, grain) come from ', link('M-Film', 'https://github.com/HNGSeries/mfilm-canon-film-simulation'), ', film simulation for Canon cameras on Magic Lantern, GPL v2.'),
        h('p', {}, 'Colour for many stocks comes from ', link('spektrafilm', 'https://github.com/andreavolpato/spektrafilm'), ' by Andrea Volpato, and from Pat David’s ', link('film emulation LUTs', 'https://github.com/patdavid/Film-Luts'), ', both under CC BY-SA 4.0.'),
        h('p', {}, 'RAW files are read with ', link('LibRaw', 'https://www.libraw.org'), ' (LGPL 2.1 / CDDL), through ', link('libraw-wasm', 'https://github.com/ybouane/LibRaw-Wasm'), '.'),
        h('p', {}, 'Film names are the trademarks of their makers and are used only to say which film a look is modelled on. Larproom is not connected with Kodak, Fujifilm, Ilford, CineStill or any film maker.'),
        h('button.btn', { nav: true, onclick: () => closeOverlay() }, 'Close')));
    },
  };
}

// ---------- LARPLAB: load the film
function LarpLoad(prev) {
  const film = prev || { stock: SETTINGS.larpStock || 'portra400', push: 0, date: false };
  let rows, can;
  function paint() {
    const s = byKey(film.stock);
    can.replaceChildren(canImg(s, 'can-img large'), h('div', {}, h('div', { style: { color: 'var(--dim)', fontSize: '13px', letterSpacing: '0.12em', textTransform: 'uppercase' } }, s.brand),
      h('div', { style: { fontSize: '30px', fontWeight: 800 } }, s.name), h('div', { style: { color: 'var(--dim)' } }, `${s.note} · ISO ${s.iso} · ${s.process}`)));
    const f = [...rows.querySelectorAll('[data-nav]')].indexOf(rows.querySelector('.focus'));
    rows.replaceChildren(
      h('button.loadrow', { nav: true, 'data-row': 'stock', onclick: () => openOverlay(StockBrowser(film.stock, (k) => { film.stock = k; paint(); })) }, h('span.k', {}, 'Film'), h('span.v', {}, `‹  ${s.name}  ›`)),
      h('button.loadrow', { nav: true, 'data-row': 'push', onclick: () => { film.push = film.push >= 3 ? -2 : film.push + 1; paint(); } }, h('span.k', {}, 'Develop at'), h('span.v', {}, `‹  ${fmtPush(film.push)}  ›`)),
      h('button.loadrow', { nav: true, 'data-row': 'date', onclick: () => { film.date = !film.date; paint(); } }, h('span.k', {}, 'Date stamp'), h('span.v', {}, film.date ? 'On' : 'Off')),
      h('button.btn.primary', { nav: true, style: { width: '100%', height: '60px', fontSize: '18px' }, onclick: () => { SETTINGS.larpStock = film.stock; saveSettings(); go(Importer('larp', film)); } }, 'Load the film'));
    setFocus(rows.querySelectorAll('[data-nav]')[Math.max(0, f)]);
  }
  const rowOf = () => rows.querySelector('.focus')?.dataset.row;
  function step(d) {
    const r = rowOf();
    if (r === 'stock') { const i = STOCKS.findIndex((s) => s.key === film.stock); film.stock = STOCKS[(i + d + STOCKS.length) % STOCKS.length].key; paint(); return true; }
    if (r === 'push') { film.push = clamp(film.push + d, -2, 3); paint(); return true; }
    if (r === 'date') { film.date = !film.date; paint(); return true; }
    return false;
  }
  return {
    larp: true, title: ['Shoot blind', 'Load film'],
    mount(root) {
      can = h('div.can'); rows = h('div');
      root.append(h('div.pageform', {}, h('h1', {}, 'Load film'), h('p.sub', {}, 'Pick the film and how the lab should develop it. After this you won’t see a frame until the roll is developed. The lab sets each frame’s exposure for you, like a scanner would.'), can, rows));
      paint();
    },
    hints: () => [['updown', 'Move', null], ['leftright', 'Change', null], ['bumpers', 'Film', null], ['a', 'Choose'], ['b', 'Home']],
    actions(a) {
      if (a === 'left' && step(-1)) return;
      if (a === 'right' && step(1)) return;
      if (a === 'lb' || a === 'rb') { const i = STOCKS.findIndex((s) => s.key === film.stock); film.stock = STOCKS[(i + (a === 'rb' ? 1 : -1) + STOCKS.length) % STOCKS.length].key; input.rumble(0.18, 0, 25); paint(); replay(can.firstChild, 'swap'); return; }
      if (a === 'left' || a === 'right') return;
      return false;
    },
    back: () => go(Home()),
  };
}

// ---------- LARPLAB: the tank
// what the lab actually does to each kind of film, and for about how long (minutes). The first step is the one pushing stretches.
const PROCESS_STEPS = {
  'C-41': [['Pre-wash', 1], ['Developer', 3.25], ['Bleach-fix', 6.5], ['Wash', 3], ['Stabilizer', 1]],
  'E-6': [['First developer', 6], ['Wash', 2], ['Reversal', 2], ['Colour developer', 6], ['Pre-bleach', 2], ['Bleach', 6], ['Fixer', 4], ['Wash', 4], ['Final rinse', 1]],
  'B&W': [['Developer', 8], ['Stop bath', 1], ['Fixer', 5], ['Wash', 10], ['Wetting agent', 1]],
  'K-14': [['Backing removal', 1], ['First developer', 3], ['Red re-exposure', 1], ['Cyan developer', 4], ['Blue re-exposure', 1], ['Yellow developer', 4], ['Magenta developer', 4], ['Bleach', 5], ['Fixer', 4], ['Wash', 3]],
};
function processSteps(stock, push) {
  const base = PROCESS_STEPS[stock.process] || PROCESS_STEPS[stock.process === 'X-Pro' ? 'C-41' : stock.kind === 'bw' ? 'B&W' : 'C-41'];
  const devAt = base.findIndex(([n]) => /developer/i.test(n));
  return base.map(([n, m], i) => [n, i === devAt ? m * Math.pow(1.35, push || 0) : m]);
}
function LarpDevelop(dir, roll, fresh) {
  const s = byKey(roll.stock);
  const frames = roll.frames || [];
  const steps = processSteps(s, roll.push);
  const total = steps.reduce((t, [, m]) => t + m, 0) * 60;    // seconds on the clock
  let scene, timer, note, btn, chips, running = false, quiet = false;
  const fmtT = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  // where the roll is in the process, for a fraction p of the real work done
  function paintStep(p) {
    let t = p * total, at = steps.length - 1, inStep = 1;
    for (let i = 0, acc = 0; i < steps.length; i++) { const d = steps[i][1] * 60; if (t < acc + d) { at = i; inStep = (t - acc) / d; break; } acc += d; }
    timer.textContent = fmtT(total * (1 - p));
    chips.forEach((c, i) => { c.classList.toggle('done', i < at || p >= 1); c.classList.toggle('now', i === at && p < 1); c.style.setProperty('--f', i < at ? 1 : i === at ? inStep : 0); });
    if (p < 1) note.textContent = `Step ${at + 1} of ${steps.length}: ${steps[at][0]}${at === 0 && roll.push ? ` (${fmtPush(roll.push).toLowerCase()}, ${roll.push > 0 ? 'longer' : 'shorter'})` : ''}`;
    return at;
  }
  async function run() {
    if (running) return; running = true;
    btn.textContent = 'Skip the show'; btn.onclick = () => { quiet = true; scene.classList.add('fast'); btn.disabled = true; btn.textContent = 'Developing…'; };
    scene.classList.add('dev'); paintHints();
    // the clock follows the real work: frames done, plus a guess at how far into the next one we are
    let done = 0, t0 = performance.now(), lastAt = t0, shownP = 0, step = -1;
    const tick = setInterval(() => {
      const now = performance.now(), per = done ? (lastAt - t0) / done : 4000;
      const est = Math.min(done + 1, done + Math.min(0.95, (now - lastAt) / per)) / frames.length;
      shownP = Math.max(shownP, Math.min(est, (done + 0.97) / frames.length));
      const at = paintStep(shownP);
      if (at !== step) { step = at; if (!quiet) sfx('click'); }
    }, 100);
    const agitate = setInterval(() => { if (quiet || !/developer|bleach|fix/i.test(steps[Math.max(0, step)][0])) return; replay(scene.querySelector('.tank'), 'agitate'); input.rumble(0.55, 0.35, 420); sfx('slosh'); }, 2600);
    replay(scene.querySelector('.tank'), 'agitate'); input.rumble(0.55, 0.35, 420); sfx('slosh');
    try {
      for (let i = 0; i < frames.length; i++) {
        const f = frames[i];
        const r = await lab.developPreview(framePath(dir, f), roll, f, s);
        f.autoEV = Math.round(r.ev * 100) / 100;
        f.taken = r.meta.timestamp && +r.meta.timestamp > 0 ? +r.meta.timestamp : f.time;
        const c = render.shape(lab.toCanvas(r), 0, 'orig');
        if (roll.date) render.stamp(c, f.taken);
        await api.writeFile(`${dir}${SEP}.scans${SEP}${String(i + 1).padStart(4, '0')}.jpg`, await render.jpeg(c, 0.9));
        done = i + 1; lastAt = performance.now();
      }
      roll.developed = true; roll.developedAt = Date.now();
      await api.saveRoll(dir, roll);
      clearInterval(tick); clearInterval(agitate);
      paintStep(1); sfx('ding'); input.rumble(0.3, 0.6, 160);
      scene.classList.add('done'); note.textContent = 'Fixed and rinsed. Hanging it up to dry…';
      await new Promise((r) => setTimeout(r, quiet || REDUCED ? 150 : 1100));
      go(LarpResults(dir, roll, !quiet));
    } catch (e) {
      clearInterval(tick); clearInterval(agitate); running = false;
      scene.classList.remove('dev'); btn.disabled = false; btn.textContent = 'Try again'; btn.onclick = run;
      toast('The lab stopped: ' + e.message, 6000);
    }
  }
  return {
    larp: true, title: ['Shoot blind', roll.name],
    mount(root) {
      timer = h('div.timer', {}, fmtT(total));
      const counter = h('div.counter', {}, h('span.k', {}, 'Shots'), h('span.v', {}, fresh ? '0' : String(frames.length)));
      scene = h('div.darkroom', {}, h('div.lamp'), h('div.bench'),
        h('div.loadcan', {}, canImg(s, 'can-img')), Object.assign(h('div.tank'), { innerHTML: TANK }), timer, counter);
      chips = steps.map(([n, m]) => h('div.pstep', { title: `${n}, about ${Math.round(m * 10) / 10} min`, style: { flexGrow: m } }, h('span', {}, n)));
      note = h('p.sub.dnote', {}, `${frames.length} exposures on ${s.brand} ${s.name}, ${s.process === 'X-Pro' ? 'slide film cross-processed in C-41' : s.process}${roll.push ? `, ${fmtPush(roll.push).toLowerCase()}` : ''}.`);
      btn = h('button.btn.primary', { nav: true, style: { width: '100%', height: '60px', fontSize: '18px' }, onclick: run }, 'Develop');
      root.append(h('div.pageform.devform', {}, h('h1', {}, `${roll.name} is in the canister`), scene, h('div.psteps', {}, ...chips), note, btn));
      // the roll just came off the card: count the shots onto the canister
      if (fresh && !REDUCED) {
        scene.classList.add('loading');
        const v = counter.querySelector('.v');
        let n = 0; const st = Math.max(1, Math.ceil(frames.length / 24));
        const t = setInterval(() => { n = Math.min(frames.length, n + st); v.textContent = String(n); replay(v, 'tick'); sfx('click'); if (n >= frames.length) { clearInterval(t); input.rumble(0.2, 0, 40); } }, 60);
      }
    },
    hints: () => [['a', running ? 'Skip the show' : 'Develop'], ['b', 'Home']],
    back: () => { if (!running) go(Home()); },
  };
}

// little sounds, made on the spot (off unless turned on in Settings)
let AC;
function sfx(kind) {
  if (!SETTINGS.sounds) return;
  try {
    AC = AC || new AudioContext();
    const t = AC.currentTime, g = AC.createGain(); g.connect(AC.destination);
    if (kind === 'click') {
      const o = AC.createOscillator(); o.type = 'square'; o.frequency.value = 1800; o.connect(g);
      g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03); o.start(t); o.stop(t + 0.04);
    } else if (kind === 'slosh') {
      const n = AC.createBuffer(1, AC.sampleRate * 0.6, AC.sampleRate), d = n.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / d.length);
      const src = AC.createBufferSource(); src.buffer = n;
      const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(1400, t + 0.3); f.frequency.linearRampToValueAtTime(400, t + 0.6);
      src.connect(f); f.connect(g); g.gain.value = 0.12; src.start(t);
    } else if (kind === 'ding') {
      const o = AC.createOscillator(); o.type = 'sine'; o.frequency.value = 1320; o.connect(g);
      g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2); o.start(t); o.stop(t + 1.3);
    }
  } catch {}
}

// ---------- LARPLAB: the developed roll, on strips
function LarpResults(dir, roll, reveal) {
  const s = byKey(roll.stock);
  const frames = roll.frames || [];
  const scans = new Map(), thumbs = [];
  let rowIO;
  let box;
  let saveT;
  const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(() => api.saveRoll(dir, roll), 400); };
  const marks = () => Object.fromEntries(frames.map((f, i) => [i, { rating: f.rating | 0, keep: !!f.keep, cut: !!f.cut }]));
  const counts = () => ({ kept: frames.filter((f) => f.keep && !f.cut).length, cut: frames.filter((f) => f.cut).length, rated: frames.filter((f) => f.rating && !f.cut).length });
  async function loadBitmap(i) {
    const bytes = await api.readFile(`${dir}${SEP}.scans${SEP}${String(i + 1).padStart(4, '0')}.jpg`);
    return createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  }
  // full scans are big, so only a handful stay in memory (a roll can be hundreds of frames); the roll view uses small copies
  async function loadScan(i) {
    if (scans.has(i)) { const c = scans.get(i); scans.delete(i); scans.set(i, c); return c; }
    const bm = await loadBitmap(i);
    const c = new OffscreenCanvas(bm.width, bm.height); c.getContext('2d').drawImage(bm, 0, 0); bm.close();
    scans.set(i, c);
    while (scans.size > 14) scans.delete(scans.keys().next().value);
    return c;
  }
  async function loadThumb(i) {
    if (thumbs[i]) return thumbs[i];
    const bm = await loadBitmap(i);
    const k = Math.min(1, 520 / Math.max(bm.width, bm.height));
    const c = new OffscreenCanvas(Math.max(1, Math.round(bm.width * k)), Math.max(1, Math.round(bm.height * k)));
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bm, 0, 0, c.width, c.height); bm.close();
    return (thumbs[i] = c);
  }
  // ---- the roll is one strip; the camera moves along it and toward it. Develop, Cull, Loupe and Print are where the camera sits.
  const STAGES = [['develop', 'Develop', 'develop'], ['cull', 'Cull', 'cull'], ['loupe', 'Loupe', 'edit'], ['print', 'Print', 'print']];
  const SETS = [['All frames left', { mode: 'all' }], ['Keepers', { mode: 'picked', keep: true, rate: false, min: 3 }], ['Rated 3/5 or better', { mode: 'picked', keep: false, rate: true, min: 3 }], ['Keepers and 3/5 or better', { mode: 'picked', keep: true, rate: true, min: 3 }]];
  const FORMATS = [['frames', 'Frames'], ['sheets', 'Contact sheet'], ['both', 'Frames and a contact sheet']];
  let st, stageI = 0, prevStage = 0, setI = 0, fmtI = 2, rail, cullBox, rates, keepBtn, cutBtn, note, printBox, infoEl, scrub, thumbEl, fillEl, tickEl, tickDirty = true, busy = false, onKey, flyIn = false;
  const stageName = () => STAGES[stageI][0];
  const mkOf = (i) => ({ [i]: { rating: frames[i].rating | 0, keep: !!frames[i].keep, cut: !!frames[i].cut } });
  const domCanvas = (c) => { const cv = h('canvas', { width: c.width, height: c.height }); cv.getContext('2d').drawImage(c, 0, 0); return cv; };
  async function cell(i, hi) {
    let src;
    if (hi) {
      const c = await loadScan(i), k = 840 / Math.max(c.width, c.height);
      src = c;
      if (k < 1) { src = new OffscreenCanvas(Math.round(c.width * k), Math.round(c.height * k)); src.getContext('2d').drawImage(c, 0, 0, src.width, src.height); }
    } else src = await loadThumb(i).catch(() => new OffscreenCanvas(520, 347));
    return domCanvas(render.stripFrame(src, i, s, { push: roll.push, hole: true, marks: mkOf(i) }));
  }
  const blank = (kind) => domCanvas(render.stripFrame(new OffscreenCanvas(520, 347), 0, s, { hole: true, blank: true, tail: kind === 'tail' }));
  const inSet = (i) => !frames[i].cut && pick(SETS[setI][1]).includes(i);
  function sets() {   // which frames the Print stage would print
    const c = { ...SETS[setI][1] }; return pick(c);
  }
  function decorate(i, el) {
    if (i < 0 || i >= frames.length) return;
    el.classList.toggle('isCut', !!frames[i].cut);
    const on = stageName() === 'print';
    const inn = on && !frames[i].cut && sets().includes(i);
    el.classList.toggle('out', on && !inn); el.classList.toggle('pin', inn);
    if (on && inn && !el.querySelector('.pr')) {
      const pr = h('div.pr', {}, h('i', {}, String(i + 1).padStart(2, '0')));
      el.append(pr);
      loadThumb(i).then((t) => { const c = h('canvas', { width: t.width, height: t.height }); c.getContext('2d').drawImage(t, 0, 0); pr.prepend(c); }).catch(() => {});
    }
    if (!on || !inn) el.querySelector('.pr')?.remove();
  }
  const decorateAll = () => st.each(decorate);
  function sync() {
    const f = frames[st.index], c = counts();
    if (rates) {
      rates.forEach((e, n) => { e.classList.toggle('on', f.rating === n + 1); e.disabled = !!f.cut; });
      keepBtn.classList.toggle('on', !!f.keep); keepBtn.disabled = !!f.cut;
      cutBtn.textContent = f.cut ? 'Tape it back' : 'Cut it'; cutBtn.classList.toggle('taped', !!f.cut);
      note.textContent = `${frames.length - c.cut} on the strip · ${c.kept} kept · ${c.cut} cut`;
    }
    infoEl.textContent = `Frame ${st.index + 1} of ${frames.length}`;
    if (printBox) { const ids = sets(); printBox.querySelector('b').textContent = `${SETS[setI][0]}: ${ids.length} of ${frames.length - c.cut} frames`; printBox.querySelector('span').textContent = `Printing as: ${FORMATS[fmtI][1]}`; }
    if (scrub) {
      const at = frames.length > 1 ? st.pos / (frames.length - 1) : 0;
      thumbEl.style.left = fillEl.style.width = `${Math.max(0, Math.min(1, at)) * 100}%`;
      if (tickDirty) { tickDirty = false; tickEl.replaceChildren(...frames.map((fr, i) => (fr.cut || fr.keep ? h(`i.${fr.cut ? 'c' : 'k'}`, { style: { left: `${frames.length > 1 ? i / (frames.length - 1) * 100 : 0}%` } }) : null)).filter(Boolean)); }
    }
    rail.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === stageI));
    if (rail.parentNode) rail.parentNode.dataset.stage = stageName();
    cullBox.classList.toggle('on', stageName() === 'cull'); if (printBox) printBox.classList.toggle('on', stageName() === 'print');
  }
  function setStage(i) {
    i = (i + STAGES.length) % STAGES.length; if (i === stageI) return;
    prevStage = stageI; stageI = i; st.setStage(STAGES[i][2]);
    decorateAll(); sync(); paintHints();
    sfx('click'); input.rumble(0.1, 0, 20);
    if (STAGES[i][0] === 'print') toast(`${SETS[setI][0]}: ${sets().length} frames`, 1800);
  }
  const redo = (i) => st.redraw(i);
  function rate(n) {
    const i = st.index, f = frames[i]; if (f.cut || busy) return;
    tickDirty = true; f.rating = f.rating === n ? 0 : n; if (!f.rating) delete f.rating;
    saveSoon(); sfx('click'); input.rumble(0.18, 0, 30);
    redo(i).then(() => { const e = st.slot(i); if (e) replay(e, 'stampIn'); }); sync();
  }
  function keeper() {
    const i = st.index, f = frames[i]; if (f.cut || busy) return;
    tickDirty = true; f.keep = !f.keep; if (!f.keep) delete f.keep;
    saveSoon(); sfx('click'); input.rumble(0.12, 0, 25); redo(i); sync();
  }
  function nextUncut(from) { for (let d = 1; d < frames.length; d++) { const j = from + d; if (j < frames.length && !frames[j].cut) return j; } return from; }
  function cutIt() {
    const i = st.index, f = frames[i]; if (busy) return;
    if (f.cut) { tickDirty = true; delete f.cut; saveSoon(); redo(i).then(() => decorate(i, st.slot(i))); sync(); sfx('click'); return; }
    busy = true;
    const e = st.slot(i);
    tickDirty = true; f.cut = true; delete f.keep; saveSoon();
    e.append(h('div.snip', {}, h('i.scis'), h('i.cutline.l'), h('i.cutline.r')));
    e.classList.add(REDUCED ? 'dropped' : 'cutting'); sfx('click'); input.rumble(0.35, 0.1, 160);
    setTimeout(() => {
      e.classList.remove('cutting', 'dropped'); e.querySelector('.snip')?.remove();
      redo(i).then(() => { busy = false; decorate(i, e); const n = nextUncut(i); if (n !== i) st.to(n); sync(); });
    }, REDUCED ? 0 : 900);
  }
  function cycleSet(d) { setI = (setI + d + SETS.length) % SETS.length; decorateAll(); sync(); sfx('click'); }
  function doPrint() {
    const c = { ...SETS[setI][1] }, ids = pick(c);
    if (!ids.length) { toast('Nothing is in that set yet. Rate or keep some frames first.'); return; }
    roll.printSet = { ...c, as: FORMATS[fmtI][0] }; api.saveRoll(dir, roll); exportRoll(FORMATS[fmtI][0], ids);
  }
  async function exportFrame(i) {
    const out = `${dir}${SEP}Developed`, f = frames[i];
    const prog = openOverlay(RollProgress('print', ''));
    try {
      prog.set(0.15, `Frame ${i + 1}`);
      const r = await lab.developFull(framePath(dir, f), roll, f, s, {});
      let c = render.finish(lab.toCanvas(r), f, i, { ...roll, border: 'strip' }, s, roll.date ? f.taken || f.time : null);
      c = sized(c);
      prog.set(0.8, `Frame ${i + 1}`);
      const file = `${out}${SEP}${roll.name} - ${String(i + 1).padStart(2, '0')}.jpg`;
      await api.writeFile(file, await render.jpeg(c, (SETTINGS.quality || 92) / 100));
      prog.set(1);
      closeOverlay();
      openOverlay(Confirm('Printed', `Frame ${i + 1} is in ${roll.name}/Developed.`, 'Show the folder', () => api.open(out), 'Done'));
    } catch (e) { closeOverlay(); toast('Printing stopped: ' + e.message, 6000); }
  }
  // which frames a set of print conditions picks: never a cut frame
  function pick(c) {
    return frames.map((f, i) => i).filter((i) => {
      const f = frames[i];
      if (f.cut) return false;
      if (c.mode === 'all') return true;
      return (c.keep && f.keep) || (c.rate && (f.rating | 0) >= c.min);
    });
  }
  async function exportRoll(what, ids = pick({ mode: 'all' })) {
    const out = `${dir}${SEP}Developed`;
    const prog = openOverlay(RollProgress('print', ''));
    try {
      let done = 0;
      const total = (what !== 'sheets' ? ids.length : 0) + (what !== 'frames' ? 1 : 0);
      if (what !== 'sheets') {
        const t0 = performance.now();
        await lab.runLanes(ids.map((i) => [frames[i], i]), async ([f, i], lane) => {
          const r = await lab.developFull(framePath(dir, f), roll, f, s, {}, lane);
          let c = render.finish(lab.toCanvas(r), f, i, { ...roll, border: 'strip' }, s, roll.date ? f.taken || f.time : null);
          c = sized(c);
          await api.writeFile(`${out}${SEP}${roll.name} - ${String(i + 1).padStart(2, '0')}.jpg`, await render.jpeg(c, (SETTINGS.quality || 92) / 100));
          done++;
          prog.set(done / total, `${done} of ${ids.length} frames${eta(t0, done, ids.length)}`);
        });
      }
      if (what !== 'frames') {
        prog.set(done / total, 'Contact sheets');
        const mk = Object.fromEntries(ids.map((i) => [i, { rating: roll.stampRating === false ? 0 : frames[i].rating | 0, keep: roll.stampKeep === false ? false : !!frames[i].keep }]));
        const sheets = await render.contactSheets(frames.length, (i) => { prog.set((done + 0.3) / total, 'Contact sheets'); return loadScan(i); }, s, roll, frames, 4200, { only: ids, marks: mk });
        for (let k = 0; k < sheets.length; k++) {
          const nm = `${roll.name} - Contact sheet${sheets.length > 1 ? ' ' + (k + 1) : ''}`;
          await api.writeFile(`${out}${SEP}${nm}.jpg`, await render.jpeg(sheets[k].small, 0.92));
          await api.writeFile(`${out}${SEP}${nm} (archive).jpg`, await render.jpeg(sheets[k].big, 0.9));
          sheets[k].big.width = sheets[k].big.height = 1;
        }
        prog.set(1);
      }
      closeOverlay();
      openOverlay(Confirm('Printed', `Your prints are in ${roll.name}/Developed.`, 'Show the folder', () => api.open(out), 'Done'));
    } catch (e) { closeOverlay(); toast('Printing stopped: ' + e.message, 6000); }
  }
  // "Print the roll": which frames (everything, or only keepers and good ratings), and as what
  function printDialog() {
    const c = Object.assign({ mode: frames.some((f) => f.keep || f.rating || f.cut) ? 'picked' : 'all', keep: true, rate: true, min: 3, as: 'both' }, roll.printSet || {});
    let sum, goBtn, box2, rateVal, chipsMode, chipsAs, tKeep, tRate, tStampR, tStampK;
    const chip = (label, on, fn) => h(`button.seg${on ? '.on' : ''}`, { nav: true, onclick: fn }, label);
    function draw() {
      const ids = pick(c), cn = counts();
      chipsMode.replaceChildren(chip('Every frame that is left', c.mode === 'all', () => { c.mode = 'all'; draw(); }), chip('Only picked frames', c.mode === 'picked', () => { c.mode = 'picked'; draw(); }));
      chipsAs.replaceChildren(...[['frames', 'Frames'], ['sheets', 'Contact sheet'], ['both', 'Both']].map(([k, t]) => chip(t, c.as === k, () => { c.as = k; draw(); })));
      box2.classList.toggle('off', c.mode === 'all');
      tKeep.classList.toggle('on', c.keep); tRate.classList.toggle('on', c.rate);
      rateVal.textContent = `${c.min}/5`;
      tStampR.classList.toggle('on', roll.stampRating !== false); tStampK.classList.toggle('on', roll.stampKeep !== false);
      const left = frames.length - cn.cut;
      sum.textContent = `${ids.length} of ${left} frames`;
      sum.nextSibling.textContent = ids.length ? (c.as === 'frames' ? `${ids.length} prints` : c.as === 'sheets' ? '1 contact sheet' : `${ids.length} prints and a contact sheet`) + (cn.cut ? ` · ${cn.cut} cut ${cn.cut === 1 ? 'frame never prints' : 'frames never print'}` : '') : 'Nothing matches yet. Cull some frames first.';
      goBtn.disabled = !ids.length;
    }
    const toggle = (el, fn) => h('button.tgl', { nav: true, onclick: () => { fn(); draw(); } }, h('span.knob'));
    return openOverlay({
      modal: false,
      mount(el) {
        const ck = (label, el2, extra) => h('div.prow', {}, h('span', {}, label), extra || '', el2);
        tKeep = toggle(null, () => { c.keep = !c.keep; }); tRate = toggle(null, () => { c.rate = !c.rate; });
        tStampR = toggle(null, () => { roll.stampRating = roll.stampRating === false; if (roll.stampRating) delete roll.stampRating; else roll.stampRating = false; });
        tStampK = toggle(null, () => { roll.stampKeep = roll.stampKeep === false; if (roll.stampKeep) delete roll.stampKeep; else roll.stampKeep = false; });
        rateVal = h('b.rv', {}, '3/5');
        const step = (d) => h('button.stp', { nav: true, onclick: () => { c.min = Math.max(1, Math.min(5, c.min + d)); draw(); } }, d < 0 ? '−' : '+');
        chipsMode = h('div.segs'); chipsAs = h('div.segs');
        box2 = h('div.pbox', {}, ck('Keepers', tKeep), h('div.prow', {}, h('span', {}, 'Rated at least'), h('span.stepper', {}, step(-1), rateVal, step(1)), tRate));
        sum = h('b', {}); const sumWrap = h('div.psum', {}, sum, h('span'));
        goBtn = h('button.btn.go', { nav: true, onclick: () => { roll.printSet = { ...c }; api.saveRoll(dir, roll); const ids = pick(c); closeOverlay(); exportRoll(c.as, ids); } }, 'Print these');
        el.append(h('div.sheet.printset', {}, h('h2', {}, 'Print the roll'), h('div.plabel', {}, 'Which frames'), chipsMode, box2,
          h('div.plabel', {}, 'Print as'), chipsAs, h('div.plabel', {}, 'On the strips'),
          h('div.pbox', {}, ck('Stamp ratings', tStampR), ck('Stamp keeper checks', tStampK)), sumWrap,
          h('div.prow.btns', {}, goBtn, h('button.btn.ghost', { nav: true, onclick: () => closeOverlay() }, 'Cancel'))));
        draw();
      },
      hints: () => [['dpad', 'Move', null], ['a', 'Choose'], ['b', 'Cancel']],
      actions(a) { if (a === 'b') { closeOverlay(); return true; } return false; },
    });
  }
  return {
    larp: true, title: ['Shoot blind', roll.name, `${s.short}${roll.push ? ' ' + fmtPush(roll.push) : ''}`],
    mount(root) {
      flyIn = !!reveal && !REDUCED;
      st = createStrip({
        n: frames.length, leader: 2, tail: true, start: 0, stage: 'develop', cell, blank,
        canister: () => canImg(s, 'can-img'),
        onSlot: (i, el) => { decorate(i, el); if (flyIn && i >= 0 && i < frames.length) el.style.setProperty('--d', Math.min(i, 16)); },
        onIndex: () => sync(), onFrame: () => { if (scrub) sync(); },
        onTap: (i, centred) => { if (centred) setStage(stageName() === 'loupe' ? prevStage : 2); else st.to(i); },
      });
      rail = h('div.srail', {}, ...STAGES.map(([k, name], i) => h('button', { onclick: () => setStage(i) }, name, h('kbd', {}, i + 1))));
      infoEl = h('div.sinfo');
      rates = [1, 2, 3, 4, 5].map((n) => h('button.rate', { onclick: () => rate(n) }, `${n}/5`));
      keepBtn = h('button.btn.keepbtn', { onclick: keeper }, h('span.tk', {}, '✓'), 'Keeper');
      cutBtn = h('button.btn.cutbtn', { onclick: cutIt }, 'Cut it');
      note = h('div.cullnote');
      cullBox = h('div.scull', {}, h('div.rrates', {}, ...rates), h('div.racts', {}, keepBtn, cutBtn), note);
      printBox = h('div.sprintbar', {}, h('div', {}, h('b'), h('br'), h('span')), h('div.prow.btns', {}, h('button.btn.go', { onclick: doPrint }, 'Print these'), h('button.btn', { onclick: () => printDialog() }, 'More options…')));
      if (frames.length > 1) {
        thumbEl = h('i.rthumb'); fillEl = h('i.rfill'); tickEl = h('div.rticks');
        const at = (e, bar) => { const r = bar.getBoundingClientRect(); return Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (frames.length - 1)); };
        const bar = h('div.rbar', {}, fillEl, tickEl, thumbEl);
        let down = false;
        bar.addEventListener('pointerdown', (e) => { down = true; bar.setPointerCapture(e.pointerId); st.to(at(e, bar)); });
        bar.addEventListener('pointermove', (e) => { if (down) st.to(at(e, bar)); });
        bar.addEventListener('pointerup', () => { down = false; });
        scrub = h('div.rscrub.sscrub', {}, bar);
      }
      root.append(h(`div.sv${flyIn ? '.fly' : ''}`, {}, st.el, rail, infoEl, cullBox, printBox, scrub));
      sync(); paintHints();
      if (flyIn) { sfx('click'); input.rumble(0.2, 0, 60); setTimeout(() => { flyIn = false; root.querySelector('.sv')?.classList.remove('fly'); }, 5200); }
      onKey = (e) => {
        if (stack.length || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.metaKey || e.ctrlKey || stageName() !== 'cull') return;
        const k = e.key.toLowerCase();
        if (k >= '1' && k <= '5') rate(+k);
        else if (k === '0') { const f = frames[st.index]; if (f.rating && !f.cut) { delete f.rating; tickDirty = true; saveSoon(); redo(st.index); sync(); } }
        else if (k === 'k') keeper();
        else if (k === 'x') cutIt();
      };
      addEventListener('keydown', onKey);
    },
    closed() { removeEventListener('keydown', onKey); if (st) st.destroy(); clearTimeout(saveT); api.saveRoll(dir, roll); },
    hints: () => {
      const id = stageName();
      return [['dpad', id === 'cull' ? 'Along / rate' : id === 'print' ? 'Along / which frames' : 'Along the strip', null], ['lb', 'Stage'],
        id === 'cull' ? ['a', 'Keeper'] : id === 'print' ? ['a', 'Print'] : id === 'loupe' ? ['a', 'Pull back'] : ['a', 'Look closer'],
        ...(id === 'cull' ? [['x', 'Cut']] : id === 'print' ? [['x', 'Format']] : []), ['menu', 'Menu'], ['b', id === 'loupe' ? 'Pull back' : 'Home']];
    },
    actions(a, v) {
      const id = stageName();
      if (a === 'left') { st.jog(-1); return true; }
      if (a === 'right') { st.jog(1); return true; }
      if (a === 'lb') { setStage(stageI - 1); return true; }
      if (a === 'rb') { setStage(stageI + 1); return true; }
      if (a === 'up' || a === 'down') {
        const d = a === 'up' ? 1 : -1;
        if (id === 'cull') { const f = frames[st.index]; if (!f.cut) { const r = Math.max(0, Math.min(5, (f.rating | 0) + d)); if (r !== (f.rating | 0)) rate(r || f.rating); } }
        else if (id === 'print') cycleSet(d);
        return true;
      }
      if (a === 'a') {
        if (id === 'cull') keeper(); else if (id === 'print') doPrint(); else if (id === 'loupe') setStage(prevStage); else setStage(2);
        return true;
      }
      if (a === 'peek') { if (v === true) { if (id === 'cull') cutIt(); else if (id === 'print') { fmtI = (fmtI + 1) % FORMATS.length; sync(); } } return true; }
      if (a === 'b') { if (id === 'loupe') { setStage(prevStage); return true; } go(Home()); return true; }
      if (a === 'menu') {
        openOverlay(Menu(roll.name, [
          ['Cull the roll', () => setStage(1)],
          ['Print the roll…', () => printDialog()],
          ['Print this frame', () => exportFrame(st.index)],
          ['Home', () => go(Home())],
          [`Delete ${roll.name}…`, () => deleteRoll(dir, roll, () => go(Home()))],
        ]));
        return true;
      }
      return false;
    },
    cmd(id) {
      if (id === 'export') return printDialog();
      if (id === 'delete') return deleteRoll(dir, roll, () => go(Home()));
      return false;
    },
    back: () => { if (stageName() === 'loupe') { setStage(prevStage); return; } go(Home()); },
  };
}

// ---------- the menu bar
function menuCmd(id) {
  if (current && current.cmd && current.cmd(id) !== false) return;
  const fresh = () => { while (stack.length) closeOverlay(); };
  ({
    credits: () => { fresh(); openOverlay(CreditsSheet()); },
    updates: () => { fresh(); openOverlay(UpdateSheet()); },
    settings: () => { fresh(); openOverlay(SettingsSheet()); },
    controls: () => { fresh(); openOverlay(ControlsSheet()); },
    'new-edit': () => go(Importer('grain')),
    'new-blind': () => go(LarpLoad()),
    home: () => go(Home()),
    'rolls-folder': () => api.open(INFO.rolls),
    delete: () => route('del'),
    roll: () => route('view'),
    export: () => toast('Open a roll first, then develop or print it.'),
    fridge: () => toast('The film fridge is in Edit with film.'),
  }[id] || (() => {}))();
}
function ControlsSheet() {
  const rows = [['Choose / back', 'A / B', 'Enter / Esc', 'Click'], ['Move', 'D-pad', 'Arrows', 'Hover'], ['Menu for a thing', '☰', 'M', 'Right-click or ⋯'],
    ['Delete roll', '☰ → Delete', 'Delete', 'Right-click → Delete'], ['Frame', 'D-pad ← →', '← →', 'Click a frame'], ['Film', 'LB / RB', 'Q / E', 'Click a film'],
    ['Adjust', 'LT / RT', 'Z / C', 'Drag a slider'], ['Context wheel', 'Hold Y', 'Tab', 'Tab'], ['See the original', 'Hold X', 'Hold Space', 'Hold Original'], ['Zoom', 'R3', 'F', 'Double-click']];
  return {
    mount(el) {
      el.append(h('div.sheet.wide', {}, h('h2', {}, 'Controls'), h('p.sub', {}, 'Everything works with a controller, a keyboard, a mouse or touch. Shortcuts are listed in the menu bar too.'),
        h('table.controls', {}, h('tr', {}, ...['', 'Controller', 'Keyboard', 'Mouse'].map((t) => h('th', {}, t))),
          ...rows.map((r) => h('tr', {}, ...r.map((t, i) => h(i ? 'td' : 'th', {}, t)))))));
    },
  };
}

// ---------- start
dispatch = (a, v) => {
  // hints are buttons: send them through the same path as the controller
  const ov = stack[stack.length - 1];
  if (a === 'b' && !ov && current.back) return current.back();
  if (a === 'b' && ov) return closeOverlay();
  inputAction(a, v);
};
let inputAction;
(async () => {
  api.onMenu((id) => menuCmd(id));
  INFO = await api.info();
  SEP = INFO.platform === 'win32' ? '\\' : '/';
  SETTINGS = await api.getSettings();
  STOCKS = await lab.loadStocks();
  inputAction = (a, v) => {
    const ov = stack[stack.length - 1];
    if (ov) { if (ov.actions && ov.actions(a, v) !== false) return; if (a === 'a') navPress(); return; }
    if (current.actions && current.actions(a, v) !== false) return;
    if (a === 'a') navPress();
  };
  document.body.classList.toggle('compact', innerWidth <= 1280);
  go(Home());
  quietCheck();
})();
