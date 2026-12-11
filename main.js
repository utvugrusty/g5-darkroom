// G5 Darkroom: the app's window, its files, and the cards it reads from.
const { app, BrowserWindow, protocol, ipcMain, dialog, shell, net, screen } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');

const RAW_EXT = new Set(['.nef', '.nrw', '.arw', '.srf', '.sr2', '.cr2', '.cr3', '.crw', '.raf', '.dng', '.orf', '.rw2', '.pef', '.srw', '.3fr', '.iiq', '.erf', '.kdc', '.mrw', '.x3f']);
const REPO = 'utvugrusty/g5-darkroom';

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

// ---- where the app keeps its things: next to the app itself, so a flash drive carries everything
function portableBase() {
  if (process.env.PORTABLE_EXECUTABLE_DIR) return process.env.PORTABLE_EXECUTABLE_DIR;   // Windows portable .exe
  if (process.env.APPIMAGE) return path.dirname(process.env.APPIMAGE);                     // Steam Deck / Linux AppImage
  if (!app.isPackaged) return path.join(__dirname, 'dev-home');
  const exe = app.getPath('exe');
  if (process.platform === 'darwin') {
    const i = exe.indexOf('.app/');
    const bundle = i > 0 ? exe.slice(0, i + 4) : exe;
    if (bundle.includes('/AppTranslocation/')) return null;  // macOS moved it somewhere read-only
    return path.dirname(bundle);
  }
  return path.dirname(exe);
}
function writable(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const t = path.join(dir, '.g5-write-test');
    fs.writeFileSync(t, '');
    fs.unlinkSync(t);
    return true;
  } catch { return false; }
}
let HOME, DATA, ROLLS, portable = true;
function setupDirs() {
  let base = portableBase();
  if (!base || !writable(path.join(base, 'data'))) {
    base = app.getPath('userData');
    portable = false;
  }
  HOME = base;
  DATA = path.join(base, 'data');
  ROLLS = path.join(base, 'Rolls');
  fs.mkdirSync(DATA, { recursive: true });
  fs.mkdirSync(ROLLS, { recursive: true });
  app.setPath('userData', path.join(DATA, 'electron'));  // keep even the browser's cache on the drive
}

function readJSON(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}
function writeJSON(p, v) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(v, null, 1));
  fs.renameSync(tmp, p);
}

// ---- cards
async function listRaw(dir, depth = 0, out = []) {
  let ents;
  try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth < 4) await listRaw(p, depth + 1, out);
    else if (e.isFile() && RAW_EXT.has(path.extname(e.name).toLowerCase())) {
      try { const st = await fsp.stat(p); out.push({ path: p, name: e.name, size: st.size, mtime: st.mtimeMs }); } catch {}
    }
  }
  return out;
}
async function volumes() {
  const roots = [];
  if (process.platform === 'darwin') {
    for (const v of await fsp.readdir('/Volumes').catch(() => [])) roots.push(path.join('/Volumes', v));
  } else if (process.platform === 'win32') {
    for (let c = 68; c <= 90; c++) { const d = String.fromCharCode(c) + ':\\'; if (fs.existsSync(d)) roots.push(d); }
  } else {
    const user = os.userInfo().username;
    for (const base of [`/run/media/${user}`, `/media/${user}`, '/media', '/mnt']) {
      for (const v of await fsp.readdir(base).catch(() => [])) roots.push(path.join(base, v));
    }
  }
  return roots;
}
function importKey(f) { return `${f.name}|${f.size}|${Math.round(f.mtime / 1000)}`; }
async function scanCards() {
  const done = readJSON(path.join(DATA, 'imported.json'), {});
  const cards = [];
  for (const root of await volumes()) {
    const dcim = path.join(root, 'DCIM');
    if (!fs.existsSync(dcim)) continue;
    const files = (await listRaw(dcim)).sort((a, b) => a.mtime - b.mtime || a.name.localeCompare(b.name));
    for (const f of files) { f.importedIn = done[importKey(f)] || null; f.imported = !!f.importedIn; }
    cards.push({ root, name: path.basename(root) || root, files });
  }
  return cards;
}

// ---- rolls
function rollPath(dir, f) { return path.isAbsolute(f) ? f : path.join(dir, f); }
function nextRoll() {
  let n = 0;
  for (const d of fs.readdirSync(ROLLS)) { const m = /^Roll (\d+)/.exec(d); if (m) n = Math.max(n, +m[1]); }
  return n + 1;
}
function newRoll(meta) {
  const n = nextRoll();
  const t = new Date();
  const day = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  const name = `Roll ${String(n).padStart(3, '0')}`;
  const dir = path.join(ROLLS, `${name} - ${day}`);
  fs.mkdirSync(dir, { recursive: true });
  const roll = { version: 1, name, number: n, created: Date.now(), ...meta };
  writeJSON(path.join(dir, 'roll.json'), roll);
  return { dir, roll };
}

function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const win = new BrowserWindow({
    width: Math.min(1280, width), height: Math.min(800, height), minWidth: 960, minHeight: 600,
    backgroundColor: '#0b0a09', title: 'G5 Darkroom', autoHideMenuBar: true,
    fullscreen: !!process.env.SteamDeck || (process.platform === 'linux' && width <= 1280 && height <= 800),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false },
  });
  win.loadURL('app://g5/app/index.html');
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') win.setFullScreen(!win.isFullScreen());
    if (input.type === 'keyDown' && input.key === 'F12' ) win.webContents.toggleDevTools();
  });
  return win;
}

