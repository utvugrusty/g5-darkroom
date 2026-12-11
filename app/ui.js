// G5 Darkroom's screens: Home, Grain Lab, LarpLab, and the sheets that open over them.
import * as input from './input.js';
import * as lab from './lab.js';
import * as render from './render.js';
import { canImg } from './icons.js';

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
function saveSettings() { g5.setSettings(SETTINGS); }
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
  top.replaceChildren(h('span.brand', {}, 'G5 ', h('b', {}, 'Darkroom')), ...crumbs.map((c) => h('span.crumb', {}, '/ ' + c)), h('span.sp'),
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
function setFocus(el) {
  const root = activeRoot();
  root.querySelectorAll('[data-nav].focus').forEach((e) => e.classList.remove('focus'));
  if (el) { el.classList.add('focus'); el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' }); }
}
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
input.onAction((a, v) => {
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
});
input.onKind(() => paintHints());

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

// ---------- HOME
function Home() {
  let rolls = [];
  return {
    title: [],
    mount(root) {
      const grain = h('button.mode.grain', { nav: true, class: 'mode grain want', onclick: () => go(Importer('grain')) },
        h('div.big', {}, 'Editor'), h('h2', {}, 'Grain Lab'), h('p', {}, 'Bring in a roll, try film stocks on it, and fine-tune every frame before you develop.'));
      const larp = h('button.mode.larp', { nav: true, onclick: () => go(LarpLoad()) },
        h('div.big', {}, 'Darkroom'), h('h2', {}, 'LarpLab'), h('p', {}, 'Load a film, shoot blind, and see the roll only once it is developed, on G5 film strips.'));
      const recent = h('div.recent', {}, h('div.empty', {}, 'Loading rolls…'));
      root.append(h('div.home', {}, grain, larp, h('div.side', {},
        h('h3', {}, 'Recent rolls'), recent,
        h('div.row3', {},
          h('button.btn.small', { nav: true, onclick: () => openOverlay(SettingsSheet()) }, 'Settings'),
          h('button.btn.small', { nav: true, onclick: () => openOverlay(UpdateSheet()) }, 'Updates'),
          h('button.btn.small', { nav: true, onclick: () => openOverlay(CreditsSheet()) }, 'Credits')))));
      if (SETTINGS.updateWaiting) setTimeout(() => markUpdate(SETTINGS.updateWaiting), 0);
      g5.rolls().then((r) => {
        rolls = r;
        recent.replaceChildren(...(r.length ? r.slice(0, 30).map(({ dir, roll }) => h('button.rollrow', { nav: true, 'data-dir': dir, onclick: () => openRoll(dir, roll) },
          h('span.n', {}, roll.name), h(`span.t${roll.mode === 'larp' ? '.larp' : ''}`, {}, roll.mode === 'larp' ? 'LarpLab' : 'Grain Lab'),
          h('span.m', {}, `${byKey(roll.stock).short} · ${roll.frames ? roll.frames.length : 0} frames · ${new Date(roll.created).toLocaleDateString()}`))) :
          [h('div.empty', {}, 'No rolls yet. Pick a mode to bring one in.')]));
      });
    },
    hints: () => [['dpad', 'Move', null], ['a', 'Open'], '|', ['menu', 'Menu', 'menu']],
    actions(a) {
      if (a === 'menu') {
        const dir = screenEl.querySelector('.rollrow.focus')?.dataset.dir;
        const hit = dir && rolls.find((x) => x.dir === dir);
        openOverlay(Menu('G5 Darkroom', [
          ...(hit ? [[`Open ${hit.roll.name}`, () => openRoll(hit.dir, hit.roll)], [`Delete ${hit.roll.name}\u2026`, () => deleteRoll(hit.dir, hit.roll, () => go(Home()))]] : []),
          ['Open the Rolls folder', () => g5.open(INFO.rolls)],
          ['Quit', () => g5.quit()],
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

// ---------- IMPORT (Grain Lab shows what's on the card; LarpLab only counts it)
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
      h('button.btn', { nav: true, onclick: importFolder }, 'Use a folder'),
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
  async function scan() { cards = null; paint(); cards = await g5.cards(); group(); paint(); focusFirst(body); }
  function meta() {
    return larp ? { mode: 'larp', stock: film.stock, push: film.push, date: film.date, wb: 'film', border: 'strip', crop: 'orig', halation: 1, scan: SETTINGS.scan || 'neutral', developed: false }
      : { mode: 'grain', stock: SETTINGS.lastStock || STOCKS[0].key, push: 0, date: false, wb: 'shot', border: 'none', crop: 'orig', halation: 1, scan: 'neutral' };
  }
  async function make(files, copy) {
    const prog = openOverlay(Progress(copy ? 'Copying from the card' : 'Making the roll', `${files.length} files`));
    const off = g5.onProgress((p) => prog.set(p.done / p.of, `${p.done} of ${p.of}`));
    try {
      const { dir, roll } = await g5.newRoll(meta(), files, copy);
      off(); closeOverlay();
      openRoll(dir, roll);
    } catch (e) { off(); closeOverlay(); toast('Import failed: ' + e.message, 5000); }
  }
  function importCard() {
    make(chosen(), true);
  }
  async function importFolder() {
    const r = await g5.pickFolder();
    if (!r) return;
    if (!r.files.length) { toast('No RAW files in that folder.'); return; }
    make(r.files, false);
  }
  return {
    larp, title: [larp ? 'LarpLab' : 'Grain Lab', larp ? 'Load the camera' : 'Bring in a roll'],
    mount(root) {
      body = h('div');
      root.append(h('div.pageform', {}, h('h1', {}, larp ? 'What did you shoot?' : 'Bring in a roll'),
        h('p.sub', {}, larp ? `Film loaded: ${byKey(film.stock).brand} ${byKey(film.stock).name}${film.push ? `, ${fmtPush(film.push).toLowerCase()}` : ''}. Pick the days to develop. You won't see them until they come out of the tank.`
          : 'Photos on your card, by the day they were taken. Days with new photos are picked for you. A day that\u2019s already in a roll can still be picked to bring it in again. Photos from a card are copied into the roll; photos from a folder stay where they are.'),
        body));
      scan();
    },
    hints: () => [['dpad', 'Move', null], ['a', 'Choose'], ['b', 'Back'], '|', ['view', 'Use a folder', 'view']],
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
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => g5.saveRoll(dir, roll), 400); };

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

  function thumbEl(f, i) {
    const t = h(`button.thumb${f.mark === 'skip' ? '.skip' : ''}`, { onclick: () => toFrame(i) }, h('span.no', {}, i + 1), f.mark ? h('span.mk', {}, f.mark === 'fav' ? '★' : '✕') : null);
    return t;
  }
  function paintStrip() {
    strip.replaceChildren(...frames.map(thumbEl));
    markCur();
  }
  function markCur() {
    [...strip.children].forEach((c, i) => c.classList.toggle('cur', i === idx));
    const c = strip.children[idx];
    if (c) c.scrollIntoView({ inline: 'center', block: 'nearest' });
    loadThumbs();
  }
  let thumbBusy = false;
  async function loadThumbs() {
    if (thumbBusy) return; thumbBusy = true;
    const order = [];
    for (let d = 0; d < 14; d++) { for (const j of [idx + d, idx - d]) if (j >= 0 && j < frames.length && !thumbs.has(j) && !order.includes(j)) order.push(j); }
    for (const j of order) {
      if (!document.body.contains(strip)) break;
      try {
        const { url, meta } = await lab.thumbnail(framePath(dir, frames[j]));
        thumbs.set(j, { url, flip: meta.flip });
        placeThumb(j);
      } catch { thumbs.set(j, { url: null }); }
    }
    thumbBusy = false;
  }
  function placeThumb(j) {
    const t = thumbs.get(j), el = strip.children[j];
    if (!t || !el || !t.url || el.querySelector('img')) return;
    const turn = ({ 3: 180, 5: -90, 6: 90 }[t.flip] || 0) + (frames[j].rot || 0);
    const img = h('img', { src: t.url, style: { transform: `translate(-50%,-50%) rotate(${turn}deg)` + (turn % 180 ? ' scale(0.66)' : '') } });
    el.prepend(img);
  }
  function refreshThumb(j) { const el = strip.children[j]; if (!el) return; const n = thumbEl(frames[j], j); el.replaceWith(n); placeThumb(j); markCur(); }

  async function paintShelf() {
    shelf.replaceChildren(...STOCKS.map((s, i) => {
      return h('button.chip', { onclick: () => toStock(i) }, canImg(s), h('span.tx', {}, h('span.nm', {}, s.short), h('span.is', {}, `${s.iso} · ${s.process}`)));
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
  function changed(i) { save(); paintPanel(); if (i === 0 || i === undefined) {} draw(); }
  function toFrame(i) {
    if (!frames.length) return;
    idx = clamp(i, 0, frames.length - 1); zoom = 1; pan = { x: 0, y: 0 }; original = null; fade = true;
    markCur(); paintPanel(); draw();
  }
  function toStock(i) {
    stockIdx = (i + STOCKS.length) % STOCKS.length;
    roll.stock = stock().key; SETTINGS.lastStock = roll.stock; saveSettings();
    input.rumble(0.18, 0, 25);
    markStock(); save(); paintPanel(); fade = true; draw();
  }

  const wheelSlots = () => [
    { ic: '▦', name: 'Shelf', v: stock().short, run: () => openOverlay(StockBrowser(roll.stock, (k) => toStock(STOCKS.findIndex((s) => s.key === k)))) },
    { ic: '★', name: 'Pinned', v: `${(SETTINGS.pinned || []).length} stocks`, run: () => {
      const p = SETTINGS.pinned || [];
      if (!p.length) { toast('No pinned stocks yet. Pin some from the shelf.'); return; }
      openOverlay(Picker('Pinned stocks', p.map((k) => [k, `${byKey(k).brand} ${byKey(k).name}`]), roll.stock, (k) => toStock(STOCKS.findIndex((s) => s.key === k))));
    } },
    { ic: '✂', name: 'Crop', v: roll.crop === 'orig' ? 'As shot' : roll.crop, run: () => openOverlay(Picker('Crop', [['orig', 'As shot'], ['3:2', '3:2'], ['4:5', '4:5'], ['1:1', '1:1 square'], ['9:16', '9:16']], roll.crop, (v) => { roll.crop = v; changed(); }, 'Follows the way the frame is turned.')) },
    { ic: '↻', name: 'Rotate', v: `${frames[idx]?.rot || 0}°`, run: () => openOverlay(Picker('Rotate this frame', [['90', 'Turn right'], ['-90', 'Turn left'], ['180', 'Turn over'], ['0', 'As the camera saved it']], null, (v) => {
      const f = frames[idx]; f.rot = v === '0' ? 0 : (((f.rot || 0) + +v) % 360 + 360) % 360; refreshThumb(idx); changed();
    })) },
    { ic: '▢', name: 'Borders', v: { none: 'None', white: 'White print', strip: 'Film strip' }[roll.border], run: () => openOverlay(Picker('Borders', [['none', 'None'], ['white', 'White print'], ['strip', 'G5 film strip']], roll.border, (v) => { roll.border = v; changed(); })) },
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
          await g5.writeFile(`${out}${SEP}${base} ${st.short}.jpg`, await render.jpeg(c, (SETTINGS.quality || 92) / 100));
          n++;
          prog.set(n / todo.length, `${n} of ${todo.length}${eta(t0, n, todo.length)}`);
        });
        closeOverlay();
        openOverlay(Confirm('Developed', `${n} frames are in ${roll.name}/Developed.`, 'Show the folder', () => g5.open(out), 'Done'));
      } catch (e) { closeOverlay(); toast('Developing stopped: ' + e.message, 6000); }
    }));
  }

  return {
    title: ['Grain Lab', roll.name],
    mount(root) {
      canvas = h('canvas'); ghost = h('canvas.ghost'); badge = h('div.badge'); busy = h('div.busy');
      const view = h('div.view', {}, canvas, ghost, badge, busy);
      view.addEventListener('dblclick', () => this.actions('zoom'));
      let drag = null;
      view.addEventListener('pointerdown', (e) => { if (zoom > 1) { drag = { x: e.clientX, y: e.clientY }; view.setPointerCapture(e.pointerId); } });
      view.addEventListener('pointermove', (e) => { if (drag) { pan.x += (e.clientX - drag.x) * devicePixelRatio; pan.y += (e.clientY - drag.y) * devicePixelRatio; drag = { x: e.clientX, y: e.clientY }; if (shown) paint(peek && original ? original.canvas : shown); } });
      view.addEventListener('pointerup', () => { drag = null; });
      strip = h('div.filmstrip'); shelf = h('div.shelf'); panel = h('div.panel');
      root.append(h('div.lab', {}, h('div.left', {}, view, strip, shelf), panel));
      paintStrip(); paintShelf(); paintPanel();
      new ResizeObserver(() => { if (shown) paint(shown); }).observe(view);
      if (!frames.length) badge.textContent = 'This roll has no frames.';
      draw();
    },
    leave() { clearTimeout(saveT); g5.saveRoll(dir, roll); },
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
        openOverlay(Menu('Grain Lab', [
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
      const how = await g5.deleteRoll(dir);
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
function StockBrowser(cur, pick) {
  const groups = [['neg', 'Colour negative'], ['slide', 'Slide'], ['xpro', 'Cross-processed'], ['bw', 'Black & white'], ['cine', 'Cine']];
  let root;
  const pinned = () => new Set(SETTINGS.pinned || []);
  function paint() {
    const f = root.querySelector('.focus')?.dataset.key || cur;
    const P = pinned();
    root.replaceChildren(h('h2', {}, 'Film shelf'), h('p.sub', {}, `All ${STOCKS.length} stocks from M-Film. Pin the ones you use to find them on the wheel.`),
      ...groups.flatMap(([k, label]) => {
        const list = STOCKS.filter((s) => s.kind === k);
        if (!list.length) return [];
        return [h('div.group', {}, label), h('div.stockgrid', {}, ...list.map((s) => {
          return h(`button.chip${s.key === cur ? '.cur' : ''}`, { nav: true, 'data-key': s.key, onclick: () => { closeOverlay(); pick(s.key); } },
            canImg(s), h('span.tx', {}, h('span.nm', {}, s.name), h('span.is', {}, s.brand)), P.has(s.key) ? h('span.pinned', {}, '★') : null);
        }))];
      }));
    setFocus(root.querySelector(`[data-key="${f}"]`));
  }
  return {
    noFocus: true,
    mount(el) { root = h('div.sheet.wide'); el.append(root); paint(); },
    hints: () => [['dpad', 'Move', null], ['a', 'Load'], ['menu', 'Pin / unpin'], ['b', 'Back']],
    actions(a) {
      if (a === 'menu') {
        const k = root.querySelector('.focus')?.dataset.key; if (!k) return;
        const p = new Set(SETTINGS.pinned || []); p.has(k) ? p.delete(k) : p.add(k);
        SETTINGS.pinned = STOCKS.map((s) => s.key).filter((x) => p.has(x)); saveSettings(); paint();
        return;
      }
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
        h('button.item', { nav: true, onclick: () => { SETTINGS.scan = { neutral: 'warm', warm: 'cool', cool: 'neutral' }[SETTINGS.scan || 'neutral']; saveSettings(); paint(); } }, 'LarpLab scan style', h('span.r', {}, { neutral: 'Neutral', warm: 'Warm & soft', cool: 'Cool & crisp' }[SETTINGS.scan || 'neutral'])),
        h('button.item', { nav: true, onclick: () => g5.open(INFO.rolls) }, 'Open the Rolls folder', h('span.r', {}, '↗')),
        h('button.item', { nav: true, onclick: () => g5.open(INFO.data) }, 'Open the data folder', h('span.r', {}, '↗'))));
    setFocus(root.querySelectorAll('[data-nav]')[Math.max(0, f)]);
  }
  return { noFocus: true, mount(el) { root = h('div.sheet'); el.append(root); paint(); } };
}
function UpdateSheet() {
  let root;
  const say = (title, sub, ...btns) => { root.replaceChildren(h('h2', {}, title), h('p.sub', {}, sub), ...btns); focusFirst(root); };
  const okBtn = () => h('button.btn', { nav: true, onclick: () => closeOverlay() }, 'OK');
  async function install(u) {
    let off = g5.onProgress((p) => { if (p.what === 'update') { bar.style.width = `${p.of ? Math.round(p.done / p.of * 100) : 50}%`; txt.textContent = `${(p.done / 1048576).toFixed(0)} of ${(p.of / 1048576).toFixed(0)} MB`; } });
    const bar = h('i'), txt = h('p.sub', {}, 'Starting\u2026');
    root.replaceChildren(h('h2', {}, `Downloading ${u.latest}`), h('div.bar', {}, bar), txt);
    try {
      await g5.downloadUpdate(u.asset);
      off();
      say(`${u.latest} is ready`, 'G5 Darkroom will close, swap in the new version, and open again. Your rolls and settings stay as they are.',
        h('div.row3', { style: { gridTemplateColumns: '1fr 1fr', padding: 0 } },
          h('button.btn.primary', { nav: true, onclick: () => { say('Updating\u2026', 'See you in a second.'); g5.installUpdate().catch((e) => say('Couldn\u2019t install', e.message, okBtn())); } }, 'Restart now'),
          h('button.btn', { nav: true, onclick: () => closeOverlay() }, 'Later')));
    } catch (e) { off(); say('Download stopped', e.message, okBtn()); }
  }
  return {
    mount(el) {
      root = h('div.sheet', {}, h('h2', {}, 'Updates'), h('p.sub', {}, `You have version ${INFO.version}. Looking for a newer one\u2026`));
      el.append(root);
      g5.checkUpdate().then((u) => {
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
            ? 'This copy can\u2019t update itself: macOS is running it from a locked spot (that happens when it\u2019s opened straight from Downloads). Move G5 Darkroom into a folder of its own, open it from there, and updates will install themselves. Or get it from the release page.'
            : 'Get it from the release page and put it in place of this one. Your Rolls and data folders stay as they are.',
          h('button.btn.primary', { nav: true, onclick: () => g5.openExternal(u.url) }, 'Open the release page'));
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
    const u = await g5.checkUpdate();
    SETTINGS.lastUpdateCheck = day;
    SETTINGS.updateWaiting = u.newer ? u.latest : null;
    saveSettings();
    if (u.newer) { markUpdate(u.latest); toast(`G5 Darkroom ${u.latest} is out. Home \u2192 Updates to install it.`, 5000); }
  } catch {}
}
function markUpdate(v) {
  if (v && v.localeCompare(INFO.version, undefined, { numeric: true }) <= 0) { SETTINGS.updateWaiting = null; return; }
  const b = [...document.querySelectorAll('.home .btn')].find((x) => x.textContent.startsWith('Updates'));
  if (b) b.textContent = 'Update \u25CF';
}
function CreditsSheet() {
  const link = (t, u) => h('a', { href: '#', onclick: (e) => { e.preventDefault(); g5.openExternal(u); } }, t);
  return {
    mount(el) {
      el.append(h('div.sheet.credits', {}, h('h2', {}, 'Credits'),
        h('p', {}, 'G5 Darkroom by Will Baptist (Media.G5). Version ', INFO.version, '. Free software under the GNU GPL v2: ', link('source on GitHub', 'https://github.com/utvugrusty/g5-darkroom'), '.'),
        h('p', {}, 'The film stocks, their colour tables and the darkroom’s maths (exposure, halation, grain) come from ', link('M-Film', 'https://github.com/HNGSeries/mfilm-canon-film-simulation'), ', film simulation for Canon cameras on Magic Lantern, GPL v2.'),
        h('p', {}, 'Colour for many stocks comes from ', link('spektrafilm', 'https://github.com/andreavolpato/spektrafilm'), ' by Andrea Volpato, and from Pat David’s ', link('film emulation LUTs', 'https://github.com/patdavid/Film-Luts'), ', both under CC BY-SA 4.0.'),
        h('p', {}, 'RAW files are read with ', link('LibRaw', 'https://www.libraw.org'), ' (LGPL 2.1 / CDDL), through ', link('libraw-wasm', 'https://github.com/ybouane/LibRaw-Wasm'), '.'),
        h('p', {}, 'Film names are the trademarks of their makers and are used only to say which film a look is modelled on. G5 Darkroom is not connected with Kodak, Fujifilm, Ilford, CineStill or any film maker.'),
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
    larp: true, title: ['LarpLab', 'Load film'],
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
function LarpDevelop(dir, roll) {
  const s = byKey(roll.stock);
  const frames = roll.frames || [];
  async function run() {
    const prog = openOverlay(Progress('In the tank', `Developing ${frames.length} frames of ${s.short}`));
    try {
      for (let i = 0; i < frames.length; i++) {
        const f = frames[i];
        const r = await lab.developPreview(framePath(dir, f), roll, f, s);
        f.autoEV = Math.round(r.ev * 100) / 100;
        f.taken = r.meta.timestamp && +r.meta.timestamp > 0 ? +r.meta.timestamp : f.time;
        const c = render.shape(lab.toCanvas(r), 0, 'orig');
        if (roll.date) render.stamp(c, f.taken);
        await g5.writeFile(`${dir}${SEP}.scans${SEP}${String(i + 1).padStart(4, '0')}.jpg`, await render.jpeg(c, 0.9));
        prog.set((i + 1) / frames.length, `${i + 1} of ${frames.length}`);
      }
      roll.developed = true; roll.developedAt = Date.now();
      await g5.saveRoll(dir, roll);
      closeOverlay();
      go(LarpResults(dir, roll));
    } catch (e) { closeOverlay(); toast('The lab stopped: ' + e.message, 6000); }
  }
  return {
    larp: true, title: ['LarpLab', roll.name],
    mount(root) {
      root.append(h('div.pageform', {}, h('h1', {}, `${roll.name} is in the canister`),
        h('p.sub', {}, `${frames.length} exposures on ${s.brand} ${s.name}${roll.push ? `, to be ${fmtPush(roll.push).toLowerCase()}` : ''}. Develop it to see what you got.`),
        h('button.btn.primary', { nav: true, style: { width: '100%', height: '60px', fontSize: '18px' }, onclick: run }, 'Develop')));
    },
    hints: () => [['a', 'Develop'], ['b', 'Home']],
    back: () => go(Home()),
  };
}

// ---------- LARPLAB: the developed roll, on strips
function LarpResults(dir, roll) {
  const s = byKey(roll.stock);
  const frames = roll.frames || [];
  const scans = [];
  let box;
  async function loadScan(i) {
    if (scans[i]) return scans[i];
    const bytes = await g5.readFile(`${dir}${SEP}.scans${SEP}${String(i + 1).padStart(4, '0')}.jpg`);
    const bm = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
    const c = new OffscreenCanvas(bm.width, bm.height); c.getContext('2d').drawImage(bm, 0, 0);
    return (scans[i] = c);
  }
  async function paint() {
    box.replaceChildren();
    for (let r = 0; r * 6 < frames.length; r++) {
      const row = [];
      for (let i = r * 6; i < Math.min(frames.length, r * 6 + 6); i++) row.push({ canvas: await loadScan(i).catch(() => new OffscreenCanvas(3, 2)), index: i });
      const st = render.strip(row, s, 200, { push: roll.push });
      const cv = h('canvas', { width: st.width, height: st.height });
      cv.getContext('2d').drawImage(st, 0, 0);
      const wrap = h('div.frames.s.rise', { style: { width: `${Math.min(100, row.length / 6 * 100)}%` } }, cv);
      const cellW = 1 / (row.length + (row.length + 1) * (2 / 36));
      row.forEach((f, k) => wrap.append(h('button.hit', { nav: true, style: { left: `${(2 / 36 * cellW + k * cellW * (1 + 2 / 36)) * 100}%`, width: `${cellW * 100}%` }, onclick: () => big(f.index) })));
      box.append(wrap);
    }
    focusFirst(box);
  }
  function big(i) {
    openOverlay({
      mount(el) {
        el.className = 'bigview';
        loadScan(i).then((c) => { const st = render.stripFrame(c, i, s, { push: roll.push }); const cv = h('canvas', { width: st.width, height: st.height }); cv.getContext('2d').drawImage(st, 0, 0); el.append(cv); });
      },
      hints: () => [['b', 'Back']],
      actions(a) { if (a === 'a' || a === 'b') { closeOverlay(); return; } return true; },
    });
  }
  async function exportRoll(what) {
    const out = `${dir}${SEP}Developed`;
    const prog = openOverlay(Progress('Printing', ''));
    try {
      let done = 0;
      const total = (what !== 'sheets' ? frames.length : 0) + (what !== 'frames' ? 1 : 0);
      if (what !== 'sheets') {
        const t0 = performance.now();
        await lab.runLanes(frames.map((f, i) => [f, i]), async ([f, i], lane) => {
          const r = await lab.developFull(framePath(dir, f), roll, f, s, {}, lane);
          let c = render.finish(lab.toCanvas(r), f, i, { ...roll, border: 'strip' }, s, roll.date ? f.taken || f.time : null);
          c = sized(c);
          await g5.writeFile(`${out}${SEP}${roll.name} - ${String(i + 1).padStart(2, '0')}.jpg`, await render.jpeg(c, (SETTINGS.quality || 92) / 100));
          done++;
          prog.set(done / total, `${done} of ${frames.length} frames${eta(t0, done, frames.length)}`);
        });
      }
      if (what !== 'frames') {
        prog.set(done / total, 'Contact sheets');
        const list = [];
        for (let i = 0; i < frames.length; i++) list.push({ canvas: await loadScan(i), index: i });
        const sheets = render.contactSheets(list, s, roll);
        for (let k = 0; k < sheets.length; k++) await g5.writeFile(`${out}${SEP}${roll.name} - Contact sheet${sheets.length > 1 ? ' ' + (k + 1) : ''}.jpg`, await render.jpeg(sheets[k], 0.92));
        prog.set(1);
      }
      closeOverlay();
      openOverlay(Confirm('Printed', `Your prints are in ${roll.name}/Developed.`, 'Show the folder', () => g5.open(out), 'Done'));
    } catch (e) { closeOverlay(); toast('Printing stopped: ' + e.message, 6000); }
  }
  return {
    larp: true, title: ['LarpLab', roll.name, `${s.short}${roll.push ? ' ' + fmtPush(roll.push) : ''}`],
    mount(root) { box = h('div'); root.append(h('div.results', {}, box)); paint(); },
    hints: () => [['dpad', 'Move', null], ['a', 'Look closer'], ['menu', 'Print'], ['b', 'Home']],
    actions(a) {
      if (a === 'menu') {
        openOverlay(Menu('Print the roll', [
          ['Frames and contact sheets', () => exportRoll('both')],
          ['Just the frames, on film strips', () => exportRoll('frames')],
          ['Just the contact sheets', () => exportRoll('sheets')],
          ['Home', () => go(Home())],
          [`Delete ${roll.name}\u2026`, () => deleteRoll(dir, roll, () => go(Home()))],
        ]));
        return;
      }
      return false;
    },
    back: () => go(Home()),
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
  INFO = await g5.info();
  SEP = INFO.platform === 'win32' ? '\\' : '/';
  SETTINGS = await g5.getSettings();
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
