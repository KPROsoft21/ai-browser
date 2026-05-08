/* ── Constants ──────────────────────────────────────────────── */
const HISTORY_KEY   = 'browser_history';
const BOOKMARKS_KEY = 'browser_bookmarks';
const SETTINGS_KEY  = 'browser_settings';
const MAX_HISTORY   = 500;

const DEFAULT_SHORTCUTS = [
  { label: 'Google',  url: 'https://www.google.com' },
  { label: 'YouTube', url: 'https://www.youtube.com' },
  { label: 'GitHub',  url: 'https://github.com' },
  { label: 'Claude',  url: 'https://claude.ai' },
];

/* ── State ─────────────────────────────────────────────────── */
let tabs        = [];
let aiRunning   = false;
let aiInputMode = false;
let toastTimer  = null;
let currentPanel = null;
const recentlyRecorded = new Map(); // url → timestamp, throttle history adds

/* ── DOM refs ──────────────────────────────────────────────── */
const tabsList          = document.getElementById('tabs-list');
const newTabBtn         = document.getElementById('new-tab-btn');
const btnBack           = document.getElementById('btn-back');
const btnFwd            = document.getElementById('btn-fwd');
const btnReload         = document.getElementById('btn-reload');
const addrBar           = document.getElementById('addr-bar');
const addrInput         = document.getElementById('addr-input');
const aiBtn             = document.getElementById('ai-btn');
const aiToast           = document.getElementById('ai-toast');
const aiMsg             = document.getElementById('ai-msg');
const aiStop            = document.getElementById('ai-stop');
const bookmarkBtn       = document.getElementById('bookmark-btn');
const btnHistory        = document.getElementById('btn-history');
const btnBookmarks      = document.getElementById('btn-bookmarks');
const btnSettings       = document.getElementById('btn-settings');
const sidePanel         = document.getElementById('side-panel');
const panelTitle        = document.getElementById('panel-title');
const panelClearBtn     = document.getElementById('panel-clear-btn');
const panelClose        = document.getElementById('panel-close');
const panelSearchWrap   = document.getElementById('panel-search-wrap');
const panelSearchInput  = document.getElementById('panel-search-input');
const panelBody         = document.getElementById('panel-body');

