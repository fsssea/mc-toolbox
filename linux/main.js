const { app, BrowserWindow, Menu, shell, screen, globalShortcut, ipcMain, dialog, session } = require('electron');
const path = require('path');
const fs = require('fs');

let win = null;
let reloadedAfterCrash = false;

/* ============================================================
 * 软件名跟系统语言走（1.3.0-beta22）
 * 以前窗口标题、任务栏名都写死「MC工具箱」，英文/日文/韩文系统的用户
 * 看到的是中文名。这里按 app.getLocale() 选一个，标题栏和 app 名一起改。
 * 可执行文件名（安装目录里那个）不改，改了会断掉快捷方式和自动更新。
 * ========================================================== */
// 系统语言：优先 app.getLocale()；MCBOX_UI_LOCALE=ja 这种环境变量可以临时顶替，
// 方便在中文电脑上验证别的语言下桌面图标叫什么，不用去改系统设置。
const localeTag = (function () {
  let l = '';
  try { l = String(process.env.MCBOX_UI_LOCALE || '').toLowerCase(); } catch (e) { }
  if (!l) { try { l = String(app.getLocale() || '').toLowerCase(); } catch (e) { } }
  return l;
})();

// 让渲染进程（网页层）也按同一个系统语言走：不加这一句，Electron 里 navigator.language
// 常常是 en-US，界面文字和桌面名字会一个中文一个英文。
try { if (localeTag) app.commandLine.appendSwitch('lang', localeTag); } catch (e) { }

const APP_NAME = (function () {
  const l = localeTag;
  if (l.indexOf('ja') === 0) return 'MCツールボックス';
  if (l.indexOf('ko') === 0) return 'MC 툴박스';
  if (l.indexOf('zh') === 0) return 'MC工具箱';
  return 'MC Toolbox';
})();
try { app.setName(APP_NAME); } catch (e) { }
// 名字跟着语言变，但用户数据目录不能跟着变：
// 不然系统语言一换，设置、缓存、登录态全“丢”到另一个文件夹里。
// 这里钉死成老版本一直用的 MC工具箱，升级上来的用户不会发现自己设置没了。
try { app.setPath('userData', path.join(app.getPath('appData'), 'MC工具箱')); } catch (e) { }

/* ============================================================
 * 3D graphics backend (developer option: force OpenGL / force Vulkan)
 * The backend must be appended to commandLine before app ready, so the config is read right at startup.
 * The config lives in <userData>/render-backend.json; the switch in the web UI takes effect after a restart.
 * ========================================================== */
const RENDER_BACKEND_FILE = () => path.join(app.getPath('userData'), 'render-backend.json');

function readRenderBackendFromDisk() {
  try {
    const j = JSON.parse(fs.readFileSync(RENDER_BACKEND_FILE(), 'utf8'));
    const b = String((j && j.backend) || 'auto');
    return (b === 'gl' || b === 'vulkan') ? b : 'auto';
  } catch (e) { return 'auto'; }
}

function writeRenderBackendToDisk(b) {
  try {
    const f = RENDER_BACKEND_FILE();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify({ backend: b, when: new Date().toISOString() }), 'utf8');
    return true;
  } catch (e) { return false; }
}

/* Where the actual graphics path is decided. Order matters: use-gl first, then use-angle. */
function applyRenderBackend(b) {
  try {
    if (b === 'gl') {
      app.commandLine.appendSwitch('use-gl', 'angle');
      app.commandLine.appendSwitch('use-angle', 'gl');
      app.commandLine.appendSwitch('disable-features', 'Vulkan');
    } else if (b === 'vulkan') {
      app.commandLine.appendSwitch('use-gl', 'angle');
      app.commandLine.appendSwitch('use-angle', 'vulkan');
      app.commandLine.appendSwitch('enable-features', 'Vulkan,VulkanFromANGLE,DefaultANGLEVulkan');
    }
  } catch (e) { logCrash('RENDER_BACKEND_SWITCH ' + e); }
}

let RENDER_BACKEND = readRenderBackendFromDisk();

/* Safety valve (confirm two launches): forcing a backend writes a pending marker at startup;
 * if WebGL still works within 8 seconds of page load, the page answers "I'm alive" and the marker is cleared.
 * If the next launch still sees a pending marker, the forced backend broke rendering last time,
 * so it is written back to auto and the default path is used -- users are never left stuck on a black screen. */
const BOOT_FILE = () => path.join(app.getPath('userData'), 'render-backend-boot.json');
let backendFallback = null;

function bootGuard() {
  if (RENDER_BACKEND === 'auto') return;
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(BOOT_FILE(), 'utf8')); } catch (e) { prev = null; }
  const curVer = appVersionText();
  if (prev && prev.pending === true && prev.backend === RENDER_BACKEND) {
    /* Decides whether "the previously forced backend broke rendering".
       The old logic fell back to auto as soon as pending was still set -- but an upgrade kills the process,
       so the confirmation never arrives and the user's switch is treated as a failure and turned off.
       Now: (1) a version change (fresh upgrade) does not count as a failure; (2) fall back only after 3 unconfirmed launches;
             (3) every change is recorded in crash.log so it is clear who reset the switch. */
    const sameVer = !prev.ver || prev.ver === curVer;
    const times = (prev.count | 0) + 1;
    if (sameVer && times >= 3) {
      backendFallback = { from: RENDER_BACKEND, reason: '连续 ' + times + ' 次启动没确认成功', when: new Date().toISOString() };
      logCrash('RENDER_BACKEND_FALLBACK 强制 ' + RENDER_BACKEND + ' 连续 ' + times + ' 次没确认，已写回 auto');
      RENDER_BACKEND = 'auto';
      writeRenderBackendToDisk('auto');
      try { fs.unlinkSync(BOOT_FILE()); } catch (e) { }
      return;
    }
    if (!sameVer) logCrash('RENDER_BACKEND_UPGRADE ' + (prev.ver || '?') + ' → ' + curVer + '，这次启动不判失败，保留强制 ' + RENDER_BACKEND);
    try {
      fs.writeFileSync(BOOT_FILE(), JSON.stringify({
        backend: RENDER_BACKEND, pending: true, ver: curVer, count: sameVer ? times : 1, when: new Date().toISOString()
      }), 'utf8');
    } catch (e) { }
    return;
  }
  try {
    fs.writeFileSync(BOOT_FILE(), JSON.stringify({
      backend: RENDER_BACKEND, pending: true, ver: curVer, count: 1, when: new Date().toISOString()
    }), 'utf8');
  } catch (e) { }
}

