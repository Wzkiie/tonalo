// Tonalo für Windows: ein Fenster mit der TV-Oberfläche (web/), dazu der Dienst fürs iPhone und Updates von GitHub
const { app, BrowserWindow, ipcMain, shell, session, safeStorage, Menu, Tray, net } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os'), Module = require('module'), { pathToFileURL } = require('url');

// tv/service/service.js verlangt webOS' "webos-service" – hier bekommt es den Ersatz
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  return resolve.call(this, request === 'webos-service' ? path.join(__dirname, 'webos-service.js') : request, ...rest);
};

const ZOOM = 0.6;              // die TV-Oberfläche ist für 3 m Abstand gebaut – am Schreibtisch reicht gut die Hälfte
const MAC = process.platform === 'darwin';
let win = null;
let transport = null, icon = null;

// ---------------- Fenster merken (Größe, Position, Zoom)
const stateFile = () => path.join(app.getPath('userData'), 'window.json');
function loadState() { try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch (e) { return {}; } }
function saveState() {
  if (!win) return;
  const s = { bounds: win.getNormalBounds(), maximized: win.isMaximized(), zoom: win.webContents.getZoomFactor() };
  try { fs.writeFileSync(stateFile(), JSON.stringify(s)); } catch (e) { /* egal */ }
}

function createWindow() {
  const st = loadState();
  win = new BrowserWindow({
    ...(st.bounds || { width: 1360, height: 860 }),
    minWidth: 980, minHeight: 640,
    title: 'Tonalo',
    backgroundColor: '#000000',
    show: false,
    titleBarStyle: 'hidden',
    ...(MAC ? { trafficLightPosition: { x: 12, y: 8 } } : { titleBarOverlay: { color: icon ? icon.frame() : '#000000', symbolColor: '#ffffff', height: 34 } }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: false, // Überblenden und Warteschlange laufen über Timer – auch im Hintergrund
      zoomFactor: st.zoom || ZOOM
    }
  });
  if (st.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());

  // Nur die eigene Seite – Links (Hilfe, GitHub) gehen in den Browser
  // The page may reload itself (a new language needs that), but go nowhere else
  win.webContents.on('will-navigate', (e) => { if (e.url !== win.webContents.getURL()) e.preventDefault(); });
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  // Strg + Plus / Minus / 0: Größe der Oberfläche, F11: Vollbild
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); return; }
    if (!(input.control || input.meta)) return;
    const wc = win.webContents, z = wc.getZoomFactor();
    if (input.key === '+' || input.key === '=') wc.setZoomFactor(Math.min(1.2, z * 1.1));
    else if (input.key === '-') wc.setZoomFactor(Math.max(0.4, z / 1.1));
    else if (input.key === '0') wc.setZoomFactor(ZOOM);
    else return;
    e.preventDefault();
  });

  // Seite neu geladen oder abgestürzt: das iPhone sieht sofort, dass hier nichts mehr läuft
  win.webContents.on('did-start-loading', cancelAll);
  win.webContents.on('render-process-gone', cancelAll);
  win.on('query-session-end', () => { quitting = true; }); // Windows shuts down: never stand in the way
  win.on('close', (e) => {
    saveState();
    // Kept running: the window only hides, so the music plays on and the paired iPhones stay connected
    if (quitting || !options().keep) return;
    e.preventDefault();
    if (win.isFullScreen()) { win.once('leave-full-screen', () => win.hide()); win.setFullScreen(false); } else win.hide();
  });
  win.on('closed', () => { win = null; });

  win.webContents.on('did-finish-load', () => { if (transport) transport.refresh(); });
  if (icon) icon.paint();
  win.loadFile(path.join(__dirname, 'web', 'index.html'));
}

// ---------------- Keep running when the window is closed, start with Windows
let quitting = false, tray = null;
const optionsFile = () => path.join(app.getPath('userData'), 'options.json');
function options() { try { return { keep: false, ...JSON.parse(fs.readFileSync(optionsFile(), 'utf8')) }; } catch (e) { return { keep: false }; } }
function saveOption(key, value) { try { fs.writeFileSync(optionsFile(), JSON.stringify({ ...options(), [key]: value })); } catch (err) { /* stays as it was */ } }
function showWindow() { if (!win) return createWindow(); if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
// Windows needs a way back to the hidden window; on the Mac that is the Dock
function paintTray() {
  const want = !MAC && options().keep;
  if (!want && tray) { tray.destroy(); tray = null; }
  if (!want || tray) return;
  tray = new Tray(icon.tray());
  tray.setToolTip('Tonalo');
  tray.on('click', showWindow);
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Tonalo', click: showWindow }, { type: 'separator' }, { role: 'quit' }]));
}
const LOGIN = process.platform === 'win32' && app.isPackaged; // the unsigned Mac app may not register itself
ipcMain.handle('app-options', (e) => (fromUs(e) ? { keep: options().keep, login: LOGIN ? app.getLoginItemSettings().openAtLogin : null } : null));
ipcMain.on('app-set', (e, key, on) => {
  if (!fromUs(e)) return;
  if (key === 'login' && LOGIN) app.setLoginItemSettings({ openAtLogin: !!on });
  if (key !== 'keep') return;
  saveOption('keep', !!on);
  paintTray();
});

// The Mac's menu bar without what belongs to a browser ("Reload" would stop the music and took Cmd+R)
function macMenu() {
  const send = (c) => () => { if (win) win.webContents.send('media-cmd', c); };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' },
    { label: 'Tonalo', submenu: [{ label: '⏯', click: send('toggle') }, { label: '⏭', click: send('next') }, { label: '⏮', click: send('prev') }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' }
  ]));
}

