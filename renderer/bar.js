const rootEl = document.getElementById('root');
const pillEl = document.getElementById('pill');
const cmdForm = document.getElementById('cmdForm');
const cmdInput = document.getElementById('cmdInput');
const micBtn = document.getElementById('micBtn');
const sendBtn = document.getElementById('sendBtn');
const stopBtn = document.getElementById('stopBtn');
const clearBtn = document.getElementById('clearBtn');
const settingsBtn = document.getElementById('settingsBtn');
const statusStrip = document.getElementById('statusStrip');
const statusBadge = document.getElementById('statusBadge');
const statusText = document.getElementById('statusText');
const reviewCard = document.getElementById('reviewCard');
const reviewTitle = document.getElementById('reviewTitle');
const reviewReason = document.getElementById('reviewReason');
const approveBtn = document.getElementById('approveBtn');
const denyBtn = document.getElementById('denyBtn');
const modeButtons = Array.from(document.querySelectorAll('.mode-seg button'));

let currentMode = 'auto';
let isBusy = false;
let isListening = false;
let recognition = null;
let lastEscTs = 0;

function syncBarHeight() {
  const h = Math.ceil(rootEl.getBoundingClientRect().height) + 6;
  window.airdive.resizeBar(h);
}

new ResizeObserver(syncBarHeight).observe(rootEl);

function setModeUI(mode) {
  currentMode = mode;
  modeButtons.forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.mode === mode);
  });
}

function setBusyUI(busy) {
  isBusy = busy;
  pillEl.classList.toggle('is-busy', busy);
  sendBtn.classList.toggle('hidden', busy);
  stopBtn.classList.toggle('hidden', !busy);
}

function speakText(text) {
  if (!text || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.06;
    window.speechSynthesis.speak(u);
  } catch {
    // ignore speech errors
  }
}

function updateStatus({ state, text, tone = 'neutral', spoken = '' }) {
  const busy = state === 'thinking' || state === 'acting' || state === 'review';
  setBusyUI(busy);
  statusStrip.className = `status-strip tone-${tone}`;
  statusBadge.textContent =
    state === 'thinking'
      ? 'Watching'
      : state === 'acting'
        ? 'Controlling'
        : state === 'review'
          ? 'Review'
          : 'AirDive';
  if (text) statusText.textContent = text;
  if (spoken) speakText(spoken);
  syncBarHeight();
}

function submitCommand(text) {
  const clean = String(text || '').trim();
  if (!clean) return;
  cmdInput.value = '';
  window.airdive.runPrompt(clean, currentMode);
}

cmdForm.addEventListener('submit', (e) => {
  e.preventDefault();
  submitCommand(cmdInput.value);
});

stopBtn.addEventListener('click', () => {
  window.airdive.stopAgent('Stopped via bar Stop button.');
});

clearBtn.addEventListener('click', () => {
  window.airdive.clearAnnotations();
  updateStatus({ state: 'idle', text: 'Cleared all on-screen annotations.', tone: 'neutral' });
});

settingsBtn.addEventListener('click', () => {
  window.airdive.openSettings('engine');
});

modeButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.mode;
    setModeUI(mode);
    window.airdive.saveConfig({ mode });
  });
});

approveBtn.addEventListener('click', () => {
  reviewCard.classList.add('hidden');
  window.airdive.resolveReview(true);
  syncBarHeight();
});

denyBtn.addEventListener('click', () => {
  reviewCard.classList.add('hidden');
  window.airdive.resolveReview(false);
  syncBarHeight();
});

function toggleVoice() {
  if (isListening) {
    recognition?.stop();
    isListening = false;
    micBtn.classList.remove('is-live');
    pillEl.classList.remove('is-listening');
    return;
  }

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    updateStatus({
      state: 'idle',
      text: 'Voice recognition is unavailable in this Electron build—type directly in the bar.',
      tone: 'amber',
    });
    return;
  }

  recognition = new SpeechRec();
  recognition.lang = 'en-US';
  recognition.interimResults = true;
  recognition.continuous = false;

  recognition.onstart = () => {
    isListening = true;
    micBtn.classList.add('is-live');
    pillEl.classList.add('is-listening');
    updateStatus({ state: 'idle', text: 'Listening… speak your command naturally.', tone: 'info' });
  };

  recognition.onresult = (event) => {
    let transcript = '';
    let isFinal = false;
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      transcript += event.results[i][0].transcript;
      if (event.results[i].isFinal) isFinal = true;
    }
    cmdInput.value = transcript;
    if (isFinal && transcript.trim()) {
      submitCommand(transcript.trim());
    }
  };

  recognition.onerror = (ev) => {
    isListening = false;
    micBtn.classList.remove('is-live');
    pillEl.classList.remove('is-listening');
    if (ev.error !== 'aborted' && ev.error !== 'no-speech') {
      updateStatus({ state: 'idle', text: `Voice error: ${ev.error}. You can type anytime.`, tone: 'amber' });
    }
  };

  recognition.onend = () => {
    isListening = false;
    micBtn.classList.remove('is-live');
    pillEl.classList.remove('is-listening');
  };

  try {
    recognition.start();
  } catch {
    isListening = false;
  }
}

micBtn.addEventListener('click', toggleVoice);

window.addEventListener('keydown', (e) => {
  if (e.altKey && e.key.toLowerCase() === 'd') {
    e.preventDefault();
    toggleVoice();
    return;
  }
  if (e.key === 'Escape') {
    const now = Date.now();
    if (isBusy && now - lastEscTs <= 1000) {
      lastEscTs = 0;
      window.airdive.stopAgent('Halted immediately via Esc ×2.');
    } else if (!isBusy && !cmdInput.value) {
      window.airdive.hideBar();
    } else {
      lastEscTs = now;
    }
  }
});

// IPC subscriptions
window.airdive.onStatus(updateStatus);

window.airdive.onReviewRequest((payload) => {
  if (!payload) {
    reviewCard.classList.add('hidden');
    syncBarHeight();
    return;
  }
  reviewTitle.textContent = payload.title || 'Confirm sensitive action';
  reviewReason.textContent = payload.reason || '';
  reviewCard.classList.remove('hidden');
  syncBarHeight();
});

window.airdive.onConfigUpdate((cfg) => {
  if (cfg?.mode) setModeUI(cfg.mode);
});

window.airdive.onFocusInput(() => {
  cmdInput.focus();
  cmdInput.select();
});

// Initial load
window.airdive.getConfig().then((cfg) => {
  if (cfg?.mode) setModeUI(cfg.mode);
  syncBarHeight();
});