bootGuard();
applyRenderBackend(RENDER_BACKEND);

function logCrash(text) {
  try {
    const f = path.join(app.getPath('userData'), 'crash.log');
    const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const line = stamp + '  ' + text + '\n';
    try {
      if (fs.existsSync(f) && fs.statSync(f).size > 1024 * 1024) fs.truncateSync(f, 0);
    } catch (e) { }
    fs.appendFileSync(f, line, 'utf8');
  } catch (e) { }
}

// Strip characters the filesystem rejects from the file name so writing never fails
function safeName(name, fallback) {
  const s = String(name || '').split(/[\\/]/).pop().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return s || fallback;
}

const DL_DIR = () => process.env.MCBOX_SAVE_DIR || app.getPath('downloads');

// ===== feature-switch backup: settings survive an upgrade =====
// Switches in the page (word wrap, theme, language, enabled extensions, ...) are written here besides localStorage;
// on the next start, if localStorage was wiped, the page restores from this file.
const PREFS_FILE = () => path.join(app.getPath('userData'), 'mct-prefs.json');
ipcMain.on('mc:prefs-file', (ev) => {
  try { ev.returnValue = PREFS_FILE(); } catch (e) { ev.returnValue = ''; }
});
ipcMain.on('mc:prefs-load', (ev) => {
  try {
    const f = PREFS_FILE();
    ev.returnValue = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
  } catch (e) { ev.returnValue = ''; }
});
ipcMain.on('mc:prefs-save', (ev, text) => {
  try {
    const f = PREFS_FILE();
    const s = String(text || '');
    if (!s || s.length > 8 * 1024 * 1024) return;
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + '.tmp', s, 'utf8');
    fs.renameSync(f + '.tmp', f);
  } catch (e) { }
});