// Nachrichten an den Hauptprozess nimmt nur die eigene Oberfläche an – nie eine fremde Seite oder ein Unterrahmen
const WEB = pathToFileURL(path.join(__dirname, 'web') + path.sep).href;
function fromUs(e) {
  const f = e.senderFrame;
  return !!f && !!win && e.sender === win.webContents && f === e.sender.mainFrame && f.url.startsWith(WEB);
}

// ---------------- Dienst fürs iPhone (tv/service/service.js)
let Service = null;
const subs = new Map(); // offene Abos der Oberfläche: id -> { msg, h }

function startService() {
  Service = require('./webos-service.js');
  require('./service/service.js');
}

ipcMain.on('svc-call', (e, id, uri, params) => {
  if (!fromUs(e)) return;
  const m = /^luna:\/\/([^/]+)\/(.+)$/.exec(uri);
  if (!m) return;
  const reply = (obj) => {
    if (e.sender.isDestroyed()) return;
    // A phone wants to pair while Tonalo runs without its window: nobody could read the code
    if (obj.pairCode && win && (!win.isVisible() || win.isMinimized())) showWindow();
    e.sender.send('svc-msg', id, JSON.stringify(obj));
  };
  let payload = {};
  try { payload = JSON.parse(params); } catch (err) { return; }
  if (m[1] === 'tonalo.service') {
    const h = Service && Service.handlers[m[2]];
    if (!h) return;
    const msg = { payload, respond: reply, cancel: () => { subs.delete(id); } };
    if (payload.subscribe) subs.set(id, { msg, h });
    h.fn(msg);
  } else if (m[1] === 'com.webos.service.settings') {
    // Der Name, den das iPhone beim Koppeln zeigt – Windows' Standardnamen (DESKTOP-7F3K2Q1) sagen niemandem etwas
    const host = os.hostname().replace(/\.local$/, '');
    reply({ returnValue: true, settings: { deviceName: /^(DESKTOP|LAPTOP)-[A-Z0-9]+$/i.test(host) ? 'PC' : host } });
  }
  // Alles andere (Bildschirmschoner des TVs …) gibt es am PC nicht
});

ipcMain.on('svc-cancel', (e, id) => {
  if (!fromUs(e)) return;
  const s = subs.get(id);
  if (!s) return;
  subs.delete(id);
  if (s.h.cancel) s.h.cancel(s.msg);
});

function cancelAll() {
  const all = [...subs.values()];
  subs.clear();
  all.forEach((s) => { if (s.h.cancel) s.h.cancel(s.msg); });
}

// ---------------- Eigene Header (Cloudflare Access …): siehe headers.js. Die Oberfläche kann Werte setzen, aber nie lesen.
let headers = null;

function setupHeaders() {
  headers = require('./headers.js').create(path.join(app.getPath('userData'), 'headers.bin'), safeStorage);
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, cb) => {
    cb({ requestHeaders: headers.apply(details.url, details.requestHeaders) });
  });
}

ipcMain.handle('hdr-names', (e, url) => (fromUs(e) ? headers.names(String(url)) : []));
ipcMain.handle('hdr-try', (e, url, rows) => (fromUs(e) ? headers.attempt(String(url), rows) : { error: 'url' }));
ipcMain.handle('hdr-commit', (e) => { if (fromUs(e)) headers.commit(); });
ipcMain.handle('hdr-discard', (e) => { if (fromUs(e)) headers.discard(); });
ipcMain.handle('hdr-keep', (e, urls) => { if (fromUs(e)) headers.keepOnly(urls); });

