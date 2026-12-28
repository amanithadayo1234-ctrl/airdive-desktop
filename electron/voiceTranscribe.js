const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { GoogleGenAI } = require('@google/genai');

async function transcribeWithGemini(apiKey, wavBase64) {
  // Primary: dedicated Gemini Transcribe 1 (v1beta)
  try {
    const aiBeta = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });
    const interaction = await aiBeta.interactions.create({
      model: 'gemini-transcribe-1',
      store: false,
      input: [
        {
          type: 'audio',
          data: wavBase64,
          mime_type: 'audio/wav',
        },
      ],
      generation_config: {
        transcription_config: {
          mode: 'smart',
        },
      },
    });
    const text = String(interaction.output_text || '').trim();
    if (text) return { text, engine: 'gemini-transcribe-1' };
  } catch {
    // Fall through to Gemini Helium inline audio understanding
  }

  const ai = new GoogleGenAI({ apiKey });
  const fallback = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    input: [
      {
        type: 'text',
        text: 'Transcribe this spoken desktop command accurately. Return ONLY the spoken words with normal punctuation and no extra commentary or quotes. If no speech is heard, return an empty string.',
      },
      {
        type: 'audio',
        data: wavBase64,
        mime_type: 'audio/wav',
      },
    ],
  });
  return {
    text: String(fallback.output_text || '').trim(),
    engine: 'gemini-helium',
  };
}

async function transcribeWithOpenAI(apiKey, wavBase64) {
  const wavBuf = Buffer.from(wavBase64, 'base64');

  for (const model of ['gpt-4o-mini-transcribe', 'whisper-1']) {
    const form = new FormData();
    form.append('file', new Blob([wavBuf], { type: 'audio/wav' }), 'command.wav');
    form.append('model', model);

    const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      return { text: String(data.text || '').trim(), engine: model };
    }
    if (model === 'whisper-1') {
      throw new Error(data?.error?.message || `OpenAI transcription failed (HTTP ${res.status})`);
    }
  }
  return { text: '', engine: 'openai' };
}

async function transcribeOfflineWindows(wavBase64, controller) {
  if (!controller || !controller.isWindows()) {
    throw new Error('Offline Windows speech recognition is only available on Windows.');
  }
  const tmpFile = path.join(
    os.tmpdir(),
    `airdive-voice-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.wav`
  );
  fs.writeFileSync(tmpFile, Buffer.from(wavBase64, 'base64'));
  try {
    const res = await controller.transcribeWav(tmpFile);
    if (!res || res.ok === false) {
      throw new Error(res?.error || 'Windows Speech Recognition engine failed.');
    }
    return { text: String(res.text || '').trim(), engine: 'windows-speech' };
  } finally {
    try {
      fs.unlinkSync(tmpFile);
    } catch {
      // ignore temp cleanup errors
    }
  }
}

async function transcribeAudio({ wavBase64, config = {}, controller }) {
  const clean = String(wavBase64 || '').replace(/^data:audio\/[a-zA-Z0-9.+-]+;base64,/, '').trim();
  if (!clean || clean.length < 64) {
    throw new Error('Recording was too short—hold or speak a little longer.');
  }

  const provider = config.provider || 'gemini';
  const geminiKey = String(config.geminiApiKey || '').trim();
  const openaiKey = String(config.openaiApiKey || '').trim();

  if (provider === 'gemini' && geminiKey) {
    return transcribeWithGemini(geminiKey, clean);
  }
  if (provider === 'openai' && openaiKey) {
    return transcribeWithOpenAI(openaiKey, clean);
  }
  // If another provider is selected (e.g. Ollama) and a cloud key is also saved, still prefer offline first
  try {
    return await transcribeOfflineWindows(clean, controller);
  } catch (offlineErr) {
    if (geminiKey) return transcribeWithGemini(geminiKey, clean);
    if (openaiKey) return transcribeWithOpenAI(openaiKey, clean);
    throw new Error(
      `Offline Windows speech could not run (${offlineErr.message}). Add a Gemini or OpenAI API key in Settings (gear icon) for instant AI voice recognition.`
    );
  }
}

module.exports = { transcribeAudio };