/* ── Default favicon SVG ───────────────────────────────────── */
const GLOBE_SVG = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18" fill="none" stroke="%2355557a" stroke-width="1.5" stroke-linecap="round"><circle cx="9" cy="9" r="7.5"/><line x1="1.5" y1="9" x2="16.5" y2="9"/><path d="M9 1.5a11.5 11.5 0 0 1 3 7.5 11.5 11.5 0 0 1-3 7.5 11.5 11.5 0 0 1-3-7.5 11.5 11.5 0 0 1 3-7.5z"/></svg>`
)}`;

/* ── Storage helpers ───────────────────────────────────────── */
function loadHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); } catch { return []; }
}
function saveHistory(h) { localStorage.setItem(HISTORY_KEY, JSON.stringify(h)); }

function loadBookmarks() {
  try { return JSON.parse(localStorage.getItem(BOOKMARKS_KEY) || '[]'); } catch { return []; }
}
function saveBookmarks(b) { localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(b)); }

function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    return s
      ? { searchEngine: 'google', shortcuts: DEFAULT_SHORTCUTS, ...s }
      : { searchEngine: 'google', shortcuts: [...DEFAULT_SHORTCUTS] };
  } catch { return { searchEngine: 'google', shortcuts: [...DEFAULT_SHORTCUTS] }; }
}
function saveSettings(s) { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); }

/* ── History helpers ───────────────────────────────────────── */
function addHistoryEntry(url, title, favicon) {
  if (!url || url === '' || url === 'about:blank' || url.startsWith('file://')) return;
  const last = recentlyRecorded.get(url);
  if (last && Date.now() - last < 30000) return;
  recentlyRecorded.set(url, Date.now());
  const hist = loadHistory();
  const filtered = hist.filter(h => h.url !== url);
  filtered.unshift({ url, title: title || url, favicon: favicon || null, timestamp: Date.now() });
  if (filtered.length > MAX_HISTORY) filtered.length = MAX_HISTORY;
  saveHistory(filtered);
}

function removeFromHistory(url) {
  saveHistory(loadHistory().filter(h => h.url !== url));
  recentlyRecorded.delete(url);
}

function clearHistory() {
  saveHistory([]);
  recentlyRecorded.clear();
}

/* ── Bookmark helpers ──────────────────────────────────────── */
function isBookmarked(url) {
  return !!url && loadBookmarks().some(b => b.url === url);
}

function toggleBookmark() {
  const active = tabs.find(t => t.active);
  if (!active || !active.url || active.url === '') return;
  const bms = loadBookmarks();
  const idx = bms.findIndex(b => b.url === active.url);
  if (idx >= 0) {
    bms.splice(idx, 1);
  } else {
    bms.unshift({ url: active.url, title: active.title || active.url, favicon: active.favicon || null, addedAt: Date.now() });
  }
  saveBookmarks(bms);
  updateBookmarkBtn(active.url);
  if (currentPanel === 'bookmarks') renderBookmarksPanel(panelSearchInput.value);
}

function updateBookmarkBtn(url) {
  const valid = url && url !== '' && !url.startsWith('file://');
  const bm = valid && isBookmarked(url);
  bookmarkBtn.classList.toggle('bookmarked', !!bm);
  bookmarkBtn.title = bm ? 'Remove bookmark' : 'Bookmark this page';
}

/* ── Utility ───────────────────────────────────────────────── */
function esc(s) {
  if (!s) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function isToday(d) {
  const t = new Date();
  return d.getDate() === t.getDate() && d.getMonth() === t.getMonth() && d.getFullYear() === t.getFullYear();
}
function isYesterday(d) {
  const y = new Date(); y.setDate(y.getDate() - 1);
  return d.getDate() === y.getDate() && d.getMonth() === y.getMonth() && d.getFullYear() === y.getFullYear();
}
function fmtDate(ts) {
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function itemFavHtml(favicon) {
  const src = favicon || GLOBE_SVG;
  return `<img class="panel-item-fav-img" src="${esc(src)}" alt="">`;
}

function fixFavicons() {
  panelBody.querySelectorAll('.panel-item-fav-img').forEach(img => {
    img.onerror = () => { img.src = GLOBE_SVG; };
  });
}

/* ── Tab rendering ─────────────────────────────────────────── */
function renderTabs() {
  tabsList.innerHTML = '';
  tabs.forEach((tab, i) => {
    const el = document.createElement('div');
    el.className = 'tab' + (tab.active ? ' active' : '');
    el.title = tab.title;

    if (tab.loading) {
      const sp = document.createElement('div');
      sp.className = 'tab-spinner';
      el.appendChild(sp);
    } else {
      const img = document.createElement('img');
      img.className = 'tab-fav';
      img.src = tab.favicon || GLOBE_SVG;
      img.onerror = () => { img.src = GLOBE_SVG; };
      el.appendChild(img);
    }

    const title = document.createElement('span');
    title.className = 'tab-title';
    title.textContent = tab.title || 'New Tab';
    el.appendChild(title);

    const x = document.createElement('button');
    x.className = 'tab-x';
    x.innerHTML = '×';
    x.title = 'Close tab';
    x.addEventListener('click', (e) => { e.stopPropagation(); window.browser.closeTab(i); });
    el.appendChild(x);

    el.addEventListener('click', () => window.browser.switchTab(i));
    el.addEventListener('mousedown', (e) => { if (e.button === 1) { e.preventDefault(); window.browser.closeTab(i); } });
    tabsList.appendChild(el);
  });
}

/* ── Tabs updated ──────────────────────────────────────────── */
window.browser.onTabsUpdated((data) => {
  tabs = data;
  renderTabs();

  const active = tabs.find(t => t.active);
  if (!active) return;

  if (document.activeElement !== addrInput) {
    addrInput.value = (active.url === 'about:blank' || active.url === '') ? '' : active.url;
  }

  btnBack.disabled   = !active.canGoBack;
  btnFwd.disabled    = !active.canGoForward;
  btnReload.disabled = false;

  updateBookmarkBtn(active.url);

  // Record history when page finishes loading
  if (!active.loading && active.url) {
    addHistoryEntry(active.url, active.title, active.favicon);
  }

  // Refresh open history panel
  if (currentPanel === 'history' && !active.loading) {
    renderHistoryPanel(panelSearchInput.value);
  }
});

/* ── AI Status ─────────────────────────────────────────────── */
window.browser.onAIStatus(({ message, type }) => {
  clearTimeout(toastTimer);
  aiToast.classList.remove('hidden', 'fade-out', 'done', 'error', 'stopped');
  aiMsg.textContent = message;

  const terminal = type === 'done' || type === 'error' || type === 'stopped';
  aiRunning = !terminal;

  if (terminal) {
    aiToast.classList.add(type);
    addrBar.classList.remove('ai-active');
    aiBtn.classList.remove('active');
    toastTimer = setTimeout(() => {
      aiToast.classList.add('fade-out');
      setTimeout(() => aiToast.classList.add('hidden'), 200);
    }, 4000);
  } else {
    addrBar.classList.add('ai-active');
    aiBtn.classList.add('active');
  }
});

/* ── AI input mode ─────────────────────────────────────────── */
const PLACEHOLDER_DEFAULT = 'Search or enter URL…  (Ctrl+Enter for AI)';
const PLACEHOLDER_AI      = 'What would you like AI to do?  Press Enter to send…';

function enterAIMode() {
  aiInputMode = true;
  addrInput.value = '';
  addrInput.placeholder = PLACEHOLDER_AI;
  addrInput.focus();
  aiBtn.classList.add('active');
  addrBar.classList.add('ai-mode');        // green glow
}

function exitAIMode() {
  aiInputMode = false;
  addrInput.placeholder = PLACEHOLDER_DEFAULT;
  aiBtn.classList.remove('active');
  addrBar.classList.remove('ai-mode');     // remove green glow
}

/* ── Navigation helpers ────────────────────────────────────── */
function navigate() {
  const v = addrInput.value.trim();
  if (!v) return;
  exitAIMode();
  window.browser.navigate(v);
  addrInput.blur();
}

function sendAI() {
  const v = addrInput.value.trim();
  if (!v) { enterAIMode(); return; }
  window.browser.sendAICommand(v);
  exitAIMode();
  addrInput.blur();
}

/* ── Address bar events ────────────────────────────────────── */
addrInput.addEventListener('focus', () => addrInput.select());
addrInput.addEventListener('blur',  () => { if (!aiRunning) exitAIMode(); });
addrInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    if (aiInputMode || e.ctrlKey || e.metaKey) sendAI();
    else navigate();
  }
  if (e.key === 'Escape') {
    exitAIMode();
    const active = tabs.find(t => t.active);
    if (active) addrInput.value = (active.url === 'about:blank' || active.url === '') ? '' : active.url;
    addrInput.blur();
  }
});

/* ── Toolbar buttons ───────────────────────────────────────── */
newTabBtn.addEventListener('click',    () => window.browser.newTab());
btnBack.addEventListener('click',      () => window.browser.goBack());
btnFwd.addEventListener('click',       () => window.browser.goForward());
btnReload.addEventListener('click',    () => window.browser.reload());
bookmarkBtn.addEventListener('click',  () => toggleBookmark());
aiStop.addEventListener('click',       () => window.browser.stopAI());

aiBtn.addEventListener('click', () => {
  const v = addrInput.value.trim();
  if (!v || aiInputMode) {
    if (!aiInputMode) enterAIMode();
    else addrInput.focus();
  } else {
    const looksLikeUrl = /^https?:\/\//.test(v) || /^[a-zA-Z0-9-]+\.[a-zA-Z]{2,}(\/|$)/.test(v);
    if (looksLikeUrl) enterAIMode();
    else sendAI();
  }
});

/* ── Panel ─────────────────────────────────────────────────── */
function openPanel(name) {
  if (currentPanel === name) { closePanel(); return; }
  currentPanel = name;
  sidePanel.classList.remove('hidden');
  window.browser.setPanelOpen(true);

  panelTitle.textContent = { history: 'History', bookmarks: 'Bookmarks', settings: 'Settings' }[name] || name;
  panelClearBtn.classList.toggle('hidden', name !== 'history');
  panelSearchWrap.classList.toggle('hidden', name === 'settings');
  panelSearchInput.value = '';

  btnHistory.classList.toggle('active',   name === 'history');
  btnBookmarks.classList.toggle('active', name === 'bookmarks');
  btnSettings.classList.toggle('active',  name === 'settings');

  if (name === 'history')        renderHistoryPanel('');
  else if (name === 'bookmarks') renderBookmarksPanel('');
  else if (name === 'settings')  renderSettingsPanel();
}

function closePanel() {
  currentPanel = null;
  sidePanel.classList.add('hidden');
  window.browser.setPanelOpen(false);
  btnHistory.classList.remove('active');
  btnBookmarks.classList.remove('active');
  btnSettings.classList.remove('active');
}

btnHistory.addEventListener('click',   () => openPanel('history'));
btnBookmarks.addEventListener('click', () => openPanel('bookmarks'));
btnSettings.addEventListener('click',  () => openPanel('settings'));
panelClose.addEventListener('click',   () => closePanel());

panelClearBtn.addEventListener('click', () => {
  if (confirm('Clear all browsing history?')) {
    clearHistory();
    renderHistoryPanel('');
  }
});

panelSearchInput.addEventListener('input', () => {
  if (currentPanel === 'history')        renderHistoryPanel(panelSearchInput.value);
  else if (currentPanel === 'bookmarks') renderBookmarksPanel(panelSearchInput.value);
});

/* ── History panel ─────────────────────────────────────────── */
function renderHistoryPanel(filter) {
  let hist = loadHistory();
  if (filter) {
    const q = filter.toLowerCase();
    hist = hist.filter(h => (h.title || '').toLowerCase().includes(q) || h.url.toLowerCase().includes(q));
  }

  if (hist.length === 0) {
    panelBody.innerHTML = `<div class="panel-empty">${filter ? 'No matches found' : 'No browsing history yet'}</div>`;
    return;
  }

  // Group by date
  const groups = new Map();
  for (const item of hist) {
    const d = new Date(item.timestamp);
    const key = isToday(d) ? 'Today' : isYesterday(d) ? 'Yesterday' : fmtDate(item.timestamp);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }

  let html = '';
  for (const [group, items] of groups) {
    html += `<div class="panel-section-header">${esc(group)}</div>`;
    for (const item of items) {
      html += `<div class="panel-item" data-url="${esc(item.url)}">
        <span class="panel-item-fav">${itemFavHtml(item.favicon)}</span>
        <div class="panel-item-info">
          <div class="panel-item-title">${esc(item.title || item.url)}</div>
          <div class="panel-item-url">${esc(item.url)}</div>
        </div>
        <span class="panel-item-time">${fmtTime(item.timestamp)}</span>
        <button class="panel-item-del" data-url="${esc(item.url)}" title="Remove">
          <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
            <line x1="2" y1="2" x2="10" y2="10"/><line x1="10" y1="2" x2="2" y2="10"/>
          </svg>
        </button>
      </div>`;
    }
  }
  panelBody.innerHTML = html;
  fixFavicons();

  panelBody.querySelectorAll('.panel-item').forEach(el => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('.panel-item-del')) return;
      window.browser.navigate(el.dataset.url);
      closePanel();
    });
  });
  panelBody.querySelectorAll('.panel-item-del').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      removeFromHistory(btn.dataset.url);
      renderHistoryPanel(panelSearchInput.value);
    });
  });
}

/* ── Bookmarks panel ───────────────────────────────────────── */
function renderBookmarksPanel(filter) {
  let bms = loadBookmarks();
  if (filter) {
    const q = filter.toLowerCase();
    bms = bms.filter(b => (b.title || '').toLowerCase().includes(q) || b.url.toLowerCase().includes(q));
  }

  if (bms.length === 0) {
    panelBody.innerHTML = `<div class="panel-empty">${filter ? 'No matches found' : 'No bookmarks yet.<br>Click ☆ in the address bar to save a page.'}</div>`;
    return;
  }

  let html = '';
  for (const item of bms) {
    html += `<div class="panel-item" data-url="${esc(item.url)}">
      <span class="panel-item-fav">${itemFavHtml(item.favicon)}</span>
      <div class="panel-item-info">
        <div class="panel-item-title">${esc(item.title || item.url)}</div>
        <div class="panel-item-url">${esc(item.url)}</div>
      </div>
      <button class="panel-item-del" data-url="${esc(item.url)}" title="Remove bookmark">
        <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <line x1="2" y1="2" x2="10" y2="10"/><line x1="10" y1="2" x2="2" y2="10"/>
        </svg>
      </button>
    </div>`;
  }
  panelBody.innerHTML = html;
  fixFavicons();

  panelBody.querySelectorAll('.panel-item').forEach(el => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('.panel-item-del')) return;
      window.browser.navigate(el.dataset.url);
      closePanel();
    });
  });
  panelBody.querySelectorAll('.panel-item-del').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const url = btn.dataset.url;
      saveBookmarks(loadBookmarks().filter(b => b.url !== url));
      const active = tabs.find(t => t.active);
      if (active) updateBookmarkBtn(active.url);
      renderBookmarksPanel(panelSearchInput.value);
    });
  });
}

/* ── Settings panel ────────────────────────────────────────── */
function renderSettingsPanel() {
  const s = loadSettings();

  const engines = [
    ['google',     'Google'],
    ['bing',       'Bing'],
    ['duckduckgo', 'DuckDuckGo'],
    ['brave',      'Brave Search'],
  ];

  const engineOpts = engines.map(([v, l]) =>
    `<option value="${v}"${s.searchEngine === v ? ' selected' : ''}>${l}</option>`
  ).join('');

  const scRows = s.shortcuts.map(sc => `
    <div class="sc-row">
      <input class="sc-input sc-label" placeholder="Label" value="${esc(sc.label)}">
      <input class="sc-input sc-url"   placeholder="https://…" value="${esc(sc.url)}">
      <button class="sc-del" title="Remove">
        <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <line x1="2" y1="2" x2="10" y2="10"/><line x1="10" y1="2" x2="2" y2="10"/>
        </svg>
      </button>
    </div>
  `).join('');

  panelBody.innerHTML = `
    <div class="settings-section">
      <div class="settings-label">Search Engine</div>
      <select class="settings-select" id="s-engine">${engineOpts}</select>
    </div>
    <div class="settings-section">
      <div class="settings-label">Homepage Shortcuts</div>
      <div id="sc-list">${scRows}</div>
      <button class="btn-panel-action" id="btn-add-sc" style="margin-top:8px">+ Add Shortcut</button>
    </div>
    <div class="settings-section">
      <button class="btn-panel-save" id="btn-save-settings">Save Settings</button>
    </div>
  `;

  // Delete existing rows
  panelBody.querySelectorAll('#sc-list .sc-del').forEach(btn => {
    btn.addEventListener('click', () => btn.closest('.sc-row').remove());
  });

  // Add new row
  document.getElementById('btn-add-sc').addEventListener('click', () => {
    const list = document.getElementById('sc-list');
    const row = document.createElement('div');
    row.className = 'sc-row';
    row.innerHTML = `
      <input class="sc-input sc-label" placeholder="Label" value="">
      <input class="sc-input sc-url"   placeholder="https://…" value="">
      <button class="sc-del" title="Remove">
        <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <line x1="2" y1="2" x2="10" y2="10"/><line x1="10" y1="2" x2="2" y2="10"/>
        </svg>
      </button>
    `;
    row.querySelector('.sc-del').addEventListener('click', () => row.remove());
    list.appendChild(row);
    row.querySelector('.sc-label').focus();
  });

  // Save
  document.getElementById('btn-save-settings').addEventListener('click', () => {
    const engine = document.getElementById('s-engine').value;
    const shortcuts = Array.from(panelBody.querySelectorAll('#sc-list .sc-row')).map(row => ({
      label: row.querySelector('.sc-label').value.trim(),
      url:   row.querySelector('.sc-url').value.trim(),
    })).filter(sc => sc.label && sc.url);

    saveSettings({ searchEngine: engine, shortcuts });
    window.browser.setSearchEngine(engine);

    const btn = document.getElementById('btn-save-settings');
    if (btn) {
      const orig = btn.textContent;
      btn.textContent = 'Saved!';
      btn.style.cssText = 'background:rgba(74,222,128,.25);color:#4ade80;';
      setTimeout(() => { if (btn) { btn.textContent = orig; btn.style.cssText = ''; } }, 2000);
    }
  });
}

/* ── Keyboard shortcuts ────────────────────────────────────── */
document.addEventListener('keydown', (e) => {
  // Don't intercept panel inputs / selects
  const tag = document.activeElement?.tagName;
  if ((tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') && document.activeElement !== addrInput) return;

  const mod = e.ctrlKey || e.metaKey;

  if (mod && e.key === 't')               { e.preventDefault(); window.browser.newTab(); }
  if (mod && e.key === 'w')               { e.preventDefault(); const idx = tabs.findIndex(t => t.active); if (idx >= 0) window.browser.closeTab(idx); }
  if (mod && e.key === 'r')               { e.preventDefault(); window.browser.reload(); }
  if (mod && e.key === 'l')               { e.preventDefault(); addrInput.focus(); addrInput.select(); }
  if (e.altKey && e.key === 'ArrowLeft')  { e.preventDefault(); window.browser.goBack(); }
  if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); window.browser.goForward(); }
  if (e.key === 'Escape' && currentPanel) { closePanel(); }

  if (mod && e.key >= '1' && e.key <= '9') {
    e.preventDefault();
    const idx = parseInt(e.key) - 1;
    if (idx < tabs.length) window.browser.switchTab(idx);
  }
});

/* ── Init ──────────────────────────────────────────────────── */
// Apply saved search engine preference to main process
const _initSettings = loadSettings();
window.browser.setSearchEngine(_initSettings.searchEngine);