const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };

app.whenReady().then(() => {
  setupDirs();
  const root = app.getAppPath();
  protocol.handle('app', async (req) => {
    const u = new URL(req.url);
    let file;
    if (u.host === 'g5') file = path.join(root, decodeURIComponent(u.pathname));
    else return new Response('', { status: 404 });
    if (!file.startsWith(root)) return new Response('', { status: 403 });
    try {
      const body = await fsp.readFile(file);
      return new Response(body, { headers: {
        'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
        'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp',
        'Cross-Origin-Resource-Policy': 'same-origin', 'Cache-Control': 'no-cache' } });
    } catch { return new Response('', { status: 404 }); }
  });

  ipcMain.handle('info', () => ({ version: app.getVersion(), platform: process.platform, home: HOME, data: DATA, rolls: ROLLS, portable }));
  ipcMain.handle('settings:get', () => readJSON(path.join(DATA, 'settings.json'), {}));
  ipcMain.handle('settings:set', (e, s) => writeJSON(path.join(DATA, 'settings.json'), s));
  ipcMain.handle('readFile', async (e, p) => { const b = await fsp.readFile(p); return new Uint8Array(b.buffer, b.byteOffset, b.byteLength); });
  ipcMain.handle('writeFile', async (e, p, data) => { await fsp.mkdir(path.dirname(p), { recursive: true }); await fsp.writeFile(p, Buffer.from(data)); });
  ipcMain.handle('cards', () => scanCards());
  ipcMain.handle('pickFolder', async (e) => {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { properties: ['openDirectory'], title: 'Pick a folder of RAW photos' });
    if (r.canceled || !r.filePaths[0]) return null;
    const files = (await listRaw(r.filePaths[0])).sort((a, b) => a.mtime - b.mtime || a.name.localeCompare(b.name));
    return { folder: r.filePaths[0], files };
  });
  ipcMain.handle('rolls', () => {
    const out = [];
    for (const d of fs.readdirSync(ROLLS)) {
      const dir = path.join(ROLLS, d);
      const roll = readJSON(path.join(dir, 'roll.json'), null);
      if (!roll) continue;
      let mtime = 0; try { mtime = fs.statSync(path.join(dir, 'roll.json')).mtimeMs; } catch {}
      out.push({ dir, roll, mtime });
    }
    return out.sort((a, b) => b.mtime - a.mtime);
  });
  ipcMain.handle('roll:save', (e, dir, roll) => { if (fs.existsSync(dir)) writeJSON(path.join(dir, 'roll.json'), roll); });
  ipcMain.handle('roll:path', (e, dir, f) => rollPath(dir, f));
  // make a roll: files from a card are copied into it; files from a folder stay where they are
  ipcMain.handle('roll:new', async (e, meta, files, copy) => {
    const { dir, roll } = newRoll(meta);
    const frames = [];
    const done = readJSON(path.join(DATA, 'imported.json'), {});
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      let ref = f.path;
      if (copy) {
        let name = f.name;
        while (fs.existsSync(path.join(dir, 'RAW', name))) name = '_' + name;
        await fsp.mkdir(path.join(dir, 'RAW'), { recursive: true });
        await fsp.copyFile(f.path, path.join(dir, 'RAW', name));
        await fsp.utimes(path.join(dir, 'RAW', name), new Date(), new Date(f.mtime)).catch(() => {});
        ref = `RAW/${name}`;
        done[importKey(f)] = roll.name;
      }
      frames.push({ file: ref, name: f.name, time: f.mtime, ev: 0, rot: 0, mark: null });
      e.sender.send('progress', { what: 'import', done: i + 1, of: files.length });
    }
    if (copy) writeJSON(path.join(DATA, 'imported.json'), done);
    roll.frames = frames;
    writeJSON(path.join(dir, 'roll.json'), roll);
    return { dir, roll };
  });
  // delete a roll: to the Trash if the drive has one, and its photos can come in from the card again
  ipcMain.handle('roll:delete', async (e, dir) => {
    const full = path.resolve(dir);
    if (path.dirname(full) !== path.resolve(ROLLS)) throw new Error('That isn\'t a roll folder.');
    const roll = readJSON(path.join(full, 'roll.json'), null);
    if (roll) {
      const done = readJSON(path.join(DATA, 'imported.json'), {});
      for (const k of Object.keys(done)) if (done[k] === roll.name) delete done[k];
      writeJSON(path.join(DATA, 'imported.json'), done);
    }
    try { await shell.trashItem(full); return 'trash'; }
    catch { await fsp.rm(full, { recursive: true, force: true }); return 'deleted'; }
  });
  ipcMain.handle('open', (e, p) => shell.openPath(p));
  ipcMain.handle('openExternal', (e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
  ipcMain.handle('update:check', async () => {
    const r = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { 'User-Agent': 'G5-Darkroom' } });
    if (!r.ok) throw new Error(`GitHub said ${r.status}`);
    const j = await r.json();
    return { latest: String(j.tag_name || '').replace(/^v/, ''), current: app.getVersion(), url: j.html_url, notes: j.body || '' };
  });
  ipcMain.handle('quit', () => app.quit());

  createWindow();
});
app.on('window-all-closed', () => app.quit());
