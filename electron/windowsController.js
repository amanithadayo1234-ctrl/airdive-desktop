const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

function getWorkerScriptPath() {
  const unpacked = path.join(__dirname, 'win-input-worker.ps1').replace('app.asar', 'app.asar.unpacked');
  if (fs.existsSync(unpacked)) return unpacked;
  return path.join(__dirname, 'win-input-worker.ps1');
}

class WindowsController {
  constructor() {
    this.proc = null;
    this.ready = false;
    this.screenSize = { width: 1920, height: 1080 };
    this.pending = new Map();
    this.seq = 0;
    this.buffer = '';
    this.startPromise = null;
  }

  isWindows() {
    return process.platform === 'win32';
  }

  async ensureStarted() {
    if (!this.isWindows()) {
      return {
        ready: false,
        simulated: true,
        width: 1920,
        height: 1080,
        note: 'Non-Windows host detected — OS input commands will dry-run safely.',
      };
    }
    if (this.ready && this.proc && !this.proc.killed) {
      return { ready: true, ...this.screenSize };
    }
    if (this.startPromise) return this.startPromise;

    this.startPromise = new Promise((resolve, reject) => {
      const scriptPath = getWorkerScriptPath();
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NoLogo', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
        {
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        }
      );

      this.proc = child;
      this.buffer = '';
      let stderrText = '';

      const onStartupTimeout = setTimeout(() => {
        if (!this.ready) {
          this.startPromise = null;
          reject(new Error(`Windows input worker timed out starting. ${stderrText}`.trim()));
        }
      }, 15000);

      child.stdout.on('data', (chunk) => {
        this.buffer += chunk.toString('utf8');
        let idx;
        while ((idx = this.buffer.indexOf('\n')) >= 0) {
          const line = this.buffer.slice(0, idx).trim();
          this.buffer = this.buffer.slice(idx + 1);
          if (!line) continue;
          let msg;
          try {
            msg = JSON.parse(line);
          } catch {
            continue;
          }
          if (msg.ready) {
            clearTimeout(onStartupTimeout);
            this.ready = true;
            this.screenSize = {
              width: Number(msg.width) || 1920,
              height: Number(msg.height) || 1080,
            };
            this.startPromise = null;
            resolve({ ready: true, ...this.screenSize });
            continue;
          }
          if (msg.id && this.pending.has(msg.id)) {
            const { resolve: res } = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            res(msg);
          }
        }
      });

      child.stderr.on('data', (chunk) => {
        stderrText += chunk.toString('utf8');
      });

      child.on('exit', (code) => {
        clearTimeout(onStartupTimeout);
        this.ready = false;
        this.proc = null;
        this.startPromise = null;
        for (const [, entry] of this.pending) {
          entry.reject(new Error(`Windows input worker exited (code ${code}).`));
        }
        this.pending.clear();
      });

      child.on('error', (err) => {
        clearTimeout(onStartupTimeout);
        this.ready = false;
        this.proc = null;
        this.startPromise = null;
        reject(err);
      });
    });

    return this.startPromise;
  }

  async send(payload, timeoutMs = 12000) {
    if (!this.isWindows()) {
      return { ok: true, simulated: true, action: payload.action };
    }
    await this.ensureStarted();
    const id = `cmd_${++this.seq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timed out waiting for Windows action: ${payload.action}`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });

      const line = JSON.stringify({ id, ...payload }) + '\n';
      this.proc.stdin.write(line, 'utf8');
    });
  }

  async getInfo() {
    if (!this.isWindows()) {
      return { ok: true, width: 1920, height: 1080, foregroundTitle: 'Simulated Desktop' };
    }
    return this.send({ action: 'info' });
  }

  async move(x, y, durationMs = 280, detectTakeover = true) {
    return this.send({ action: 'move', x, y, durationMs, detectTakeover });
  }

  async click({ x, y, button = 'left', clicks = 1, durationMs = 280, detectTakeover = true }) {
    return this.send({ action: 'click', x, y, button, clicks, durationMs, detectTakeover });
  }

  async drag({ x, y, toX, toY, durationMs = 380, detectTakeover = true }) {
    return this.send({ action: 'drag', x, y, toX, toY, durationMs, detectTakeover });
  }

  async scroll({ x, y, deltaY = -3, deltaX = 0, durationMs = 200, detectTakeover = true }) {
    return this.send({ action: 'scroll', x, y, deltaY, deltaX, durationMs, detectTakeover });
  }

  async typeText(text, charDelayMs = 12) {
    return this.send({ action: 'type', text: String(text || ''), charDelayMs }, 25000);
  }

  async pressHotkey(keys) {
    const arr = Array.isArray(keys) ? keys : String(keys || '').split('+');
    return this.send({ action: 'hotkey', keys: arr.map((k) => k.trim()).filter(Boolean) });
  }

  async openApp(target) {
    return this.send({ action: 'open_app', target: String(target || '').trim() });
  }

  async transcribeWav(filePath) {
    return this.send({ action: 'transcribe_wav', path: String(filePath || '') }, 20000);
  }

  stop() {
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.stdin.write(JSON.stringify({ id: 'quit', action: 'quit' }) + '\n');
      } catch {
        // ignore
      }
      setTimeout(() => {
        if (this.proc && !this.proc.killed) {
          this.proc.kill();
        }
      }, 250);
    }
  }
}

module.exports = { WindowsController };