// ---------------- Netz: die eigenen IPv4-Adressen mit Maske. Ändert sich, wenn der PC in ein anderes Netz kommt;
// same: ob die gefragte Adresse im selben Netz liegt (null bei Namen, die sich so nicht prüfen lassen).
function netState(host) {
  const num = (ip) => { const p = String(ip).split('.').map(Number); return p.length === 4 && p.every((x) => x >= 0 && x <= 255) ? ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0 : null; };
  const own = [];
  Object.values(os.networkInterfaces()).forEach((list) => (list || []).forEach((a) => {
    if (a.internal || a.family !== 'IPv4') return;
    const ip = num(a.address), mask = num(a.netmask);
    if (ip != null && mask) own.push({ ip, mask });
  }));
  const target = num(host);
  return {
    print: own.map((a) => a.ip + '/' + a.mask).sort().join(','),
    same: target == null ? null : own.some((a) => ((a.ip & a.mask) >>> 0) === ((target & a.mask) >>> 0))
  };
}
ipcMain.handle('net-state', (e, host) => (fromUs(e) ? netState(String(host)) : { print: '', same: false }));

// ---------------- DJ: Anbieter, Modell und Schlüssel, die das eigene iPhone übergeben hat. Je Konto, verschlüsselt auf der
// Platte (Windows: DPAPI, macOS: Schlüsselbund). Nur der Dienst im Hauptprozess liest sie – die Oberfläche bekommt den
// Schlüssel nie zu sehen. Ohne Verschlüsselung des Systems wird nichts gespeichert: dann gilt die Übergabe bis zum Beenden.
function setupDJ() {
  const file = path.join(app.getPath('userData'), 'dj.bin');
  let all = {};
  try {
    const data = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)));
    if (data && typeof data === 'object') all = data;
  } catch (e) { /* keine Datei, oder von einem anderen Benutzerkonto: dann übergibt das iPhone sie neu */ }
  global.tonaloDJ = {
    get: (account) => all[String(account)] || null,
    set: (account, cfg) => {
      if (!account) return;
      if (cfg) all[String(account)] = cfg; else delete all[String(account)];
      try {
        if (!Object.keys(all).length) fs.rmSync(file, { force: true });
        else if (safeStorage.isEncryptionAvailable()) fs.writeFileSync(file, safeStorage.encryptString(JSON.stringify(all)), { mode: 0o600 });
      } catch (e) { /* bleibt bis zum Beenden im Speicher */ }
    }
  };
}

// ---------------- Fernbedienung: andere Geräte im Heimnetz (TV, PC) finden, koppeln und steuern (remote.js).
// Die Schlüssel aus den Kopplungen liegen verschlüsselt auf der Platte (wie dj.bin) und nur dieser Prozess liest sie.
let remote = null;
function setupRemote() {
  const file = path.join(app.getPath('userData'), 'remote.bin');
  const host = os.hostname().replace(/\.local$/, '');
  remote = require('./remote.js')(Service, {
    get: () => { try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(file))); } catch (e) { return {}; } },
    set: (all) => {
      try {
        if (!Object.keys(all).some((a) => Object.keys(all[a] || {}).length)) fs.rmSync(file, { force: true });
        else if (safeStorage.isEncryptionAvailable()) fs.writeFileSync(file, safeStorage.encryptString(JSON.stringify(all)), { mode: 0o600 });
      } catch (e) { /* bleibt bis zum Beenden im Speicher */ }
    }
  }, { deviceName: /^(DESKTOP|LAPTOP)-[A-Z0-9]+$/i.test(host) ? 'PC' : host });
}

// ---------------- Updates: neue Releases auf GitHub (latest.yml), geladen und installiert erst auf Wunsch
let status = { state: 'idle' };
let updater = null;

function setStatus(s) {
  status = s;
  if (win && !win.webContents.isDestroyed()) win.webContents.send('upd-status', s);
}

// Das neueste Release hat (noch) keinen Windows-Installer, z. B. ein reines TV-Release: dann gibt es nichts Neues
function noWindowsBuild(err) { return /latest\.yml/.test(String(err && err.message)) && /404/.test(String(err && err.message)); }

function shortError(err) {
  const text = String((err && err.message) || err || '').split('\n')[0].replace(/\s*\(https?:[^)]*\)/g, '');
  return text.length > 140 ? text.slice(0, 137) + '…' : text;
}

