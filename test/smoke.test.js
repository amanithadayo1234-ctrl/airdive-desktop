const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const { parseDirectLocalCommand, extractJsonObject } = require('../electron/aiProviders');
const { isSensitiveStep } = require('../electron/agentLoop');
const { ConfigStore } = require('../electron/configStore');
const { transcribeAudio } = require('../electron/voiceTranscribe');

test('transcribeAudio rejects empty or tiny audio recordings cleanly', async () => {
  await assert.rejects(() => transcribeAudio({ wavBase64: '', config: {} }), /too short/i);
});

test('parseDirectLocalCommand handles zero-key Windows launch commands', () => {
  const chrome = parseDirectLocalCommand('open chrome', 'auto');
  assert.equal(chrome.done, true);
  assert.equal(chrome.steps[0].type, 'open_app');
  assert.equal(chrome.steps[0].target, 'chrome');

  const site = parseDirectLocalCommand('open youtube.com', 'act');
  assert.equal(site.steps[0].type, 'open_app');
  assert.equal(site.steps[0].target, 'https://youtube.com');

  // Multi-step prompt should defer to full AI vision loop
  const compound = parseDirectLocalCommand('open chrome and search for weather', 'act');
  assert.equal(compound, null);
});

test('parseDirectLocalCommand handles notes, clear, type, and hotkeys', () => {
  const note = parseDirectLocalCommand('note Check Q4 budget');
  assert.equal(note.steps[0].type, 'sticky_note');
  assert.equal(note.steps[0].text, 'Check Q4 budget');

  const clear = parseDirectLocalCommand('clear marks');
  assert.equal(clear.steps[0].type, 'clear_marks');

  const hk = parseDirectLocalCommand('press ctrl+shift+t');
  assert.equal(hk.steps[0].type, 'hotkey');
  assert.deepEqual(hk.steps[0].keys, ['ctrl', 'shift', 't']);
});

test('isSensitiveStep catches destructive and external send actions', () => {
  assert.equal(isSensitiveStep({ type: 'click', label: 'Send email to client', sensitive: false }), true);
  assert.equal(isSensitiveStep({ type: 'click', label: 'Permanently delete backup.zip' }), true);
  assert.equal(isSensitiveStep({ type: 'click', label: 'Confirm payment' }), true);
  assert.equal(isSensitiveStep({ type: 'click', label: 'Open Settings', sensitive: false }), false);
  assert.equal(isSensitiveStep({ type: 'click', label: 'Any action', sensitive: true }), true);
});

test('extractJsonObject parses plain and markdown-wrapped JSON', () => {
  const parsed = extractJsonObject('```json\n{"done":true,"steps":[]}\n```');
  assert.equal(parsed.done, true);
  assert.deepEqual(parsed.steps, []);
});

test('ConfigStore persists and reloads desktop settings cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'airdive-test-'));
  const store = new ConfigStore(tmpDir);
  assert.equal(store.get().provider, 'gemini');

  store.save({ provider: 'ollama', ollamaModel: 'qwen2.5vl', actionSpeed: 'deliberate' });
  const reloaded = new ConfigStore(tmpDir).get();
  assert.equal(reloaded.provider, 'ollama');
  assert.equal(reloaded.ollamaModel, 'qwen2.5vl');
  assert.equal(reloaded.actionSpeed, 'deliberate');
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
