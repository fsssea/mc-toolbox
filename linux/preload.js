// MC Toolbox desktop bridge: wires "export / save as" and "auto backup" from the page into the main process
const { contextBridge, ipcRenderer, clipboard } = require('electron');

/* The version is needed as soon as the page loads, so it is read synchronously here (async would make switches flicker before they apply) */
let APP_VERSION = '';
try {
  const fs = require('fs'), path = require('path');
  const cands = [path.join(__dirname, 'version.json'), path.join(__dirname, 'assets', 'version.json')];
  for (const f of cands) {
    if (!fs.existsSync(f)) continue;
    APP_VERSION = String(JSON.parse(fs.readFileSync(f, 'utf8')).version || '');
    break;
  }
} catch (e) {}


contextBridge.exposeInMainWorld('McDesktop', {
  platform: process.platform,
  // Developer panel "copy": navigator.clipboard throws SecurityError under file://, so Electron's clipboard is used
  copyText: (t) => { try { clipboard.writeText(String(t == null ? '' : t)); return true; } catch (e) { return false; } },
  readClipText: () => { try { return clipboard.readText(); } catch (e) { return ''; } },
  appVersion: APP_VERSION,
  // System save-as dialog plus disk write (async, non-blocking); returns {ok, path} or {ok:false, error}
  saveBinary: (name, base64) => ipcRenderer.invoke('mc:save-binary', String(name || ''), String(base64 || '')),
  // Silent backup into <userData>/backups (latest 12 kept); returns {ok, path} or {ok:false, error}
  backup: (name, base64) => ipcRenderer.invoke('mc:backup', String(name || ''), String(base64 || '')),
  // Chunker 1.21.0 full save conversion: the desktop uses the bundled native CLI and needs no system Java
  chunkerInfo: () => ipcRenderer.invoke('mc:chunker-info'),
  chunkerConvert: (payload) => ipcRenderer.invoke('mc:chunker-convert', payload || {}),
  // Texture sources: scan the Downloads folder / look inside the local game for resource packs
  scanSources: () => ipcRenderer.invoke('mc:scan-sources'),
  texStatus: (p) => ipcRenderer.invoke('mc:tex-status', String(p || '')),
  texExtract: (p) => ipcRenderer.invoke('mc:tex-extract', String(p || '')),
  texList: (p) => ipcRenderer.invoke('mc:tex-list', String(p || '')),
  texRead: (p, sha) => ipcRenderer.invoke('mc:tex-read', String(p || ''), String(sha || '')),
  listPack: (root) => ipcRenderer.invoke('mc:list-pack', String(root || '')),
  readFile: (p) => ipcRenderer.invoke('mc:read-file', String(p || '')),
  stagePack: (root) => ipcRenderer.invoke('mc:stage-pack', String(root || '')),
  dropTemp: (p) => ipcRenderer.invoke('mc:drop-temp', String(p || '')),
  // LumenTrail engine: when the machine has Java, light is computed in Java (lumen.jar, same origin as classes3.dex on Android)
  lumenLight: (preset, hour) => ipcRenderer.invoke('mc:lumen-light', String(preset || 'vv'), Number(hour) || 0),
  lumenVersion: () => ipcRenderer.invoke('mc:lumen-version'),
  // Mesh cross-check: feed the same voxels to the jar's Mesher and compute once more
  lumenMesh: (payload) => ipcRenderer.invoke('mc:lumen-mesh', payload || {}),
  // Desktop hardware-acceleration status (whether the GPU is actually used)
  gpuInfo: () => ipcRenderer.invoke('mc:gpu-info'),
  renderBackend: () => ipcRenderer.invoke('mc:render-backend'),
  setRenderBackend: (b) => ipcRenderer.invoke('mc:set-render-backend', String(b || 'auto')),
  restartApp: () => ipcRenderer.invoke('mc:restart-app'),
  // Sign of life: report once after the page starts with working WebGL, and the main process clears the "pending" marker
  renderBackendOk: () => ipcRenderer.invoke('mc:render-backend-ok'),
  // Vulkan probe: the desktop runs the bundled helper (the same C as the Android .so)
  vkProbe: () => ipcRenderer.invoke('mc:vk-probe'),
  // Feature-switch backup (survives upgrades): read synchronously so page scripts have it at startup
  prefsLoad: () => {
    try { return String(ipcRenderer.sendSync('mc:prefs-load') || ''); } catch (e) { return ''; }
  },
  prefsSave: (text) => {
    try { ipcRenderer.send('mc:prefs-save', String(text || '')); return true; } catch (e) { return false; }
  },
  prefsFile: () => {
    try { return String(ipcRenderer.sendSync('mc:prefs-file') || ''); } catch (e) { return ''; }
  },
  isDesktop: true,
});
