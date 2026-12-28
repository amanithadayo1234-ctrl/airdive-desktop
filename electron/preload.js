const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('airdive', {
  // Agent commands
  runPrompt: (prompt, modeOverride) => ipcRenderer.invoke('agent:run', { prompt, modeOverride }),
  stopAgent: (reason) => ipcRenderer.invoke('agent:stop', reason),
  resolveReview: (approved) => ipcRenderer.invoke('agent:resolveReview', approved),
  transcribeVoice: (wavBase64) => ipcRenderer.invoke('voice:transcribe', wavBase64),

  // Settings & Config
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (patch) => ipcRenderer.invoke('config:save', patch),
  getHistory: () => ipcRenderer.invoke('history:get'),
  clearHistory: () => ipcRenderer.invoke('history:clear'),

  // Window & Overlay Controls
  resizeBar: (height) => ipcRenderer.send('bar:resize', height),
  hideBar: () => ipcRenderer.send('bar:hide'),
  openSettings: (tab) => ipcRenderer.invoke('settings:open', tab),
  clearAnnotations: () => ipcRenderer.invoke('overlay:clear'),
  dismissAnnotation: (id) => ipcRenderer.invoke('overlay:dismiss', id),
  setOverlayInteractive: (interactive) => ipcRenderer.send('overlay:interactive', interactive),
  getPlatformInfo: () => ipcRenderer.invoke('system:info'),

  // Event Subscriptions
  onStatus: (cb) => {
    const listener = (_ev, data) => cb(data);
    ipcRenderer.on('agent:status', listener);
    return () => ipcRenderer.removeListener('agent:status', listener);
  },
  onReviewRequest: (cb) => {
    const listener = (_ev, data) => cb(data);
    ipcRenderer.on('agent:review', listener);
    return () => ipcRenderer.removeListener('agent:review', listener);
  },
  onAnnotations: (cb) => {
    const listener = (_ev, data) => cb(data);
    ipcRenderer.on('overlay:annotations', listener);
    return () => ipcRenderer.removeListener('overlay:annotations', listener);
  },
  onPrivacyMasks: (cb) => {
    const listener = (_ev, data) => cb(data);
    ipcRenderer.on('overlay:masks', listener);
    return () => ipcRenderer.removeListener('overlay:masks', listener);
  },
  onAgentBorder: (cb) => {
    const listener = (_ev, active) => cb(active);
    ipcRenderer.on('overlay:border', listener);
    return () => ipcRenderer.removeListener('overlay:border', listener);
  },
  onHistoryUpdate: (cb) => {
    const listener = (_ev, items) => cb(items);
    ipcRenderer.on('history:update', listener);
    return () => ipcRenderer.removeListener('history:update', listener);
  },
  onConfigUpdate: (cb) => {
    const listener = (_ev, cfg) => cb(cfg);
    ipcRenderer.on('config:update', listener);
    return () => ipcRenderer.removeListener('config:update', listener);
  },
  onFocusInput: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('bar:focusInput', listener);
    return () => ipcRenderer.removeListener('bar:focusInput', listener);
  },
  onOpenSettingsTab: (cb) => {
    const listener = (_ev, tab) => cb(tab);
    ipcRenderer.on('settings:tab', listener);
    return () => ipcRenderer.removeListener('settings:tab', listener);
  },
});
