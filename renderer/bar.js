const rootEl = document.getElementById('root');
const pillEl = document.getElementById('pill');
const cmdForm = document.getElementById('cmdForm');
const cmdInput = document.getElementById('cmdInput');
const micBtn = document.getElementById('micBtn');
const sendBtn = document.getElementById('sendBtn');
const stopBtn = document.getElementById('stopBtn');
const clearBtn = document.getElementById('clearBtn');
const settingsBtn = document.getElementById('settingsBtn');
const hideBtn = document.getElementById('hideBtn');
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
let isTranscribing = false;
let activeRecorder = null;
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
    // ignore speech synthesis errors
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
          : state === 'listening'
            ? 'Listening'
            : state === 'transcribing'
              ? 'Voice'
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

hideBtn.addEventListener('click', () => {
  window.airdive.hideBar();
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

// ── Native 16 kHz Mono PCM WAV Microphone Recorder (works 100% inside Electron) ──

function downsampleTo16k(float32Buffers, inputRate) {
  let totalLen = 0;
  for (const buf of float32Buffers) totalLen += buf.length;
  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const buf of float32Buffers) {
    merged.set(buf, offset);
    offset += buf.length;
  }

  const targetRate = 16000;
  if (inputRate === targetRate) return merged;
  const ratio = inputRate / targetRate;
  const outLen = Math.max(1, Math.floor(merged.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(merged.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j += 1) {
      sum += merged[j];
      count += 1;
    }
    out[i] = count > 0 ? sum / count : merged[start] || 0;
  }
  return out;
}

function encodeWavBase64(samples, sampleRate = 16000) {
  const numBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + numBytes);
  const view = new DataView(buffer);

  const writeStr = (pos, str) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(pos + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, 'data');
  view.setUint32(40, numBytes, true);

  let idx = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(idx, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    idx += 2;
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function stopAndTranscribe() {
  if (!activeRecorder) return;
  const rec = activeRecorder;
  activeRecorder = null;
  isListening = false;
  micBtn.classList.remove('is-live');
  pillEl.classList.remove('is-listening');

  clearTimeout(rec.maxTimer);
  try {
    rec.processor.disconnect();
    rec.source.disconnect();
    rec.stream.getTracks().forEach((t) => t.stop());
    await rec.audioCtx.close();
  } catch {
    // ignore cleanup errors
  }

  if (rec.chunks.length === 0) {
    updateStatus({ state: 'idle', text: 'No audio captured—check your Windows microphone.', tone: 'amber' });
    return;
  }

  isTranscribing = true;
  micBtn.classList.add('is-processing');
  updateStatus({ state: 'transcribing', text: 'Transcribing your voice command…', tone: 'info' });

  try {
    const pcm16k = downsampleTo16k(rec.chunks, rec.sampleRate);
    const wavBase64 = encodeWavBase64(pcm16k, 16000);
    const result = await window.airdive.transcribeVoice(wavBase64);
    if (result && result.ok === false) {
      updateStatus({
        state: 'idle',
        text: result.error || 'Voice transcription failed.',
        tone: 'amber',
      });
      return;
    }
    const spoken = String(result?.text || '').trim();
    if (!spoken) {
      updateStatus({
        state: 'idle',
        text: 'Did not catch any words—click the mic and speak clearly, or type your command.',
        tone: 'amber',
      });
      return;
    }
    cmdInput.value = spoken;
    submitCommand(spoken);
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    updateStatus({
      state: 'idle',
      text: rawMsg.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, ''),
      tone: 'amber',
    });
  } finally {
    isTranscribing = false;
    micBtn.classList.remove('is-processing');
  }
}

async function startVoiceCapture() {
  if (isTranscribing) return;
  try {
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }
    const source = audioCtx.createMediaStreamSource(stream);
    const processor = audioCtx.createScriptProcessor(4096, 1, 1);

    const silentGain = audioCtx.createGain();
    silentGain.gain.value = 0;

    const chunks = [];
    let speechDetected = false;
    let lastSpeechAt = Date.now();
    const startedAt = Date.now();

    const rec = {
      stream,
      audioCtx,
      source,
      processor,
      silentGain,
      sampleRate: audioCtx.sampleRate,
      chunks,
      maxTimer: setTimeout(() => {
        if (activeRecorder === rec) void stopAndTranscribe();
      }, 18000),
    };
    activeRecorder = rec;

    processor.onaudioprocess = (ev) => {
      if (activeRecorder !== rec) return;
      const input = ev.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(input));

      // Compute RMS volume for silence auto-stop (VAD)
      let sumSq = 0;
      for (let i = 0; i < input.length; i += 1) sumSq += input[i] * input[i];
      const rms = Math.sqrt(sumSq / input.length);
      const now = Date.now();

      if (rms > 0.01) {
        speechDetected = true;
        lastSpeechAt = now;
      } else if (speechDetected && now - lastSpeechAt > 1400 && now - startedAt > 1100) {
        void stopAndTranscribe();
      }
    };

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(audioCtx.destination);

    isListening = true;
    micBtn.classList.add('is-live');
    pillEl.classList.add('is-listening');
    updateStatus({
      state: 'listening',
      text: 'Listening (v1.0.3)… speak now, then pause or click mic to send.',
      tone: 'info',
    });
  } catch (err) {
    isListening = false;
    micBtn.classList.remove('is-live');
    pillEl.classList.remove('is-listening');
    const detail = err instanceof Error ? err.message : String(err);
    updateStatus({
      state: 'idle',
      text: `Microphone access failed (${detail}). Open Windows Settings → Privacy → Microphone and enable desktop apps.`,
      tone: 'amber',
    });
  }
}

function toggleVoice() {
  if (isListening) {
    void stopAndTranscribe();
  } else {
    void startVoiceCapture();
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
    if (isListening) {
      void stopAndTranscribe();
      return;
    }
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
