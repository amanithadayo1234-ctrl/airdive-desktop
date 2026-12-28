const {
  app,
  BrowserWindow,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  session,
  Tray,
} = require('electron');
const path = require('node:path');
const { WindowsController } = require('./windowsController');
const { ConfigStore } = require('./configStore');
const { AgentLoop } = require('./agentLoop');
const { transcribeAudio } = require('./voiceTranscribe');

let barWindow = null;
let overlayWindow = null;
let settingsWindow = null;
let tray = null;
let configStore = null;
let controller = null;
let agentLoop = null;
let pendingReviewResolve = null;
let actionHistory = [];

function nowStamp() {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function addHistory(kind, summary) {
  actionHistory = [
    {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      time: nowStamp(),
      kind,
      summary: String(summary || ''),
    },
    ...actionHistory.slice(0, 79),
  ];
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.webContents.send('history:update', actionHistory);
  }
}

let overlayState = {
  annotationCount: 0,
  maskCount: 0,
  borderActive: false,
};

function syncOverlayVisibility() {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  const shouldShow =
    overlayState.annotationCount > 0 || overlayState.maskCount > 0 || overlayState.borderActive;
  if (shouldShow) {
    if (!overlayWindow.isVisible()) {
      overlayWindow.showInactive();
    }
  } else if (overlayWindow.isVisible()) {
    overlayWindow.hide();
  }
}

function broadcastConfig(cfg) {
  [barWindow, settingsWindow].forEach((win) => {
    if (win && !win.isDestroyed()) {
      win.webContents.send('config:update', cfg);
    }
  });
  const activeMasks = (cfg.privacyMasks || []).filter((m) => m && m.active);
  overlayState.maskCount = activeMasks.length;
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('overlay:masks', cfg.privacyMasks || []);
  }
  syncOverlayVisibility();
}

function createOverlayWindow() {
  const display = screen.getPrimaryDisplay();
  const { x, y, width, height } = display.bounds;

  overlayWindow = new BrowserWindow({
    x,
    y,
    width,
    height,
    title: '',
    show: false,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    thickFrame: false,
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  overlayWindow.setMenu(null);
  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });
  overlayWindow.loadFile(path.join(__dirname, '..', 'renderer', 'overlay.html'));

  overlayWindow.webContents.on('did-finish-load', () => {
    const cfg = configStore.get();
    const activeMasks = (cfg.privacyMasks || []).filter((m) => m && m.active);
    overlayState.maskCount = activeMasks.length;
    overlayWindow.webContents.send('overlay:masks', cfg.privacyMasks || []);
    syncOverlayVisibility();
  });
}