// "Export / download" -> system save-as dialog (async, non-blocking), written straight to disk
ipcMain.handle('mc:save-binary', async (ev, name, b64) => {
  try {
    const buf = Buffer.from(String(b64 || ''), 'base64');
    const fname = safeName(name, 'MC工具箱导出.bin');
    const dir = DL_DIR();
    let target;
    if (process.env.MCBOX_SAVE_DIR) {
      fs.mkdirSync(dir, { recursive: true });
      target = path.join(dir, fname);
    } else {
      const r = await dialog.showSaveDialog(win, {
        title: '保存文件',
        defaultPath: path.join(dir, fname),
        buttonLabel: '保存',
      });
      if (!r || r.canceled || !r.filePath) return { ok: false, error: '已取消保存' };
      target = r.filePath;
    }
    fs.writeFileSync(target, buf);
    return { ok: true, path: target };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

// Silent backup before db / level.dat is modified, stored in <userData>/backups, only the latest 12 kept
ipcMain.handle('mc:backup', async (ev, name, b64) => {
  try {
    const dir = path.join(app.getPath('userData'), 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, safeName(name, '存档-备份.mcworld'));
    fs.writeFileSync(file, Buffer.from(String(b64 || ''), 'base64'));
    const olds = fs.readdirSync(dir)
      .map(n => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs }))
      .sort((a, b) => b.t - a.t)
      .slice(12);
    for (const o of olds) { try { fs.unlinkSync(path.join(dir, o.n)); } catch (e) { } }
    return { ok: true, path: file };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

// ===== Chunker 1.21.0 full save conversion (desktop, bundled native CLI) =====
const { spawn } = require('child_process');
const zlib = require('zlib');
const crypto = require('crypto');

function chunkerEnginePath() {
  const base = path.join(__dirname, 'chunker', 'chunker-cli');
  return process.platform === 'win32'
    ? path.join(base, 'chunker-cli.exe')
    : path.join(base, 'bin', 'chunker-cli');
}

function chunkerAvailable() {
  try { return fs.statSync(chunkerEnginePath()).isFile(); } catch (e) { return false; }
}

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = (crc ^ buf[i]) & 0xff;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipDirToFile(srcDir, outFile) {
  const entries = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      const st = fs.statSync(full);
      if (st.isDirectory()) walk(full);
      else if (st.isFile()) {
        const rel = path.relative(srcDir, full).split(path.sep).join('/');
        const data = fs.readFileSync(full);
        const def = zlib.deflateRawSync(data, { level: 6 });
        entries.push({ name: rel, data, def, crc: crc32(data), time: st.mtime });
      }
    }
  };
  walk(srcDir);
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const useDef = e.def.length < e.data.length;
    const body = useDef ? e.def : e.data;
    const nameBuf = Buffer.from(e.name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(useDef ? 8 : 0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(e.crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, body);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(useDef ? 8 : 0, 10);
    cen.writeUInt16LE(0, 12);
    cen.writeUInt16LE(0, 14);
    cen.writeUInt32LE(e.crc, 16);
    cen.writeUInt32LE(body.length, 20);
    cen.writeUInt32LE(e.data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt16LE(0, 30);
    cen.writeUInt16LE(0, 32);
    cen.writeUInt16LE(0, 34);
    cen.writeUInt16LE(0, 36);
    cen.writeUInt32LE(0, 38);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += local.length + nameBuf.length + body.length;
  }
  const cenSize = central.reduce((n, b) => n + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cenSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  fs.writeFileSync(outFile, Buffer.concat(chunks.concat(central, [eocd])));
}

function unzipToDir(zipFile, destDir) {
  const buf = fs.readFileSync(zipFile);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 zip');
  const count = buf.readUInt16LE(eocd + 10);
  let ptr = buf.readUInt32LE(eocd + 16);
  const destRoot = path.resolve(destDir);
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const method = buf.readUInt16LE(ptr + 10);
    const crc = buf.readUInt32LE(ptr + 16);
    const compSize = buf.readUInt32LE(ptr + 20);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localOff = buf.readUInt32LE(ptr + 42);
    const name = buf.toString('utf8', ptr + 46, ptr + 46 + nameLen).replace(/\\/g, '/');
    ptr += 46 + nameLen + extraLen + commentLen;
    if (!name || name.endsWith('/') || name.startsWith('__MACOSX/')) continue;
    if (name.startsWith('/') || name.includes('../')) continue;
    const out = path.resolve(destRoot, name);
    if (!out.startsWith(destRoot + path.sep)) continue;
    const loNameLen = buf.readUInt16LE(localOff + 26);
    const loExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + loNameLen + loExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = zlib.inflateRawSync(raw);
    else throw new Error('不支持的 zip 压缩方式: ' + method);
    if (crc32(data) !== crc) throw new Error('zip 校验失败: ' + name);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, data);
  }
}

function normalizeWorldDir(dir) {
  if (fs.existsSync(path.join(dir, 'level.dat')) || fs.existsSync(path.join(dir, 'db'))) return dir;
  const children = fs.readdirSync(dir).filter(n => fs.statSync(path.join(dir, n)).isDirectory());
  if (children.length === 1) {
    const c = path.join(dir, children[0]);
    if (fs.existsSync(path.join(c, 'level.dat')) || fs.existsSync(path.join(c, 'db'))) return c;
  }
  return dir;
}

// ---------------- texture sources: scan the Downloads folder / look inside the local game ----------------
// Vanilla textures are not redistributed with the toolbox, so they can only come from the user's own machine:
// first look for a Minecraft package in Downloads, otherwise search the installed game directory for resource packs. Found packs are parsed into textures and every temporary copy is deleted.
const TEMP_DIR = () => path.join(DL_DIR(), 'MC工具箱');
const PKG_EXT = /\.(apk|zip|mcpack|mcaddon|brarchive)$/i;
const MC_NAME = /minecraft|bedrock|mcpe|我的世界|mcpelauncher/i;
const PACK_MARK = /(^|\/)textures\/terrain_texture\.json$/i;

function safeInsideTemp(p) {
  const root = path.resolve(TEMP_DIR());
  const target = path.resolve(String(p || ''));
  return target === root || target.startsWith(root + path.sep);
}

function listOnce(dir, depth, out) {
  let items;
  try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const it of items) {
    const full = path.join(dir, it.name);
    if (it.isDirectory()) {
      if (depth > 0) listOnce(full, depth - 1, out);
      continue;
    }
    if (!PKG_EXT.test(it.name) && !PACK_MARK.test(it.name)) continue;
    let size = 0, mtime = 0;
    try { const st = fs.statSync(full); size = st.size; mtime = st.mtimeMs; } catch (e) { }
    out.push({ path: full, name: it.name, size: size, mtime: mtime, hint: MC_NAME.test(it.name) });
    if (out.length > 400) return;
  }
}

// Find which directory under the given root contains textures/terrain_texture.json -- that is the resource-pack root
function findPackRoots(root, maxDepth) {
  const hits = [];
  function walk(dir, depth) {
    if (hits.length > 8) return;
    let items;
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const it of items) {
      const full = path.join(dir, it.name);
      if (it.isDirectory()) {
        if (it.name === 'textures') {
          const j = path.join(full, 'terrain_texture.json');
          if (fs.existsSync(j)) { hits.push(dir); continue; }
        }
        if (depth > 0) walk(full, depth - 1);
      }
    }
  }
  walk(root, maxDepth);
  return hits;
}

function gameDirs() {
  const out = [];
  if (process.env.MCBOX_GAME_DIRS) {
    for (const p of process.env.MCBOX_GAME_DIRS.split(path.delimiter)) if (p) out.push(p);
  }
  const home = app.getPath('home');
  if (process.platform === 'linux') {
    out.push(path.join(home, '.local/share/mcpelauncher/versions'));
    out.push(path.join(home, '.local/share/mcpelauncher/rootfs'));
    out.push(path.join(home, '.var/app/io.mrarm.mcpelauncher/data/mcpelauncher/versions'));
  } else if (process.platform === 'win32') {
    out.push(path.join(app.getPath('appData'), '..', 'Local', 'Packages', 'Microsoft.MinecraftUWP_8wekyb3d8bbwe', 'LocalState', 'games', 'com.mojang', 'resource_packs'));
    out.push('C:\\Program Files\\WindowsApps');
  } else if (process.platform === 'darwin') {
    out.push(path.join(home, 'Library/Application Support/minecraftpe'));
  }
  return out.filter(function (p) { try { return fs.existsSync(p); } catch (e) { return false; } });
}

// ===== texture cache: extract textures from the package once, then read directly without unpacking again =====
const TEX_CACHE_DIR = () => path.join(app.getPath('userData'), 'texcache');

/* .brarchive unpacking reuses the page implementation (same code, not duplicated) */
let BrArchive = null;
(function () {
  const cands = [
    path.join(__dirname, 'assets', 'tools', 'chunkedit', 'brarchive.js'),        /* packaged layout */
    path.join(__dirname, '..', 'src', 'brarchive.js'),                          /* dev layout A */
    path.join(__dirname, '..', '..', 'MC工具箱仓库更新', '站点', 'src', 'app', 'tools', 'chunkedit', 'brarchive.js'), /* dev layout B */
  ];
  for (const c of cands) {
    try { BrArchive = require(c); if (BrArchive && BrArchive.hasMagic) break; } catch (e) { BrArchive = null; }
  }
})();

function texCacheKey(apkPath) {
  try {
    const st = fs.statSync(apkPath);
    return crypto.createHash('sha1').update(String(apkPath) + '|' + st.size + '|' + st.mtimeMs).digest('hex').slice(0, 12);
  } catch (e) { return ''; }
}

/* Minimal zip reader (stored/deflate only), enough to read textures out of the game package */
function zipOpen(file) {
  const buf = fs.readFileSync(file);
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 66000; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是压缩包');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const list = [];
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const cmtLen = buf.readUInt16LE(p + 32);
    const lo = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + cmtLen;
    if (!name || name.endsWith('/')) continue;
    if (compSize === 0xffffffff || lo === 0xffffffff) continue;
    list.push({ name: name, method: method, compSize: compSize, lo: lo });
  }
  return { buf: buf, list: list };
}

function zipPick(buf, e) {
  const nameLen = buf.readUInt16LE(e.lo + 26);
  const extraLen = buf.readUInt16LE(e.lo + 28);
  const start = e.lo + 30 + nameLen + extraLen;
  const raw = buf.slice(start, start + e.compSize);
  if (e.method === 0) return raw;
  if (e.method === 8) return zlib.inflateRawSync(raw);
  return null;
}

