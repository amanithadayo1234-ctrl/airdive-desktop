const { parseDirectLocalCommand, planNextTurn } = require('./aiProviders');

const ACTION_SPEED_MS = {
  deliberate: { moveMs: 620, charDelayMs: 28, pauseMs: 420 },
  balanced: { moveMs: 280, charDelayMs: 12, pauseMs: 220 },
  fast: { moveMs: 110, charDelayMs: 4, pauseMs: 100 },
};

const SENSITIVE_PATTERNS = [
  /\b(send email|send message|submit order|place order|confirm payment|checkout|wire transfer)\b/i,
  /\b(permanently delete|empty recycle|format drive|rm -rf|del \/f|uninstall|shutdown|restart pc)\b/i,
];

function isSensitiveStep(step) {
  if (!step) return false;
  if (step.sensitive === true) return true;
  const combined = `${step.label || ''} ${step.target || ''} ${step.text || ''}`;
  return SENSITIVE_PATTERNS.some((rx) => rx.test(combined));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class AgentLoop {
  constructor({
    controller,
    captureScreen,
    getConfig,
    emitStatus,
    emitAnnotations,
    emitBorder,
    requestReview,
    addHistory,
  }) {
    this.controller = controller;
    this.captureScreen = captureScreen;
    this.getConfig = getConfig;
    this.emitStatus = emitStatus;
    this.emitAnnotations = emitAnnotations;
    this.emitBorder = emitBorder;
    this.requestReview = requestReview;
    this.addHistory = addHistory;

    this.runToken = 0;
    this.running = false;
    this.annotations = [];
  }

  clearAnnotations() {
    this.annotations = [];
    this.emitAnnotations(this.annotations);
  }

  dismissAnnotation(id) {
    this.annotations = this.annotations.filter((a) => a.id !== id);
    this.emitAnnotations(this.annotations);
  }

  pushAnnotation(item) {
    this.annotations = [
      ...this.annotations.slice(-15),
      { id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, ...item },
    ];
    this.emitAnnotations(this.annotations);
  }

  stop(reason = 'Stopped by user.') {
    this.runToken += 1;
    this.running = false;
    this.emitBorder(false);
    this.emitStatus({ state: 'idle', text: reason, tone: 'amber' });
    this.addHistory('stop', reason);
  }

  async run(prompt, modeOverride) {
    const cleanPrompt = String(prompt || '').trim();
    if (!cleanPrompt) return;

    const token = ++this.runToken;
    this.running = true;
    const config = {
      ...this.getConfig(),
      ...(modeOverride ? { mode: modeOverride } : {}),
    };
    const timing = ACTION_SPEED_MS[config.actionSpeed] || ACTION_SPEED_MS.balanced;

    this.addHistory('user', cleanPrompt);
    this.emitStatus({ state: 'thinking', text: 'Reading screen…', tone: 'info' });
    if (config.mode !== 'guide') {
      this.emitBorder(true);
    }

    try {
      // 1. Check zero-latency direct local Windows commands first (works without any API key)
      const directPlan = parseDirectLocalCommand(cleanPrompt, config.mode);
      if (directPlan) {
        this.emitStatus({
          state: 'acting',
          text: directPlan.replyText,
          spoken: config.ttsEnabled ? directPlan.spokenSummary : '',
          tone: 'neutral',
        });
        await this.executeSteps(directPlan.steps, config, timing, token);
        if (this.runToken === token) {
          this.running = false;
          this.emitBorder(false);
          this.emitStatus({ state: 'idle', text: directPlan.replyText, tone: 'neutral' });
        }
        return;
      }

      // 2. Full Skydive closed-loop: capture -> plan -> safeguard -> act -> re-capture
      const stepHistory = [];
      const maxTurns = Math.min(25, Math.max(1, Number(config.maxSteps) || 14));

      for (let turn = 0; turn < maxTurns; turn += 1) {
        if (this.runToken !== token) return;

        this.emitStatus({
          state: 'thinking',
          text: turn === 0 ? 'Watching your screen…' : `Checking screen (step ${turn + 1})…`,
          tone: 'info',
        });

        const [screenshotBase64, info] = await Promise.all([
          this.captureScreen(config.privacyMasks || []),
          this.controller.getInfo().catch(() => ({ width: 1920, height: 1080, foregroundTitle: '' })),
        ]);
        if (this.runToken !== token) return;

        const plan = await planNextTurn({
          config,
          goal: cleanPrompt,
          screenshotBase64,
          screenSize: { width: info.width || 1920, height: info.height || 1080 },
          foregroundTitle: info.foregroundTitle || '',
          stepHistory,
          turnIndex: turn,
        });
        if (this.runToken !== token) return;

        if (plan.replyText) {
          this.addHistory('agent', plan.replyText);
          this.emitStatus({
            state: 'acting',
            text: plan.replyText,
            spoken: plan.done && config.ttsEnabled ? plan.spokenSummary : '',
            tone: 'neutral',
          });
        }

        const steps = Array.isArray(plan.steps) ? plan.steps : [];
        const execResult = await this.executeSteps(steps, config, timing, token, stepHistory);
        if (this.runToken !== token) return;

        if (execResult.interrupted) {
          this.running = false;
          this.emitBorder(false);
          const msg = 'Paused — your mouse movement took control.';
          this.emitStatus({ state: 'idle', text: msg, tone: 'amber' });
          this.addHistory('takeover', msg);
          return;
        }

        if (execResult.denied) {
          this.running = false;
          this.emitBorder(false);
          const msg = 'Stopped — safeguard action was denied.';
          this.emitStatus({ state: 'idle', text: msg, tone: 'amber' });
          this.addHistory('safeguard', msg);
          return;
        }

        if (plan.done || config.mode === 'guide' || steps.length === 0) {
          this.running = false;
          this.emitBorder(false);
          this.emitStatus({
            state: 'idle',
            text: plan.replyText || 'Done.',
            spoken: config.ttsEnabled ? plan.spokenSummary : '',
            tone: 'neutral',
          });
          return;
        }

        await sleep(340);
      }

      if (this.runToken === token) {
        this.running = false;
        this.emitBorder(false);
        this.emitStatus({
          state: 'idle',
          text: `Paused after ${maxTurns} steps. Tell me if you want me to keep going.`,
          tone: 'amber',
        });
      }
    } catch (err) {
      if (this.runToken !== token) return;
      this.running = false;
      this.emitBorder(false);
      const message = err instanceof Error ? err.message : String(err);
      this.emitStatus({ state: 'idle', text: message, tone: 'amber' });
      this.addHistory('error', message);
    }
  }

  async executeSteps(steps, config, timing, token, stepHistory = []) {
    for (const step of steps) {
      if (this.runToken !== token) return { aborted: true };
      const label = step.label || step.type;

      // Visual annotation steps (allowed in both Guide and Act modes)
      if (step.type === 'clear_marks') {
        this.clearAnnotations();
        this.addHistory('overlay', 'Cleared screen marks');
        stepHistory.push('Cleared screen marks');
        continue;
      }

      if (step.type === 'annotate_circle') {
        this.pushAnnotation({
          type: 'circle',
          x: Number(step.x) || 500,
          y: Number(step.y) || 500,
          radius: Number(step.radius) || 44,
          color: step.color || 'sky',
          label: step.label || 'Look here',
        });
        this.addHistory('overlay', `Circled "${step.label || 'target'}"`);
        stepHistory.push(`Circled ${step.label || 'target'}`);
        await sleep(160);
        continue;
      }

      if (step.type === 'annotate_arrow') {
        this.pushAnnotation({
          type: 'arrow',
          x: Number(step.x) || 350,
          y: Number(step.y) || 350,
          toX: Number(step.toX) || 500,
          toY: Number(step.toY) || 500,
          color: step.color || 'sky',
          label: step.label || '',
        });
        this.addHistory('overlay', `Pointed to "${step.label || 'target'}"`);
        stepHistory.push(`Pointed arrow to ${step.label || 'target'}`);
        await sleep(160);
        continue;
      }

      if (step.type === 'sticky_note') {
        this.pushAnnotation({
          type: 'note',
          x: Number(step.x) || 640,
          y: Number(step.y) || 240,
          color: step.color || 'sky',
          text: step.text || step.label || 'Note',
        });
        this.addHistory('overlay', `Added note: ${(step.text || '').slice(0, 60)}`);
        stepHistory.push(`Added note`);
        await sleep(160);
        continue;
      }

      if (step.type === 'wait') {
        const ms = Math.min(4000, Math.max(100, Number(step.ms) || 500));
        await sleep(ms);
        continue;
      }

      // Guide-only protection: convert accidental control steps into visual callouts
      if (config.mode === 'guide') {
        this.pushAnnotation({
          type: 'circle',
          x: Number(step.x) || 500,
          y: Number(step.y) || 500,
          radius: 44,
          color: step.color || 'sky',
          label: label,
        });
        continue;
      }

      // Safeguard Confirmation before sensitive actions
      if (config.confirmSensitiveActions !== false && isSensitiveStep(step)) {
        if (step.x && step.y) {
          this.pushAnnotation({
            type: 'circle',
            x: Number(step.x),
            y: Number(step.y),
            radius: 48,
            color: 'amber',
            label: `Confirm: ${label}`,
          });
        }
        this.emitStatus({
          state: 'review',
          text: `Paused for review: ${label}`,
          tone: 'amber',
        });
        this.addHistory('safeguard', `Waiting approval: ${label}`);
        const approved = await this.requestReview({
          title: label,
          reason:
            'AirDive detected a potentially sensitive or irreversible action. Confirm before continuing.',
        });
        if (this.runToken !== token) return { aborted: true };
        if (!approved) {
          return { denied: true };
        }
        this.addHistory('safeguard', `Approved: ${label}`);
        this.emitStatus({ state: 'acting', text: `Executing: ${label}`, tone: 'neutral' });
      }

      // Real Windows OS Actions
      const detect = config.detectMouseTakeover !== false;
      let res = { ok: true };

      if (step.type === 'open_app') {
        res = await this.controller.openApp(step.target);
        this.addHistory('action', `Opened ${step.target}`);
        stepHistory.push(`Opened app/target: ${step.target}`);
        await sleep(Math.max(timing.pauseMs, 550));
      } else if (step.type === 'click') {
        res = await this.controller.click({
          x: Number(step.x) || 500,
          y: Number(step.y) || 500,
          button: step.button || 'left',
          clicks: Number(step.clicks) || 1,
          durationMs: timing.moveMs,
          detectTakeover: detect,
        });
        this.addHistory('action', `${label} (${Math.round(step.x)}, ${Math.round(step.y)})`);
        stepHistory.push(`Clicked ${label} at (${Math.round(step.x)}, ${Math.round(step.y)})`);
        await sleep(timing.pauseMs);
      } else if (step.type === 'drag') {
        res = await this.controller.drag({
          x: Number(step.x) || 500,
          y: Number(step.y) || 500,
          toX: Number(step.toX) || 500,
          toY: Number(step.toY) || 500,
          durationMs: timing.moveMs + 140,
          detectTakeover: detect,
        });
        this.addHistory('action', `Dragged: ${label}`);
        stepHistory.push(`Dragged ${label}`);
        await sleep(timing.pauseMs);
      } else if (step.type === 'scroll') {
        res = await this.controller.scroll({
          x: Number(step.x) || 500,
          y: Number(step.y) || 500,
          deltaY: Number(step.deltaY) || -3,
          deltaX: Number(step.deltaX) || 0,
          durationMs: Math.round(timing.moveMs * 0.7),
          detectTakeover: detect,
        });
        this.addHistory('action', `Scrolled ${step.deltaY < 0 ? 'down' : 'up'}`);
        stepHistory.push(`Scrolled (${step.deltaY})`);
        await sleep(timing.pauseMs);
      } else if (step.type === 'type') {
        res = await this.controller.typeText(step.text || '', timing.charDelayMs);
        this.addHistory('action', `Typed "${String(step.text || '').slice(0, 48)}"`);
        stepHistory.push(`Typed text (${String(step.text || '').length} chars)`);
        await sleep(timing.pauseMs);
      } else if (step.type === 'hotkey') {
        const keys = Array.isArray(step.keys) ? step.keys : [];
        res = await this.controller.pressHotkey(keys);
        this.addHistory('action', `Pressed ${keys.join(' + ')}`);
        stepHistory.push(`Pressed hotkey ${keys.join('+')}`);
        await sleep(timing.pauseMs);
      }

      if (res && res.interrupted) {
        return { interrupted: true };
      }
      if (res && res.ok === false && res.error) {
        throw new Error(res.error);
      }
    }
    return { ok: true };
  }
}

module.exports = { AgentLoop, isSensitiveStep, ACTION_SPEED_MS };