function createBarWindow() {
  const display = screen.getPrimaryDisplay();
  const barWidth = 770;
  const barHeight = 128;
  const x = Math.round(display.workArea.x + (display.workArea.width - barWidth) / 2);
  const y = display.workArea.y + 10;

  barWindow = new BrowserWindow({
    x,
    y,
    width: barWidth,
    height: barHeight,
    title: '',
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    thickFrame: false,
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  barWindow.setMenu(null);
  barWindow.setAlwaysOnTop(true, 'screen-saver');
  barWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  barWindow.loadFile(path.join(__dirname, '..', 'renderer', 'bar.html'));

  barWindow.on('closed', () => {
    barWindow = null;
  });
}

function openSettingsWindow(initialTab = 'engine') {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    settingsWindow.webContents.send('settings:tab', initialTab);
    return;
  }

  settingsWindow = new BrowserWindow({
    width: 860,
    height: 640,
    minWidth: 680,
    minHeight: 500,
    title: 'AirDive Settings & Activity',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    backgroundColor: '#f5f7fa',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  settingsWindow.loadFile(path.join(__dirname, '..', 'renderer', 'settings.html'));
  settingsWindow.webContents.on('did-finish-load', () => {
    settingsWindow.webContents.send('settings:tab', initialTab);
    settingsWindow.webContents.send('history:update', actionHistory);
  });

  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
}

function createTray() {
  const iconPath = path.join(__dirname, '..', 'assets', 'icon.png');
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 18, height: 18 });
  tray = new Tray(icon);
  tray.setToolTip(`AirDive v${app.getVersion()} — Voice & Vision Desktop Agent (Ctrl+Space)`);

  const menu = Menu.buildFromTemplate([
    {
      label: 'Show / Focus AirDive  (Ctrl+Space)',
      click: () => showAndFocusBar(),
    },
    {
      label: 'Emergency Stop  (Ctrl+Shift+X)',
      click: () => triggerEmergencyStop('Halted via system tray.'),
    },
    { type: 'separator' },
    {
      label: 'Clear On-Screen Marks',
      click: () => agentLoop?.clearAnnotations(),
    },
    {
      label: 'Settings & Activity…',
      click: () => openSettingsWindow('engine'),
    },
    { type: 'separator' },
    {
      label: 'Quit AirDive',
      click: () => app.quit(),
    },
  ]);

  tray.setContextMenu(menu);
  tray.on('click', () => showAndFocusBar());
}

function showAndFocusBar() {
  if (!barWindow || barWindow.isDestroyed()) {
    createBarWindow();
  }
  barWindow.show();
  barWindow.focus();
  barWindow.webContents.send('bar:focusInput');
}

function triggerEmergencyStop(reason) {
  if (pendingReviewResolve) {
    const fn = pendingReviewResolve;
    pendingReviewResolve = null;
    fn(false);
  }
  if (barWindow && !barWindow.isDestroyed()) {
    barWindow.webContents.send('agent:review', null);
  }
  agentLoop?.stop(reason);
}

/**
 * Captures the primary Windows monitor via desktopCapturer and applies opaque
 * dark redaction bars over any active Privacy Masks using overlayWindow's
 * offscreen HTML5 canvas (zero native image libraries required).
 */
async function captureRedactedDesktop(privacyMasks = []) {
  const barVisible = Boolean(barWindow && !barWindow.isDestroyed() && barWindow.isVisible());
  const overlayVisible = Boolean(
    overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()
  );

  try {
    if (barVisible) barWindow.setOpacity(0);
    if (overlayVisible) overlayWindow.setOpacity(0);
    await new Promise((r) => setTimeout(r, 35));

    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: 1280, height: 720 },
    });
    const primary = sources[0];
    if (!primary) {
      throw new Error('Could not capture screen. Check Windows screen capture permissions.');
    }

    const activeMasks = (privacyMasks || []).filter((m) => m && m.active);
    if (activeMasks.length === 0 || !overlayWindow || overlayWindow.isDestroyed()) {
      return primary.thumbnail.toJPEG(74).toString('base64');
    }

    const rawDataUrl = primary.thumbnail.toDataURL();
    const maskedDataUrl = await overlayWindow.webContents.executeJavaScript(
      `window.__redactFrame(${JSON.stringify(rawDataUrl)}, ${JSON.stringify(activeMasks)})`
    );
    return String(maskedDataUrl || '').replace(/^data:image\/[a-zA-Z]+;base64,/, '');
  } finally {
    if (barVisible && barWindow && !barWindow.isDestroyed()) barWindow.setOpacity(1);
    if (overlayVisible && overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.setOpacity(1);
  }
}

function registerShortcuts() {
  globalShortcut.register('CommandOrControl+Space', () => {
    if (!barWindow || barWindow.isDestroyed()) {
      showAndFocusBar();
      return;
    }
    if (barWindow.isVisible() && barWindow.isFocused()) {
      barWindow.hide();
    } else {
      showAndFocusBar();
    }
  });

  globalShortcut.register('CommandOrControl+Shift+X', () => {
    triggerEmergencyStop('Emergency stop triggered (Ctrl+Shift+X).');
  });

  globalShortcut.register('CommandOrControl+Shift+G', () => {
    const cfg = configStore.get();
    const nextMode = cfg.mode === 'guide' ? 'act' : 'guide';
    const updated = configStore.save({ mode: nextMode });
    broadcastConfig(updated);
    if (barWindow && !barWindow.isDestroyed()) {
      barWindow.webContents.send('agent:status', {
        state: 'idle',
        text: `Switched to ${nextMode === 'guide' ? 'Guide Only' : 'Live Control (Act)'} mode.`,
        tone: 'info',
      });
    }
  });
}