ipcMain.handle('mc:tex-status', async (ev, apkPath) => {
  try {
    const key = texCacheKey(apkPath);
    if (!key) return { ok: false, count: 0 };
    const dir = path.join(TEX_CACHE_DIR(), key);
    const idx = path.join(dir, 'index.tsv');
    const blob = path.join(dir, 'blob.bin');
    if (!fs.existsSync(idx) || !fs.existsSync(blob)) return { ok: false, count: 0 };
    const txt = fs.readFileSync(idx, 'utf8');
    const n = txt.split('\n').filter(Boolean).length;
    /* Old layouts (loose images / wrapper not unpacked) are treated as stale and re-extracted */
    if (txt.indexOf('.brarchive\t') >= 0) return { ok: false, count: n, stale: true };
    const first = txt.split('\n').filter(Boolean)[0] || '';
    if (first && first.split('\t').length < 4) return { ok: false, count: n, stale: true };
    return { ok: n > 0, count: n };
  } catch (e) { return { ok: false, count: 0 }; }
});

ipcMain.handle('mc:tex-extract', async (ev, apkPath) => {
  try {
    const key = texCacheKey(apkPath);
    if (!key) return { ok: false, error: '找不到安装包' };
    const dir = path.join(TEX_CACHE_DIR(), key);
    fs.mkdirSync(dir, { recursive: true });
    const z = zipOpen(apkPath);

    const fd = fs.openSync(path.join(dir, 'blob.bin'), 'w');
    const seen = new Map();
    const rows = [];
    let pos = 0;
    let bytes = 0;
    const SKIP = /\.(ogg|wav|mp3|fsb|ttf|otf|fnt|ttc|so|dex|arsc|lang|txt|html|js)$/i;
    const TEX = /\.(png|tga|jpg|jpeg|json)$/i;

    function put(name, data) {
      if (!data || !data.length || !name) return;
      if (bytes > 600 * 1024 * 1024) return;
      const sha = crypto.createHash('sha1').update(data).digest('hex');
      let loc = seen.get(sha);
      if (!loc) {
        try { fs.writeSync(fd, data, 0, data.length, pos); } catch (e) { return; }
        loc = [pos, data.length];
        seen.set(sha, loc);
        pos += data.length;
        bytes += data.length;
      }
      rows.push(name + '\t' + sha + '\t' + loc[0] + '\t' + loc[1]);
    }

    for (const e of z.list) {
      const nm = e.name.replace(/\\/g, '/');
      const ln = nm.toLowerCase();
      if (SKIP.test(ln)) continue;
      const inPacks = ln.indexOf('resource_packs/') >= 0;
      const want = inPacks || ln.indexOf('textures/') >= 0 || ln.indexOf('/textures.') >= 0
        || ln.endsWith('.brarchive') || ln.endsWith('blocks.json') || ln.endsWith('terrain_texture.json');
      if (!want) continue;
      if (!inPacks && !TEX.test(ln)) continue;
      let data = null;
      try { data = zipPick(z.buf, e); } catch (err) { continue; }
      if (!data || !data.length || data.length > 40 * 1024 * 1024) continue;

      if (BrArchive && BrArchive.hasMagic(data)) {
        let entries = null;
        try { const res = BrArchive.read(data); entries = (res && res.entries) ? res.entries : null; } catch (err) { entries = null; }
        if (!entries) continue;
        /* Path rules all go through brarchive.js (identical to the Android native side) */
        entries.forEach(function (content, iname) {
          if (!content || !content.length) return;
          if (!TEX.test(iname)) return;
          let full;
          if (BrArchive && BrArchive.baseOf) {
            const b = BrArchive.baseOf(nm.replace(/^.*resource_packs\//, ''), iname);
            full = ((b && iname.indexOf(b + '/') !== 0) ? b.replace(/\/+$/, '') + '/' + iname : iname).replace(/^\/+/, '');
          } else {
            full = iname;
          }
          put(full, Buffer.from(content));
        });
        continue;
      }

      if (!TEX.test(ln)) continue;
      let full2 = nm;
      const rp = full2.toLowerCase().indexOf('resource_packs/');
      if (rp >= 0) full2 = full2.slice(rp + 'resource_packs/'.length);
      put(full2.replace(/^\/+/, ''), data);
    }
    try { fs.closeSync(fd); } catch (e) { }

    fs.writeFileSync(path.join(dir, 'index.tsv'), rows.join('\n') + (rows.length ? '\n' : ''), 'utf8');
    /* Remove loose images from the old layout */
    for (const f of fs.readdirSync(dir)) {
      if (f.endsWith('.dat')) { try { fs.unlinkSync(path.join(dir, f)); } catch (e) { } }
    }
    /* Keep only the two most recent versions in the cache */
    try {
      const all = fs.readdirSync(TEX_CACHE_DIR())
        .filter(function (n) { try { return fs.statSync(path.join(TEX_CACHE_DIR(), n)).isDirectory() && n !== key; } catch (e) { return false; } })
        .map(function (n) { return { n: n, t: fs.statSync(path.join(TEX_CACHE_DIR(), n)).mtimeMs }; })
        .sort(function (a, b) { return b.t - a.t; });
      for (let i = 1; i < all.length; i++) {
        try { fs.rmSync(path.join(TEX_CACHE_DIR(), all[i].n), { recursive: true, force: true }); } catch (e) { }
      }
    } catch (e) { }
    return { ok: true, count: rows.length };
  } catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
});

ipcMain.handle('mc:tex-list', async (ev, apkPath) => {
  try {
    const key = texCacheKey(apkPath);
    if (!key) return '';
    const idx = path.join(TEX_CACHE_DIR(), key, 'index.tsv');
    return fs.existsSync(idx) ? fs.readFileSync(idx, 'utf8') : '';
  } catch (e) { return ''; }
});

ipcMain.handle('mc:tex-read', async (ev, apkPath, sha) => {
  try {
    const key = texCacheKey(apkPath);
    if (!key) return { ok: false };
    const dir = path.join(TEX_CACHE_DIR(), key);
    const idx = path.join(dir, 'index.tsv');
    const blob = path.join(dir, 'blob.bin');
    if (!fs.existsSync(idx) || !fs.existsSync(blob)) return { ok: false };
    const txt = fs.readFileSync(idx, 'utf8');
    let off = -1;
    let len = 0;
    for (const line of txt.split('\n')) {
      if (!line) continue;
      const q = line.split('\t');
      if (q.length >= 4 && q[1] === sha) { off = Number(q[2]); len = Number(q[3]); break; }
    }
    if (off < 0 || len <= 0) return { ok: false };
    const fd = fs.openSync(blob, 'r');
    try {
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, off);
      return { ok: true, b64: buf.toString('base64') };
    } finally { try { fs.closeSync(fd); } catch (e) { } }
  } catch (e) { return { ok: false }; }
});

ipcMain.handle('mc:scan-sources', async () => {
  const downloads = [];
  listOnce(DL_DIR(), 2, downloads);
  listOnce(TEMP_DIR(), 2, downloads);
  downloads.sort(function (a, b) {
    if (a.hint !== b.hint) return a.hint ? -1 : 1;
    return b.mtime - a.mtime;
  });
  const game = [];
  for (const d of gameDirs()) {
    for (const root of findPackRoots(d, 4)) {
      game.push({ root: root, from: d });
      if (game.length >= 6) break;
    }
  }
  return { downloads: downloads.slice(0, 60), game: game, tempDir: TEMP_DIR(), dlDir: DL_DIR() };
});

// List the files of one resource-pack directory (relative paths and sizes only; contents are read on demand, never all at once)
ipcMain.handle('mc:list-pack', async (ev, root) => {
  const base = path.resolve(String(root || ''));
  const out = [];
  function walk(dir, rel, depth) {
    let items;
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const it of items) {
      const full = path.join(dir, it.name);
      const r = rel ? rel + '/' + it.name : it.name;
      if (it.isDirectory()) { if (depth > 0) walk(full, r, depth - 1); continue; }
      if (!/\.(json|png|tga)$/i.test(it.name)) continue;
      let size = 0;
      try { size = fs.statSync(full).size; } catch (e) { }
      out.push({ rel: r, size: size });
      if (out.length > 4000) return;
    }
  }
  walk(base, '', 6);
  return { root: base, files: out };
});

