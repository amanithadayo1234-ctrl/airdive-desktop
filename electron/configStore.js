const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_CONFIG = {
  provider: 'gemini', // 'gemini' | 'openai' | 'ollama'
  geminiApiKey: '',
  openaiApiKey: '',
  ollamaUrl: 'http://localhost:11434',
  ollamaModel: 'llama3.2-vision',
  mode: 'auto', // 'guide' | 'auto' | 'act'
  modelSpeed: 'default', // 'default' | 'fastest'
  actionSpeed: 'balanced', // 'deliberate' | 'balanced' | 'fast'
  maxSteps: 14,
  ttsEnabled: true,
  detectMouseTakeover: true,
  confirmSensitiveActions: true,
  customInstructions: [
    {
      id: 'default-safeguard',
      title: 'Pause before external sends or deletes',
      body: 'Always ask before sending emails, submitting payments, or permanently deleting files.',
      category: 'safeguard',
      enabled: true,
    },
  ],
  privacyMasks: [],
};

class ConfigStore {
  constructor(userDataDir) {
    this.filePath = path.join(userDataDir, 'airdive-config.json');
    this.data = this.load();
  }

  load() {
    try {
      if (!fs.existsSync(this.filePath)) {
        return structuredClone(DEFAULT_CONFIG);
      }
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        ...structuredClone(DEFAULT_CONFIG),
        ...parsed,
        customInstructions: Array.isArray(parsed.customInstructions)
          ? parsed.customInstructions
          : structuredClone(DEFAULT_CONFIG.customInstructions),
        privacyMasks: Array.isArray(parsed.privacyMasks) ? parsed.privacyMasks : [],
      };
    } catch {
      return structuredClone(DEFAULT_CONFIG);
    }
  }

  save(patch = {}) {
    this.data = {
      ...this.data,
      ...patch,
    };
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), 'utf8');
    return this.get();
  }

  get() {
    return structuredClone(this.data);
  }
}

module.exports = { ConfigStore, DEFAULT_CONFIG };
