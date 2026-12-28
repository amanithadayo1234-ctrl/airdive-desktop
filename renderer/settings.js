const navButtons = Array.from(document.querySelectorAll('.nav button'));
const tabPanels = {
  engine: document.getElementById('tab-engine'),
  instructions: document.getElementById('tab-instructions'),
  privacy: document.getElementById('tab-privacy'),
  activity: document.getElementById('tab-activity'),
};

const providerSelect = document.getElementById('providerSelect');
const geminiFields = document.getElementById('geminiFields');
const openaiFields = document.getElementById('openaiFields');
const ollamaFields = document.getElementById('ollamaFields');
const geminiApiKey = document.getElementById('geminiApiKey');
const openaiApiKey = document.getElementById('openaiApiKey');
const ollamaUrl = document.getElementById('ollamaUrl');
const ollamaModel = document.getElementById('ollamaModel');
const modelSpeed = document.getElementById('modelSpeed');
const actionSpeed = document.getElementById('actionSpeed');
const maxSteps = document.getElementById('maxSteps');
const confirmSensitive = document.getElementById('confirmSensitive');
const detectMouseTakeover = document.getElementById('detectMouseTakeover');
const ttsEnabled = document.getElementById('ttsEnabled');
const saveEngineBtn = document.getElementById('saveEngineBtn');
const saveFeedback = document.getElementById('saveFeedback');

const instForm = document.getElementById('instForm');
const instTitle = document.getElementById('instTitle');
const instCategory = document.getElementById('instCategory');
const instBody = document.getElementById('instBody');
const instList = document.getElementById('instList');

const maskForm = document.getElementById('maskForm');
const maskLabel = document.getElementById('maskLabel');
const maskX = document.getElementById('maskX');
const maskY = document.getElementById('maskY');
const maskW = document.getElementById('maskW');
const maskH = document.getElementById('maskH');
const maskList = document.getElementById('maskList');

const historyList = document.getElementById('historyList');
const clearHistoryBtn = document.getElementById('clearHistoryBtn');

let currentConfig = null;

function switchTab(tabId) {
  const key = tabPanels[tabId] ? tabId : 'engine';
  navButtons.forEach((btn) => btn.classList.toggle('is-active', btn.dataset.tab === key));
  Object.entries(tabPanels).forEach(([k, el]) => el.classList.toggle('hidden', k !== key));
}

navButtons.forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));

function syncProviderVisibility() {
  const p = providerSelect.value;
  geminiFields.classList.toggle('hidden', p !== 'gemini');
  openaiFields.classList.toggle('hidden', p !== 'openai');
  ollamaFields.classList.toggle('hidden', p !== 'ollama');
}

providerSelect.addEventListener('change', syncProviderVisibility);

document.querySelectorAll('.toggle-vis').forEach((btn) => {
  btn.addEventListener('click', () => {
    const input = document.getElementById(btn.dataset.target);
    if (!input) return;
    const isPass = input.type === 'password';
    input.type = isPass ? 'text' : 'password';
    btn.textContent = isPass ? 'Hide' : 'Show';
  });
});

function populateConfig(cfg) {
  currentConfig = cfg;
  providerSelect.value = cfg.provider || 'gemini';
  geminiApiKey.value = cfg.geminiApiKey || '';
  openaiApiKey.value = cfg.openaiApiKey || '';
  ollamaUrl.value = cfg.ollamaUrl || 'http://localhost:11434';
  ollamaModel.value = cfg.ollamaModel || 'llama3.2-vision';
  modelSpeed.value = cfg.modelSpeed || 'default';
  actionSpeed.value = cfg.actionSpeed || 'balanced';
  maxSteps.value = cfg.maxSteps || 14;
  confirmSensitive.checked = cfg.confirmSensitiveActions !== false;
  detectMouseTakeover.checked = cfg.detectMouseTakeover !== false;
  ttsEnabled.checked = cfg.ttsEnabled !== false;
  syncProviderVisibility();
  renderInstructions(cfg.customInstructions || []);
  renderMasks(cfg.privacyMasks || []);
}

saveEngineBtn.addEventListener('click', async () => {
  const updated = await window.airdive.saveConfig({
    provider: providerSelect.value,
    geminiApiKey: geminiApiKey.value.trim(),
    openaiApiKey: openaiApiKey.value.trim(),
    ollamaUrl: ollamaUrl.value.trim() || 'http://localhost:11434',
    ollamaModel: ollamaModel.value.trim() || 'llama3.2-vision',
    modelSpeed: modelSpeed.value,
    actionSpeed: actionSpeed.value,
    maxSteps: Math.max(1, Math.min(25, Number(maxSteps.value) || 14)),
    confirmSensitiveActions: confirmSensitive.checked,
    detectMouseTakeover: detectMouseTakeover.checked,
    ttsEnabled: ttsEnabled.checked,
  });
  currentConfig = updated;
  saveFeedback.textContent = 'Saved!';
  setTimeout(() => {
    saveFeedback.textContent = '';
  }, 2200);
});