function setupIpc() {
  ipcMain.handle('config:get', () => configStore.get());
  ipcMain.handle('config:save', (_ev, patch) => {
    const updated = configStore.save(patch || {});
    broadcastConfig(updated);
    return updated;
  });

  ipcMain.handle('history:get', () => actionHistory);
  ipcMain.handle('history:clear', () => {
    actionHistory = [];
    if (settingsWindow && !settingsWindow.isDestroyed()) {
      settingsWindow.webContents.send('history:update', actionHistory);
    }
    return actionHistory;
  });

  ipcMain.handle('system:info', async () => {
    const info = await controller.getInfo().catch(() => ({ width: 1920, height: 1080 }));
    return {
      platform: process.platform,
      isWindows: process.platform === 'win32',
      width: info.width || 1920,
      height: info.height || 1080,
    };
  });

  ipcMain.handle('agent:run', async (_ev, { prompt, modeOverride }) => {
    void agentLoop.run(prompt, modeOverride);
    return { started: true };
  });

  ipcMain.handle('agent:stop', (_ev, reason) => {
    triggerEmergencyStop(reason || 'Stopped by user.');
    return { stopped: true };
  });

  ipcMain.handle('agent:resolveReview', (_ev, approved) => {
    const fn = pendingReviewResolve;
    pendingReviewResolve = null;
    if (barWindow && !barWindow.isDestroyed()) {
      barWindow.webContents.send('agent:review', null);
    }
    if (fn) fn(Boolean(approved));
    return { ok: true };
  });

  ipcMain.handle('settings:open', (_ev, tab) => {
    openSettingsWindow(tab || 'engine');
    return { ok: true };
  });

  ipcMain.handle('overlay:clear', () => {
    agentLoop.clearAnnotations();
    return { ok: true };
  });

  ipcMain.handle('overlay:dismiss', (_ev, id) => {
    agentLoop.dismissAnnotation(id);
    return { ok: true };
  });

  ipcMain.on('bar:resize', (_ev, requestedHeight) => {
    if (!barWindow || barWindow.isDestroyed()) return;
    const clamped = Math.max(88, Math.min(460, Math.round(Number(requestedHeight) || 128)));
    const [w] = barWindow.getSize();
    barWindow.setSize(w, clamped, false);
  });

  ipcMain.on('bar:hide', () => {
    if (barWindow && !barWindow.isDestroyed()) {
      barWindow.hide();
    }
  });

  ipcMain.handle('voice:transcribe', async (_ev, wavBase64) => {
    try {
      const result = await transcribeAudio({
        wavBase64,
        config: configStore.get(),
        controller,
      });
      if (result?.text) {
        addHistory('voice', `Heard (${result.engine}): ${result.text}`);
      }
      return { ok: true, ...result };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      addHistory('error', `Voice: ${message}`);
      return { ok: false, error: message };
    }
  });

  ipcMain.on('overlay:interactive', (_ev, interactive) => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    if (interactive) {
      overlayWindow.setIgnoreMouseEvents(false);
    } else {
      overlayWindow.setIgnoreMouseEvents(true, { forward: true });
    }
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showAndFocusBar();
  });
}

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  const allowedMedia = new Set(['media', 'microphone', 'audioCapture']);
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowedMedia.has(permission));
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(allowedMedia.has(permission));
  });

  configStore = new ConfigStore(app.getPath('userData'));
  controller = new WindowsController();
  controller.ensureStarted().catch((err) => {
    addHistory('error', `Input worker startup notice: ${err.message}`);
  });

  agentLoop = new AgentLoop({
    controller,
    captureScreen: captureRedactedDesktop,
    getConfig: () => configStore.get(),
    emitStatus: (status) => {
      if (barWindow && !barWindow.isDestroyed()) {
        barWindow.webContents.send('agent:status', status);
      }
    },
    emitAnnotations: (items) => {
      overlayState.annotationCount = Array.isArray(items) ? items.length : 0;
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.webContents.send('overlay:annotations', items);
      }
      syncOverlayVisibility();
    },
    emitBorder: (active) => {
      overlayState.borderActive = Boolean(active);
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.webContents.send('overlay:border', active);
      }
      syncOverlayVisibility();
    },
    requestReview: (payload) =>
      new Promise((resolve) => {
        pendingReviewResolve = resolve;
        showAndFocusBar();
        barWindow.webContents.send('agent:review', payload);
      }),
    addHistory,
  });

  setupIpc();
  createOverlayWindow();
  createBarWindow();
  createTray();
  registerShortcuts();

  screen.on('display-metrics-changed', () => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      const { x, y, width, height } = screen.getPrimaryDisplay().bounds;
      overlayWindow.setBounds({ x, y, width, height });
    }
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  controller?.stop();
});

app.on('window-all-closed', (e) => {
  // Keep running silently in the Windows System Tray until user clicks Quit
  e.preventDefault();
});