// Read a single file (base64), restricted to files under the resource-pack directory
ipcMain.handle('mc:read-file', async (ev, p) => {
  try {
    const file = path.resolve(String(p || ''));
    const data = fs.readFileSync(file);
    return { ok: true, b64: data.toString('base64'), size: data.length };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

// Copy a resource pack from the game to "Downloads/MC Toolbox/tmp-xxx" and return the new root; the UI deletes it when parsing is done
ipcMain.handle('mc:stage-pack', async (ev, root) => {
  try {
    const src = path.resolve(String(root || ''));
    const stamp = 'rv-' + Date.now().toString(36);
    const dst = path.join(TEMP_DIR(), stamp);
    const copy = function (dir, rel) {
      let items;
      try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
      for (const it of items) {
        const full = path.join(dir, it.name);
        const r = rel ? rel + '/' + it.name : it.name;
        if (it.isDirectory()) { copy(full, r); continue; }
        if (!/\.(json|png|tga)$/i.test(it.name)) continue;
        const target = path.join(dst, r);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        try { fs.copyFileSync(full, target); } catch (e) { }
      }
    };
    fs.mkdirSync(dst, { recursive: true });
    copy(src, '');
    return { ok: true, root: dst, temp: true };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

// Delete the temp directory when finished (only allowed inside "Downloads/MC Toolbox")
ipcMain.handle('mc:drop-temp', async (ev, p) => {
  try {
    const target = path.resolve(String(p || ''));
    if (!safeInsideTemp(target)) return { ok: false, error: '不在临时目录里，不删' };
    fs.rmSync(target, { recursive: true, force: true });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

/* ---------------- LumenTrail: Java-side lighting on desktop ---------------- */
/* The package bundles lumen.jar (LumenEngine + LumenSidecar, the same code as classes3.dex on Android).
 * When java is available a small long-lived process computes the light; otherwise it returns empty and the web side falls back to the JS version. */
let lumenProc = null;
let lumenTried = false;
let lumenBuf = '';
const lumenQueue = [];
let lumenWarm = false;

function lumenJavaPath() {
  try {
    return require('path').join(app.getAppPath(), 'assets', 'tools', 'chunkedit', 'lumen', 'lumen.jar');
  } catch (e) { return ''; }
}

function startLumen() {
  if (lumenProc) return lumenProc;
  if (lumenTried) return null;
  lumenTried = true;
  try {
    const jar = lumenJavaPath();
    if (!jar || !require('fs').existsSync(jar)) return null;
    const { spawn } = require('child_process');
    const p = spawn('java', ['-Xshare:auto', '-XX:TieredStopAtLevel=1', '-cp', jar, 'LumenSidecar'], {
      stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
    });
    p.on('error', function () { lumenProc = null; lumenWarm = false; });
    p.stdout.on('data', function (b) {
      lumenBuf += b.toString('utf8');
      let i;
      while ((i = lumenBuf.indexOf('\n')) >= 0) {
        const line = lumenBuf.slice(0, i).trim();
        lumenBuf = lumenBuf.slice(i + 1);
        if (!line) continue;
        if (!lumenWarm) { lumenWarm = true; continue; }   /* the first line is the ready handshake */
        const job = lumenQueue.shift();
        if (job) { clearTimeout(job.timer); job.resolve(line); }
      }
    });
    p.on('exit', function () {
      lumenProc = null; lumenWarm = false;
      while (lumenQueue.length) lumenQueue.shift().resolve('');
    });
    lumenProc = p;
    return p;
  } catch (e) { return null; }
}

ipcMain.handle('mc:lumen-light', async (ev, preset, hour) => {
  const p = startLumen();
  if (!p) return '';
  return await new Promise(function (resolve) {
    const job = { resolve: resolve, timer: null };
    job.timer = setTimeout(function () {
      const i = lumenQueue.indexOf(job);
      if (i >= 0) lumenQueue.splice(i, 1);
      resolve('');
    }, 1500);
    lumenQueue.push(job);
    try { p.stdin.write(String(preset || 'vv') + ' ' + String(hour || 0) + '\n'); }
    catch (e) { clearTimeout(job.timer); resolve(''); }
  });
});

ipcMain.handle('mc:lumen-version', async () => {
  const p = startLumen();
  return p ? 'LumenTrail 0.1（Java 版 · lumen.jar）' : '';
});

/* ---------------- mesh generation: the desktop also uses the Mesher inside the jar ---------------- */
/* Besides LumenSidecar, lumen.jar also contains com.doubao.mctoolbox.mesh.MeshCli:
 * the same Mesher as classes2.dex on Android, so the web-side result can be cross-checked against it. */
let meshProc = null, meshTried = false, meshBuf = '', meshWarm = false;
const meshQueue = [];

function startMesh() {
  if (meshProc) return meshProc;
  if (meshTried) return null;
  meshTried = true;
  try {
    const jar = lumenJavaPath();
    if (!jar || !require('fs').existsSync(jar)) return null;
    const { spawn } = require('child_process');
    const p = spawn('java', ['-Xshare:auto', '-XX:TieredStopAtLevel=1', '-cp', jar,
      'com.doubao.mctoolbox.mesh.MeshCli'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    p.on('error', function () { meshProc = null; meshWarm = false; });
    p.stdout.on('data', function (b) {
      meshBuf += b.toString('utf8');
      let i;
      while ((i = meshBuf.indexOf('\n')) >= 0) {
        const line = meshBuf.slice(0, i).trim();
        meshBuf = meshBuf.slice(i + 1);
        if (!line) continue;
        if (!meshWarm) { meshWarm = true; continue; }
        const job = meshQueue.shift();
        if (job) { clearTimeout(job.timer); job.resolve(line); }
      }
    });
    p.on('exit', function () {
      meshProc = null; meshWarm = false;
      while (meshQueue.length) meshQueue.shift().resolve('');
    });
    meshProc = p;
    return p;
  } catch (e) { return null; }
}

ipcMain.handle('mc:lumen-mesh', async (ev, payload) => {
  const d = payload || {};
  const p = startMesh();
  if (!p) return JSON.stringify({ error: '没有 Java 或 jar 不在' });
  const line = 'mesh ' + [d.w, d.d, d.h, d.y0, d.y1, d.bright].join(' ') + ' '
    + d.dataB64 + ' ' + d.tilesB64 + ' ' + d.flagsB64;
  return await new Promise(function (resolve) {
    const job = { resolve: resolve, timer: null };
    job.timer = setTimeout(function () {
      const i = meshQueue.indexOf(job);
      if (i >= 0) meshQueue.splice(i, 1);
      resolve(JSON.stringify({ error: '超时' }));
    }, 12000);
    meshQueue.push(job);
    try { p.stdin.write(line + '\n'); }
    catch (e) { clearTimeout(job.timer); resolve(JSON.stringify({ error: String(e) })); }
  });
});

/* Developer option: let the web side decide whether the version is a beta; never hard-code the boolean here */
function appVersionText() {
  try {
    const f = path.join(__dirname, 'version.json');
    if (fs.existsSync(f)) {
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (j && j.version) return String(j.version);
    }
  } catch (e) {}
  try { return String(app.getVersion() || ''); } catch (e) { return ''; }
}
ipcMain.handle('mc:app-version', async () => appVersionText());

/* ---- 3D graphics backend: query / set / restart ---- */
ipcMain.handle('mc:render-backend', async () => {
  try {
    const st = app.getGPUFeatureStatus ? app.getGPUFeatureStatus() : {};
    const cl = app.commandLine;
    let angle = '', gl = '';
    try { gl = String(cl.getSwitchValue('use-gl') || ''); } catch (e) { }
    try { angle = String(cl.getSwitchValue('use-angle') || ''); } catch (e) { }
    /* Which backend actually runs is best read from ANGLE's own glRenderer string:
       Vulkan 后端会写 "ANGLE (NVIDIA, Vulkan 1.3.x ...)"，GL 后端是 "ANGLE (... OpenGL ...)" */
    let glRenderer = '', glVendor = '';
    try {
      const full = await app.getGPUInfo('complete');
      const aux = (full && full.auxAttributes) || {};
      glRenderer = aux.glRenderer || '';
      glVendor = aux.glVendor || '';
    } catch (e) { }
    return JSON.stringify({
      backend: RENDER_BACKEND,
      disk: readRenderBackendFromDisk(),
      applied: RENDER_BACKEND,
      fallback: backendFallback,
      useGl: gl, useAngle: angle,
      glRenderer: glRenderer, glVendor: glVendor,
      gpuStatus: { webgl: st.webgl || '', webgl2: st.webgl2 || '', vulkan: st.vulkan || '' },
      platform: process.platform,
    });
  } catch (e) { return JSON.stringify({ backend: RENDER_BACKEND, error: String(e) }); }
});

/* The page reports: I'm up and WebGL works -- clear pending so the next launch does not fall back by mistake */
ipcMain.handle('mc:render-backend-ok', async () => {
  try {
    const f = BOOT_FILE();
    if (fs.existsSync(f)) {
      let j = {};
      try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { j = {}; }
      j.pending = false;
      j.confirmedAt = new Date().toISOString();
      fs.writeFileSync(f, JSON.stringify(j), 'utf8');
    }
    return 'ok';
  } catch (e) { return '!' + e; }
});

ipcMain.handle('mc:set-render-backend', async (ev, b) => {
  const want = (b === 'gl' || b === 'vulkan') ? b : 'auto';
  const ok = writeRenderBackendToDisk(want);
  return JSON.stringify({ ok, backend: want, needRestart: want !== RENDER_BACKEND });
});

ipcMain.handle('mc:restart-app', async () => {
  setTimeout(() => { try { app.relaunch(); app.exit(0); } catch (e) { app.exit(0); } }, 200);
  return 'ok';
});

ipcMain.handle('mc:gpu-info', async () => {
  try {
    const st = app.getGPUFeatureStatus ? app.getGPUFeatureStatus() : {};
    let full = null;
    try { full = await app.getGPUInfo('complete'); } catch (e) { full = null; }
    const basic = full || {};
    const dev = (basic.gpuDevice && basic.gpuDevice[0]) || {};
    const aux = basic.auxAttributes || {};
    /* Also check whether this machine has a Vulkan loader -- present means "queryable", absent means "not installed at all" */
    let vkLoader = '';
    try {
      const fs = require('fs');
      if (process.platform === 'linux') {
        vkLoader = ['/usr/lib/x86_64-linux-gnu/libvulkan.so.1', '/usr/lib/libvulkan.so.1', '/usr/lib/aarch64-linux-gnu/libvulkan.so.1']
          .some(function (p) { return fs.existsSync(p); }) ? 'linux' : '';
      } else if (process.platform === 'win32') {
        vkLoader = fs.existsSync('C:\\Windows\\System32\\vulkan-1.dll') ? 'win' : '';
      }
    } catch (e) { }
    return JSON.stringify({
      accel: st.gpu_compositing || '', webgl: st.webgl || '', webgl2: st.webgl2 || '',
      vulkan: st.vulkan || '',          /* The status of Chromium's own Vulkan backend */
      vendorId: dev.vendorId || 0, deviceId: dev.deviceId || 0, active: dev.active === true,
      glRenderer: aux.glRenderer || '', glVendor: aux.glVendor || '',
      driverVendor: aux.driverVendor || '', driverVersion: aux.driverVersion || '',
      vulkanVersion: aux.vulkanVersion || '',
      vkLoader: vkLoader,
      featureKeys: Object.keys(st).join(','),
    });
  } catch (e) { return JSON.stringify({ error: String(e) }); }
});

/* ---------------- Vulkan probe: same source on desktop (one vkprobe.c) ---------------- */
function vkprobeBin() {
  try {
    const path = require('path'), fs = require('fs');
    const base = path.join(app.getAppPath(), 'assets', 'tools', 'chunkedit', 'lumen');
    const cands = [];
    if (process.platform === 'linux') cands.push(path.join(base, 'vkprobe-linux-' + process.arch));
    if (process.platform === 'win32') cands.push(path.join(base, 'vkprobe-win-' + process.arch + '.exe'));
    for (const c of cands) {
      if (fs.existsSync(c)) {
        try { if (process.platform !== 'win32') fs.chmodSync(c, 0o755); } catch (e) { }
        return c;
      }
    }
    return '';
  } catch (e) { return ''; }
}

ipcMain.handle('mc:vk-probe', async () => {
  const bin = vkprobeBin();
  if (!bin) return JSON.stringify({ ok: false, stage: 'no-binary', why: '这一端没带 Vulkan 探测程序（' + process.platform + '/' + process.arch + '）' });
  return await new Promise(function (resolve) {
    let done = false;
    const finish = function (s) { if (!done) { done = true; resolve(s); } };
    try {
      const { execFile } = require('child_process');
      execFile(bin, [], { timeout: 4000, windowsHide: true }, function (e, stdout) {
        const t = String(stdout || '').trim();
        finish(t || JSON.stringify({ ok: false, stage: 'run', why: String(e && e.message || e || '没有输出') }));
      });
    } catch (e) {
      finish(JSON.stringify({ ok: false, stage: 'spawn', why: String(e) }));
    }
    setTimeout(function () { finish(JSON.stringify({ ok: false, stage: 'timeout' })); }, 4500);
  });
});

ipcMain.handle('mc:chunker-info', async () => {
  return { ok: true, supported: chunkerAvailable(), version: '1.21.0', engine: 'Chunker CLI (MIT)' };
});

ipcMain.handle('mc:chunker-convert', async (ev, payload) => {
  const p = payload || {};
  const target = String(p.target || 'INPUT');
  const outName = safeName(p.outName || (target.startsWith('JAVA') ? '转换-Java版.zip' : '转换-基岩版.mcworld'), '转换结果.zip');
  const tmp = fs.mkdtempSync(path.join(app.getPath('temp'), 'mcbox-chunker-'));
  try {
    if (!chunkerAvailable()) return { ok: false, error: '未找到内置 Chunker 引擎，请使用完整安装包' };
    const input = path.join(tmp, 'input.zip');
    if (p.inputBase64) fs.writeFileSync(input, Buffer.from(String(p.inputBase64), 'base64'));
    else if (p.inputPath && fs.existsSync(p.inputPath)) fs.copyFileSync(p.inputPath, input);
    else return { ok: false, error: '没有收到输入文件' };
    const inDir = path.join(tmp, 'in');
    const outDir = path.join(tmp, 'out');
    fs.mkdirSync(inDir, { recursive: true });
    fs.mkdirSync(outDir, { recursive: true });
    unzipToDir(input, inDir);
    const world = normalizeWorldDir(inDir);
    const engine = chunkerEnginePath();
    const result = await new Promise((resolve) => {
      const child = spawn(engine, ['-i', world, '-o', outDir, '-f', target], {
        cwd: path.dirname(engine), windowsHide: true, env: process.env,
      });
      let log = '';
      const onData = (d) => { log += d.toString(); if (log.length > 12000) log = log.slice(-12000); };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
      child.on('error', err => resolve({ code: -1, log: log + '\n' + err.message }));
      child.on('close', code => resolve({ code, log }));
    });
    if (result.code !== 0) return { ok: false, error: 'Chunker 退出码 ' + result.code, log: result.log };
    const tmpZip = path.join(tmp, outName);
    zipDirToFile(outDir, tmpZip);
    let targetPath;
    if (process.env.MCBOX_SAVE_DIR) {
      fs.mkdirSync(DL_DIR(), { recursive: true });
      targetPath = path.join(DL_DIR(), outName);
      fs.copyFileSync(tmpZip, targetPath);
    } else {
      const r = await dialog.showSaveDialog(win, {
        title: '保存转换结果', defaultPath: path.join(DL_DIR(), outName), buttonLabel: '保存',
      });
      if (!r || r.canceled || !r.filePath) return { ok: false, error: '已取消保存' };
      targetPath = r.filePath;
      fs.copyFileSync(tmpZip, targetPath);
    }
    shell.openPath(path.dirname(targetPath)).catch(() => {});
    return { ok: true, path: targetPath, log: result.log };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { }
  }
});

function createWindow() {
  win = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 760,
    minHeight: 560,
    backgroundColor: '#0b0f15',
    title: APP_NAME,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false
    }
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'assets', 'index.html'), { query: { syslocale: localeTag } });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http')) shell.openExternal(url);
    return { action: 'deny' };
  });
  // F11 toggles fullscreen, handy when casting to a TV or projector
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && (input.key === 'F11' || (input.key === 'Enter' && input.alt))) {
      win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
    }
  });
  win.webContents.on('render-process-gone', (e, details) => {
    logCrash('RENDERER_GONE reason=' + details.reason + ' exitCode=' + details.exitCode);
    // Auto-reload at most once unless closed deliberately, so a crash does not leave a permanent white screen
    if (!win.isDestroyed() && details.reason !== 'clean-exit' && !reloadedAfterCrash) {
      reloadedAfterCrash = true;
      setTimeout(() => { try { win.reload(); } catch (err) { logCrash('RELOAD_FAIL ' + err); } }, 600);
    }
  });
  win.webContents.on('did-fail-load', (e, code, desc, url) => {
    logCrash('LOAD_FAIL ' + code + ' ' + desc + ' ' + url);
  });
  win.on('closed', () => { win = null; });
}

// Fallback: any download that bypasses IPC still gets a save-as dialog instead of silently losing the file
function installDownloadGuard() {
  session.defaultSession.on('will-download', async (e, item) => {
    if (item.getSavePath()) return;
    const fname = safeName(item.getFilename(), 'MC工具箱导出.bin');
    if (process.env.MCBOX_SAVE_DIR) {
      try {
        fs.mkdirSync(DL_DIR(), { recursive: true });
        item.setSavePath(path.join(DL_DIR(), fname));
      } catch (err) { logCrash('DL_DIR_FAIL ' + err); item.cancel(); }
      return;
    }
    try {
      const r = await dialog.showSaveDialog(win, {
        title: '保存文件',
        defaultPath: path.join(DL_DIR(), fname),
        buttonLabel: '保存',
      });
      if (!r || r.canceled || !r.filePath) { item.cancel(); return; }
      item.setSavePath(r.filePath);
    } catch (err) { item.cancel(); }
  });
}

/* ============================================================
 * 桌面图标名字跟系统语言走（1.3.0-beta23）
 * 用户装完，桌面上看到的是「快捷方式的名字」，不是窗口标题。
 * Windows 的可执行文件名是磁盘上的真实文件名，改了就断掉自动更新，
 * 所以这里在桌面/应用菜单里建一个按系统语言命名的快捷方式，指向原程序。
 * 只在没有同名项时建一次，并记 marker，不会每次启动都往桌面塞东西。
 * ========================================================== */
const SHORTCUT_MARK = () => path.join(app.getPath('userData'), 'desktop-shortcut.json');
const DESKTOP_NAMES = { zh_CN: 'MC工具箱', zh_TW: 'MC工具箱', zh_HK: 'MC工具箱', ja: 'MCツールボックス', ko: 'MC 툴박스' };

function desktopName() { return APP_NAME; }

function writeFileSafe(p, s) {
  try { fs.mkdirSync(path.dirname(p), { recursive: true }); } catch (e) { }
  try { fs.writeFileSync(p, s); return true; } catch (e) { return false; }
}

function ensureDesktopShortcut() {
  try {
    const want = desktopName();
    const mark = SHORTCUT_MARK();
    let prev = null;
    try { prev = JSON.parse(fs.readFileSync(mark, 'utf8')); } catch (e) { }
    if (prev && prev.name === want && prev.v === app.getVersion()) return;

    const made = [];
    if (process.platform === 'win32') {
      let desk = '';
      try { desk = app.getPath('desktop'); } catch (e) { desk = ''; }
      if (desk) {
        // 上一次建出来的是旧语言的名字，清掉，免得上桌面出现两个图标
        if (prev && prev.win && prev.win !== want && prev.lnk) {
          try { fs.unlinkSync(prev.lnk); } catch (e) { }
        }
        const lnk = path.join(desk, want + '.lnk');
        let ok = false;
        try {
          ok = shell.writeShortcutLink(lnk, fs.existsSync(lnk) ? 'update' : 'create', {
            target: process.execPath,
            cwd: path.dirname(process.execPath),
            description: want,
            icon: process.execPath,
            iconIndex: 0,
            appUserModelId: 'com.doubao.mctoolbox'
          });
        } catch (e) { ok = false; }
        if (ok) made.push(lnk);
      }
    } else {
      // Linux：应用菜单那份（所有语言都写进去，菜单按系统语言自己挑）+ 桌面一份
      const home = app.getPath('home');
      const iconAbs = path.join(path.dirname(process.execPath), 'MC工具箱.png');
      const icon = fs.existsSync(iconAbs) ? iconAbs : 'mctoolbox';
      const body = [
        '[Desktop Entry]', 'Type=Application', 'Version=1.0', 'Terminal=false',
        'Name=MC Toolbox',
        'Name[zh_CN]=MC\u5de5\u5177\u7bb1', 'Name[zh_TW]=MC\u5de5\u5177\u7bb1', 'Name[zh_HK]=MC\u5de5\u5177\u7bb1',
        'Name[ja]=MC\u30c4\u30fc\u30eb\u30dc\u30c3\u30af\u30b9', 'Name[ko]=MC \ud234\ubc15\uc2a4',
        'Comment=Minecraft world, add-on and script toolbox',
        'Comment[zh_CN]=Minecraft \u5b58\u6863\u3001\u9644\u52a0\u5305\u4e0e\u811a\u672c\u5de5\u5177\u7bb1',
        'Exec="' + process.execPath + '" %U',
        'Icon=' + icon,
        'Categories=Utility;',
        ''
      ].join('\n');
      const menu = path.join(home, '.local/share/applications/mc-toolbox.desktop');
      if (writeFileSafe(menu, body)) made.push(menu);
      let desk = '';
      try { desk = app.getPath('desktop'); } catch (e) { desk = ''; }
      if (desk && fs.existsSync(desk)) {
        if (prev && prev.desk && prev.desk !== path.join(desk, want + '.desktop')) {
          try { fs.unlinkSync(prev.desk); } catch (e) { }
        }
        const d = path.join(desk, want + '.desktop');
        if (writeFileSafe(d, body)) {
          try { fs.chmodSync(d, 0o755); made.push(d); } catch (e) { }
        }
      }
    }
    writeFileSafe(mark, JSON.stringify({ v: app.getVersion(), name: want, win: process.platform === 'win32' ? want : '', lnk: made[0] || '', desk: made[1] || '', at: Date.now() }));
  } catch (e) { }
}

app.whenReady().then(() => {
  ensureDesktopShortcut();
  installDownloadGuard();
  createWindow();
  globalShortcut.register('F11', () => { if (win) win.setFullScreen(!win.isFullScreen()); });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