function renderInstructions(items) {
  instList.innerHTML = '';
  if (!items.length) {
    instList.innerHTML = '<div class="empty">No custom instructions yet.</div>';
    return;
  }
  items.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'item-row';
    const main = document.createElement('div');
    main.className = 'item-main';
    main.innerHTML = `<span class="item-meta">${escapeHtml(item.category || 'workflow')}</span><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.body)}</p>`;

    const actions = document.createElement('div');
    actions.className = 'item-actions';

    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = item.enabled !== false;
    toggle.addEventListener('change', async () => {
      const next = (currentConfig.customInstructions || []).map((x) =>
        x.id === item.id ? { ...x, enabled: toggle.checked } : x
      );
      await window.airdive.saveConfig({ customInstructions: next });
    });

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn-danger';
    del.textContent = 'Delete';
    del.addEventListener('click', async () => {
      const next = (currentConfig.customInstructions || []).filter((x) => x.id !== item.id);
      await window.airdive.saveConfig({ customInstructions: next });
    });

    actions.appendChild(toggle);
    actions.appendChild(del);
    row.appendChild(main);
    row.appendChild(actions);
    instList.appendChild(row);
  });
}

instForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = instTitle.value.trim();
  const body = instBody.value.trim();
  if (!title || !body) return;
  const next = [
    {
      id: `inst_${Date.now()}`,
      title,
      body,
      category: instCategory.value,
      enabled: true,
    },
    ...(currentConfig?.customInstructions || []),
  ];
  await window.airdive.saveConfig({ customInstructions: next });
  instTitle.value = '';
  instBody.value = '';
});

function renderMasks(items) {
  maskList.innerHTML = '';
  if (!items.length) {
    maskList.innerHTML = '<div class="empty">No privacy redaction masks configured.</div>';
    return;
  }
  items.forEach((m) => {
    const row = document.createElement('div');
    row.className = 'item-row';
    const main = document.createElement('div');
    main.className = 'item-main';
    main.innerHTML = `<strong>${escapeHtml(m.label)}</strong><p>Region: left ${m.x}%, top ${m.y}%, size ${m.width}% × ${m.height}%</p>`;

    const actions = document.createElement('div');
    actions.className = 'item-actions';

    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = m.active !== false;
    toggle.addEventListener('change', async () => {
      const next = (currentConfig.privacyMasks || []).map((x) =>
        x.id === m.id ? { ...x, active: toggle.checked } : x
      );
      await window.airdive.saveConfig({ privacyMasks: next });
    });

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn-danger';
    del.textContent = 'Delete';
    del.addEventListener('click', async () => {
      const next = (currentConfig.privacyMasks || []).filter((x) => x.id !== m.id);
      await window.airdive.saveConfig({ privacyMasks: next });
    });

    actions.appendChild(toggle);
    actions.appendChild(del);
    row.appendChild(main);
    row.appendChild(actions);
    maskList.appendChild(row);
  });
}

maskForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const label = maskLabel.value.trim();
  if (!label) return;
  const next = [
    {
      id: `mask_${Date.now()}`,
      label,
      x: Math.max(0, Math.min(95, Number(maskX.value) || 0)),
      y: Math.max(0, Math.min(95, Number(maskY.value) || 0)),
      width: Math.max(4, Math.min(100, Number(maskW.value) || 25)),
      height: Math.max(4, Math.min(100, Number(maskH.value) || 25)),
      active: true,
    },
    ...(currentConfig?.privacyMasks || []),
  ];
  await window.airdive.saveConfig({ privacyMasks: next });
  maskLabel.value = '';
});

function renderHistory(items = []) {
  historyList.innerHTML = '';
  if (!items.length) {
    historyList.innerHTML = '<div class="empty">No actions recorded yet. Press Ctrl+Space and run a command.</div>';
    return;
  }
  items.forEach((h) => {
    const row = document.createElement('div');
    row.className = 'item-row';
    const main = document.createElement('div');
    main.className = 'item-main';
    main.innerHTML = `<span class="item-meta">${escapeHtml(h.kind)} · ${escapeHtml(h.time)}</span><p>${escapeHtml(h.summary)}</p>`;
    row.appendChild(main);
    historyList.appendChild(row);
  });
}

clearHistoryBtn.addEventListener('click', () => window.airdive.clearHistory());

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

window.airdive.onOpenSettingsTab(switchTab);
window.airdive.onConfigUpdate(populateConfig);
window.airdive.onHistoryUpdate(renderHistory);

Promise.all([window.airdive.getConfig(), window.airdive.getHistory()]).then(([cfg, hist]) => {
  populateConfig(cfg);
  renderHistory(hist);
});
