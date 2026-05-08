const { app, BrowserWindow, WebContentsView, ipcMain, session } = require('electron');
const path = require('path');

require('dotenv').config();

const HOME_FILE = path.join(__dirname, 'renderer', 'home.html');

function isHomeUrl(url) {
  if (!url) return true;
  try {
    const u = new URL(url);
    return u.protocol === 'file:' && u.pathname.endsWith('home.html');
  } catch { return false; }
}

let mainWindow = null;
const tabs = [];
let activeIndex = 0;
let agent = null;

const SEARCH_ENGINES = {
  google:     q => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
  bing:       q => `https://www.bing.com/search?q=${encodeURIComponent(q)}`,
  duckduckgo: q => `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
  brave:      q => `https://search.brave.com/search?q=${encodeURIComponent(q)}`,
};
let currentSearchEngine = 'google';
let panelOpen = false;
const PANEL_W = 320;

const TAB_BAR_H = 36;
const NAV_BAR_H = 52;
const TOOLBAR_H = TAB_BAR_H + NAV_BAR_H;

// ─── Window ───────────────────────────────────────────────────────────────────

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 14, y: 10 } } : {}),
    frame: process.platform !== 'darwin',
    backgroundColor: '#1e1e2e',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Generous permissions for a real browser experience
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(true));

  mainWindow.webContents.on('did-finish-load', () => {
    createTab();
  });

  mainWindow.on('resize', updateActiveBounds);
  mainWindow.on('closed', () => { mainWindow = null; });

  const Agent = require('./agent');
  agent = new Agent(mainWindow);
}

// ─── Tab helpers ──────────────────────────────────────────────────────────────

function getSize() {
  const b = mainWindow.getContentBounds();
  return { w: b.width, h: b.height };
}

function notifyTabs() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send(
    'tabs-updated',
    tabs.map((t, i) => ({
      id: t.id,
      url: isHomeUrl(t.url) ? '' : t.url,
      title: isHomeUrl(t.url) ? 'New Tab' : (t.title || 'New Tab'),
      favicon: isHomeUrl(t.url) ? null : t.favicon,
      loading: t.loading,
      active: i === activeIndex,
      canGoBack: t.view.webContents.canGoBack(),
      canGoForward: t.view.webContents.canGoForward(),
    }))
  );
}

function updateActiveBounds() {
  if (!mainWindow || tabs.length === 0) return;
  const { w, h } = getSize();
  const contentW = panelOpen ? Math.max(w - PANEL_W, 0) : w;
  tabs[activeIndex]?.view.setBounds({ x: 0, y: TOOLBAR_H, width: contentW, height: Math.max(h - TOOLBAR_H, 0) });
}

function hideView(view) {
  view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
}

function createTab(url = null) {
  const view = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,            // allow JS injection by agent
      allowRunningInsecureContent: true,
    },
  });

  mainWindow.contentView.addChildView(view);

  const tab = {
    id: `t${Date.now()}`,
    view,
    url: '',
    title: 'New Tab',
    favicon: null,
    loading: true,
  };
  tabs.push(tab);

  // Open new-window events as new tabs instead of OS windows
  view.webContents.setWindowOpenHandler(({ url: u }) => {
    createTab(u);
    return { action: 'deny' };
  });

  view.webContents.on('did-start-loading', () => { tab.loading = true; notifyTabs(); });
  view.webContents.on('did-stop-loading', () => {
    tab.loading = false;
    tab.url = view.webContents.getURL();
    notifyTabs();
  });
  view.webContents.on('page-title-updated', (_, t) => { tab.title = t || 'Untitled'; notifyTabs(); });
  view.webContents.on('page-favicon-updated', (_, favs) => { tab.favicon = favs[0] || null; notifyTabs(); });
  view.webContents.on('did-navigate', (_, u) => { tab.url = u; notifyTabs(); });
  view.webContents.on('did-navigate-in-page', (_, u) => { tab.url = u; notifyTabs(); });

  if (url) {
    view.webContents.loadURL(url).catch(() => {});
  } else {
    view.webContents.loadFile(HOME_FILE).catch(() => {});
  }

  switchTab(tabs.length - 1);
  return tab.id;
}

function switchTab(idx) {
  if (idx < 0 || idx >= tabs.length) return;
  tabs.forEach((t, i) => { if (i !== idx) hideView(t.view); });
  activeIndex = idx;
  updateActiveBounds();
  notifyTabs();
}

function closeTab(idx) {
  if (idx < 0 || idx >= tabs.length) return;
  const tab = tabs[idx];
  mainWindow.contentView.removeChildView(tab.view);
  tabs.splice(idx, 1);

  if (tabs.length === 0) { createTab(); return; }  // opens home page
  switchTab(Math.min(activeIndex, tabs.length - 1));
}

function resolveUrl(raw) {
  const s = raw.trim();
  if (!s) return null;
  if (/^(https?:\/\/|about:|file:\/\/)/.test(s)) return s;
  if (/^[a-zA-Z0-9-]+(\.[a-zA-Z]{2,})(\/|$)/.test(s)) return 'https://' + s;
  const fn = SEARCH_ENGINES[currentSearchEngine] || SEARCH_ENGINES.google;
  return fn(s);
}

// ─── IPC ──────────────────────────────────────────────────────────────────────

ipcMain.on('navigate', (_, url) => {
  const u = resolveUrl(url);
  if (u && tabs[activeIndex]) tabs[activeIndex].view.webContents.loadURL(u).catch(() => {});
});

ipcMain.on('go-back',        () => tabs[activeIndex]?.view.webContents.goBack());
ipcMain.on('go-forward',     () => tabs[activeIndex]?.view.webContents.goForward());
ipcMain.on('reload',         () => tabs[activeIndex]?.view.webContents.reload());
ipcMain.on('stop-loading',   () => tabs[activeIndex]?.view.webContents.stop());

ipcMain.on('new-tab',   (_, url) => createTab(url || null));
ipcMain.on('close-tab', (_, idx) => closeTab(idx));
ipcMain.on('switch-tab', (_, idx) => switchTab(idx));

ipcMain.on('ai-command', async (_, command) => {
  const tab = tabs[activeIndex];
  if (!tab || !agent) return;
  await agent.executeCommand(command, tab.view.webContents);
});

ipcMain.on('stop-ai', () => agent?.stop());

ipcMain.on('set-search-engine', (_, engine) => {
  if (SEARCH_ENGINES[engine]) currentSearchEngine = engine;
});

ipcMain.on('set-panel-open', (_, open) => {
  panelOpen = open;
  updateActiveBounds();
});

// ─── Boot ─────────────────────────────────────────────────────────────────────

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

// Allow all certificate errors (real browser behaviour)
app.on('certificate-error', (event, wc, url, err, cert, cb) => { event.preventDefault(); cb(true); });