function setupUpdater() {
  if (!app.isPackaged) return; // aus dem Quellcode gestartet: nichts zu aktualisieren
  if (MAC) macUpdate.tidy(app).catch(() => {});
  setTimeout(check, 5000);
  setInterval(check, 6 * 60 * 60 * 1000);
  if (MAC) return; // ohne feste Signatur geht es dort nicht über electron-updater: siehe mac-update.js
  updater = require('electron-updater').autoUpdater;
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = true;
  updater.on('checking-for-update', () => setStatus({ state: 'checking' }));
  updater.on('update-available', (info) => setStatus({ state: 'available', version: info.version }));
  updater.on('update-not-available', () => setStatus({ state: 'none' }));
  updater.on('download-progress', (p) => setStatus({ state: 'downloading', version: status.version, percent: p.percent }));
  updater.on('update-downloaded', (info) => setStatus({ state: 'ready', version: info.version }));
  updater.on('error', (err) => setStatus(noWindowsBuild(err) ? { state: 'none' } : { state: 'error', version: status.version, error: shortError(err) }));
}

// macOS: the same steps with mac-update.js. "manual": this copy can't be replaced, the download opens in the browser
const macUpdate = MAC ? require('./mac-update.js') : null;
let macFound = null, macFailed = false;
function checkMac() {
  if (['checking', 'downloading', 'ready'].includes(status.state)) return;
  setStatus({ state: 'checking' });
  macUpdate.find(app, net).then((found) => {
    macFound = found;
    const manual = macFailed || !app.isPackaged || !macUpdate.replaceable(app.getPath('exe'));
    setStatus(found ? { state: 'available', version: found.version, manual: manual || !found.sha256 } : { state: 'none' });
  }).catch((err) => setStatus({ state: 'error', error: shortError(err) }));
}
function downloadMac() {
  if (status.state !== 'available' || !macFound) return;
  if (status.manual) { shell.openExternal(macFound.url); return; }
  const version = macFound.version;
  setStatus({ state: 'downloading', version, percent: 0 });
  macUpdate.prepare(app, net, macFound, (percent) => setStatus({ state: 'downloading', version, percent }))
    .then(() => setStatus({ state: 'ready', version }))
    .catch((err) => { macError(err); });
}
// After a failure that has nothing to do with the download, the next try goes through the browser
function macError(err) {
  if (!/^(Download|GitHub|net::)/.test(String(err && err.message))) macFailed = true;
  setStatus({ state: 'error', version: status.version, error: err && err.code && err.path ? 'Update: ' + err.code : shortError(err) }); // no paths
}
function installMac(restart) {
  try { macUpdate.swap(app); } catch (err) { macError(err); return; }
  status = { state: 'idle' };
  if (!restart) return;
  macUpdate.startAfterQuit(app);
  quitting = true;
  app.quit();
}

function check() {
  if (MAC) { checkMac(); return; }
  if (!updater) { setStatus({ state: 'none' }); return; }
  if (status.state === 'downloading' || status.state === 'ready') return;
  updater.checkForUpdates().catch((err) => setStatus(noWindowsBuild(err) ? { state: 'none' } : { state: 'error', error: shortError(err) }));
}

ipcMain.on('upd-ready', (e) => { if (fromUs(e)) setStatus(status); });
ipcMain.on('upd-check', (e) => { if (fromUs(e)) check(); });
ipcMain.on('upd-download', (e) => {
  if (MAC) { if (fromUs(e)) downloadMac(); return; }
  if (fromUs(e) && updater && status.state === 'available') updater.downloadUpdate().catch((err) => setStatus({ state: 'error', error: shortError(err) }));
});
// Still installieren und Tonalo danach wieder starten
ipcMain.on('upd-install', (e) => { if (MAC && fromUs(e) && status.state === 'ready') setImmediate(() => installMac(true)); });
ipcMain.on('upd-install', (e) => { if (fromUs(e) && updater && status.state === 'ready') setImmediate(() => { quitting = true; updater.quitAndInstall(true, true); }); });

// ---------------- Start
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showWindow();
  });
  app.whenReady().then(() => {
    if (MAC) macMenu(); else Menu.setApplicationMenu(null);
    icon = require('./app-icon.js').setupIcon(() => win, fromUs, ipcMain, () => options().accent, (hex) => saveOption('accent', hex));
    icon.changed = () => { if (tray) tray.setImage(icon.tray()); };
    paintTray();
    // Die App braucht keine Kamera, kein Mikrofon, keinen Standort …
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    setupHeaders();
    global.tonaloHeaders = (url, h) => headers.apply(url, h); // der Dienst stellt Anfragen an Audiobookshelf mit denselben Headern
    setupDJ();
    startService();
    setupRemote();
    createWindow();
    transport = require('./transport.js').setupTransport(() => win, fromUs, ipcMain);
    require('./streamdeck.js').setupStreamDeck(() => win, fromUs, ipcMain);
    require('./firewall.js').setupFirewall(app, fromUs, ipcMain);
    setupUpdater();
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => { if (MAC && status.state === 'ready') installMac(false); }); // loaded but not installed yet
  app.on('activate', showWindow);
  app.on('window-all-closed', () => app.quit());
}
