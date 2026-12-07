(() => {
  'use strict';

  /* ==========================================================================
     Constants & Configuration
     ========================================================================== */
  const MODES = {
    9:  { size: 3, label: '3×3', staggerMs: 14 },
    16: { size: 4, label: '4×4', staggerMs: 12 },
    25: { size: 5, label: '5×5', staggerMs: 10 },
    36: { size: 6, label: '6×6', staggerMs: 8  },
  };

  const MODE_ORDER = [9, 16, 25, 36];
  const STORAGE_KEY = 'schulte_apple_glass_v1';
  const MAX_HISTORY_ITEMS = 8;

  /* ==========================================================================
     Web Audio API Sound Synthesizer (Soft Apple-inspired Acoustic Feedback)
     ========================================================================== */
  class SoundEngine {
    constructor(initialMuted = false) {
      this.muted = initialMuted;
      this.ctx = null;
      this.unlocked = false;
    }

    unlock() {
      if (this.muted || this.unlocked) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      try {
        // Play an inaudible 1-sample buffer to unlock iOS Safari Web Audio reliably
        const buffer = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(ctx.destination);
        src.start(0);
        this.unlocked = true;
      } catch {
        // Ignore unlock errors
      }
    }

    ensureContext() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
    }

    playTone({ freq, endFreq = null, duration = 0.12, type = 'sine', gain = 0.12, delay = 0 }) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
      }

      amp.gain.setValueAtTime(0.0001, now);
      amp.gain.linearRampToValueAtTime(gain, now + 0.008);
      amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(amp);
      amp.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    uiTap() {
      this.playTone({ freq: 620, endFreq: 520, duration: 0.045, type: 'sine', gain: 0.055 });
    }

    countdownTick(step) {
      // Gentle warm glass pip for 3, 2, 1
      const freqMap = { 3: 523.25, 2: 587.33, 1: 659.25 };
      const freq = freqMap[step] || 523.25;
      this.playTone({ freq, duration: 0.14, type: 'sine', gain: 0.095 });
      this.playTone({ freq: freq * 2, duration: 0.09, type: 'sine', gain: 0.025 });
    }

    flipReveal() {
      const ctx = this.ensureContext();
      if (!ctx) return;

      // Subtle crisp airy shimmer + soft bright start cue
      this.playTone({ freq: 783.99, duration: 0.18, type: 'sine', gain: 0.085 });
      this.playTone({ freq: 1046.5, duration: 0.20, type: 'sine', gain: 0.055, delay: 0.03 });

      // Soft filtered noise burst for physical card-flip texture
      const bufferSize = Math.floor(ctx.sampleRate * 0.12);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
      }

      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400, ctx.currentTime);
      filter.Q.setValueAtTime(1.4, ctx.currentTime);

      const amp = ctx.createGain();
      amp.gain.setValueAtTime(0.0001, ctx.currentTime);
      amp.gain.linearRampToValueAtTime(0.035, ctx.currentTime + 0.02);
      amp.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.12);

      noise.connect(filter);
      filter.connect(amp);
      amp.connect(ctx.destination);

      noise.start(ctx.currentTime);
    }

    tapCorrect(current, total) {
      // Subtle crisp marimba-like tap, gently ascending in pitch across progress
      const ratio = total > 1 ? (current - 1) / (total - 1) : 0;
      const baseFreq = 540 + ratio * 280;
      this.playTone({ freq: baseFreq, endFreq: baseFreq * 1.03, duration: 0.085, type: 'sine', gain: 0.085 });
      this.playTone({ freq: baseFreq * 2, duration: 0.05, type: 'triangle', gain: 0.022 });
    }

    tapWrong() {
      // Polite, muted low double-thump
      this.playTone({ freq: 195, endFreq: 145, duration: 0.09, type: 'triangle', gain: 0.11 });
      this.playTone({ freq: 160, endFreq: 120, duration: 0.11, type: 'sine', gain: 0.08, delay: 0.055 });
    }

    victory(isNewRecord) {
      // Warm Apple-style major-9th harmonic shimmer
      const notes = isNewRecord
        ? [523.25, 659.25, 783.99, 987.77, 1174.66]
        : [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        this.playTone({
          freq,
          duration: 0.36,
          type: 'sine',
          gain: 0.075,
          delay: idx * 0.065,
        });
      });
    }
  }

  /* ==========================================================================
     Local Storage Manager
     ========================================================================== */
  class StorageManager {
    constructor() {
      this.data = this.load();
    }

    getDefaultData() {
      return {
        theme: 'light',
        muted: false,
        mode: 25,
        records: {
          9:  { bestMs: null, history: [] },
          16: { bestMs: null, history: [] },
          25: { bestMs: null, history: [] },
          36: { bestMs: null, history: [] },
        },
      };
    }

    load() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return this.getDefaultData();
        const parsed = JSON.parse(raw);
        const def = this.getDefaultData();
        return {
          theme: parsed.theme === 'dark' ? 'dark' : 'light',
          muted: Boolean(parsed.muted),
          mode: MODES[parsed.mode] ? parsed.mode : 25,
          records: {
            9:  parsed.records?.[9]  || def.records[9],
            16: parsed.records?.[16] || def.records[16],
            25: parsed.records?.[25] || def.records[25],
            36: parsed.records?.[36] || def.records[36],
          },
        };
      } catch {
        return this.getDefaultData();
      }
    }

    save() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
      } catch {
        // Ignore storage quota / private mode errors gracefully
      }
    }

    getModeRecord(mode) {
      return this.data.records[mode];
    }

    addRun(mode, elapsedMs, mistakes) {
      const rec = this.data.records[mode];
      const isNewRecord = rec.bestMs === null || elapsedMs < rec.bestMs;
      if (isNewRecord) {
        rec.bestMs = elapsedMs;
      }

      rec.history.unshift({
        ms: elapsedMs,
        mistakes,
        ts: Date.now(),
        isPB: isNewRecord,
      });

      if (rec.history.length > MAX_HISTORY_ITEMS) {
        rec.history.length = MAX_HISTORY_ITEMS;
      }

      this.save();
      return { isNewRecord, bestMs: rec.bestMs };
    }

    clearModeHistory(mode) {
      this.data.records[mode] = { bestMs: null, history: [] };
      this.save();
    }
  }

  /* ==========================================================================
     Utilities
     ========================================================================== */
  function shuffleNumbers(total) {
    const arr = Array.from({ length: total }, (_, i) => i + 1);
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function formatSeconds(ms) {
    const totalSec = Math.max(0, ms) / 1000;
    return totalSec.toFixed(2).padStart(5, '0');
  }

  function formatCompactSeconds(ms) {
    if (ms === null || ms === undefined) return '--';
    return `${(ms / 1000).toFixed(2)}s`;
  }

  /* ==========================================================================
     Game Controller
     ========================================================================== */
  class SchulteGame {
    constructor() {
      this.storage = new StorageManager();
      this.sound = new SoundEngine(this.storage.data.muted);

      this.mode = this.storage.data.mode;
      this.state = 'idle'; // 'idle' | 'countdown' | 'playing' | 'finished'
      this.nextTarget = 1;
      this.mistakes = 0;

      this.startTime = 0;
      this.elapsedMs = 0;
      this.rafId = null;
      this.pendingTimers = [];

      this.cacheElements();
      this.applyTheme(this.storage.data.theme, false);
      this.applySoundUI();
      this.bindEvents();
      this.selectMode(this.mode, { silent: true, force: true });
    }

    cacheElements() {
      this.el = {
        html: document.documentElement,
        themeColorMeta: document.getElementById('themeColorMeta'),
        grid: document.getElementById('schulteGrid'),
        modeIndicator: document.getElementById('modeIndicator'),
        modeBtns: Array.from(document.querySelectorAll('.seg-btn')),
        soundToggle: document.getElementById('soundToggle'),
        themeToggle: document.getElementById('themeToggle'),

        idleOverlay: document.getElementById('idleOverlay'),
        centerStartBtn: document.getElementById('centerStartBtn'),
        hintMaxNum: document.getElementById('hintMaxNum'),

        countdownOverlay: document.getElementById('countdownOverlay'),
        countdownValue: document.getElementById('countdownValue'),

        statusPill: document.getElementById('statusPill'),
        statusText: document.getElementById('statusText'),
        timerDisplay: document.getElementById('timerDisplay'),
        bestDisplay: document.getElementById('bestDisplay'),
        mistakeDisplay: document.getElementById('mistakeDisplay'),
        primaryActionBtn: document.getElementById('primaryActionBtn'),

        historyModeLabel: document.getElementById('historyModeLabel'),
        historyList: document.getElementById('historyList'),
        clearHistoryBtn: document.getElementById('clearHistoryBtn'),

        resultModal: document.getElementById('resultModal'),
        newRecordBadge: document.getElementById('newRecordBadge'),
        resultModeTag: document.getElementById('resultModeTag'),
        resultTimeValue: document.getElementById('resultTimeValue'),
        resultAvgValue: document.getElementById('resultAvgValue'),
        resultMistakesValue: document.getElementById('resultMistakesValue'),
        resultBestValue: document.getElementById('resultBestValue'),
        modalCloseBtn: document.getElementById('modalCloseBtn'),
        modalPlayAgainBtn: document.getElementById('modalPlayAgainBtn'),
      };
    }

    bindEvents() {
      // Unlock Web Audio on first user touch/pointer gesture (required on iOS Safari)
      const unlockAudioOnce = () => {
        this.sound.unlock();
        window.removeEventListener('pointerdown', unlockAudioOnce);
        window.removeEventListener('touchstart', unlockAudioOnce);
      };
      window.addEventListener('pointerdown', unlockAudioOnce, { passive: true });
      window.addEventListener('touchstart', unlockAudioOnce, { passive: true });

      // Mode segmented control
      this.el.modeBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          const mode = Number(btn.dataset.mode);
          this.selectMode(mode);
        });
      });

      // Sound toggle
      this.el.soundToggle.addEventListener('click', () => {
        const nextMuted = !this.sound.muted;
        this.sound.setMuted(nextMuted);
        this.storage.data.muted = nextMuted;
        this.storage.save();
        this.applySoundUI();
        if (!nextMuted) this.sound.uiTap();
      });

      // Theme toggle
      this.el.themeToggle.addEventListener('click', () => {
        const nextTheme = this.storage.data.theme === 'dark' ? 'light' : 'dark';
        this.applyTheme(nextTheme, true);
        this.sound.uiTap();
      });

      // Start / Restart buttons
      this.el.centerStartBtn.addEventListener('click', () => this.startCountdownFlow());
      this.el.primaryActionBtn.addEventListener('click', () => this.startCountdownFlow());

      // Clear history
      this.el.clearHistoryBtn.addEventListener('click', () => {
        const rec = this.storage.getModeRecord(this.mode);
        if (!rec.history.length && rec.bestMs === null) return;
        this.storage.clearModeHistory(this.mode);
        this.renderStatsAndHistory();
        this.sound.uiTap();
      });

      // Result modal buttons
      this.el.modalCloseBtn.addEventListener('click', () => {
        this.closeResultModal();
        this.sound.uiTap();
      });

      this.el.modalPlayAgainBtn.addEventListener('click', () => {
        this.closeResultModal();
        this.startCountdownFlow();
      });

      this.el.resultModal.addEventListener('click', (e) => {
        if (e.target === this.el.resultModal) {
          this.closeResultModal();
        }
      });

      // Tile interaction via event delegation (pointerdown for crisp zero-latency response)
      this.el.grid.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        const tile = e.target.closest('.tile');
        if (!tile) return;
        this.handleTileActivation(tile);
      });

      // Keyboard accessibility on tiles
      this.el.grid.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          const tile = e.target.closest('.tile');
          if (!tile) return;
          e.preventDefault();
          this.handleTileActivation(tile);
        }
      });

      // Global keyboard shortcuts (Space to start/restart, Escape to close modal)
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this.el.resultModal.classList.contains('is-open')) {
          this.closeResultModal();
          return;
        }

        if (e.code === 'Space') {
          const activeTag = document.activeElement?.tagName;
          // Don't hijack Space if user is explicitly focused on a tile or utility button
          if (document.activeElement?.classList.contains('tile')) return;
          if (activeTag === 'BUTTON' && document.activeElement !== this.el.primaryActionBtn && document.activeElement !== this.el.centerStartBtn) {
            return;
          }
          e.preventDefault();
          if (this.el.resultModal.classList.contains('is-open')) {
            this.closeResultModal();
          }
          this.startCountdownFlow();
        }
      });
    }

    /* ----------------------------------------------------------------------
       Theme & Audio UI
       ---------------------------------------------------------------------- */
    applyTheme(theme, persist = true) {
      this.el.html.setAttribute('data-theme', theme);
      if (this.el.themeColorMeta) {
        this.el.themeColorMeta.setAttribute('content', theme === 'dark' ? '#0a0c12' : '#eef2f8');
      }
      if (persist) {
        this.storage.data.theme = theme;
        this.storage.save();
      }
    }

    applySoundUI() {
      this.el.soundToggle.classList.toggle('is-muted', this.sound.muted);
      this.el.soundToggle.setAttribute('aria-pressed', String(!this.sound.muted));
    }

    /* ----------------------------------------------------------------------
       Mode Selection & Board Building
       ---------------------------------------------------------------------- */
    selectMode(mode, { silent = false, force = false } = {}) {
      if (!MODES[mode]) return;
      if (!force && mode === this.mode && this.state === 'idle') return;

      this.clearAllTimers();
      this.stopRafTimer();
      this.closeResultModal();

      this.mode = mode;
      this.storage.data.mode = mode;
      this.storage.save();

      if (!silent) this.sound.uiTap();

      // Update Segmented Control indicator & active state
      const index = MODE_ORDER.indexOf(mode);
      this.el.modeIndicator.style.transform = `translateX(${index * 100}%)`;
      this.el.modeBtns.forEach((btn) => {
        const isSelected = Number(btn.dataset.mode) === mode;
        btn.classList.toggle('is-active', isSelected);
        btn.setAttribute('aria-selected', String(isSelected));
      });

      this.el.hintMaxNum.textContent = String(mode);
      this.el.historyModeLabel.textContent = MODES[mode].label;

      this.resetToIdle();
      this.renderStatsAndHistory();
    }

    buildFaceDownGrid() {
      const cfg = MODES[this.mode];
      const grid = this.el.grid;

      grid.className = `schulte-grid mode-${this.mode}`;
      grid.innerHTML = '';

      const fragment = document.createDocumentFragment();
      for (let i = 0; i < this.mode; i++) {
        const row = Math.floor(i / cfg.size);
        const col = i % cfg.size;
        const delayMs = (row + col) * cfg.staggerMs;

        const tile = document.createElement('div');
        tile.className = 'tile';
        tile.setAttribute('role', 'gridcell');
        tile.setAttribute('tabindex', '-1');
        tile.style.setProperty('--flip-delay', `${delayMs}ms`);

        const inner = document.createElement('div');
        inner.className = 'tile-inner';

        const front = document.createElement('div');
        front.className = 'tile-face tile-front';
        front.textContent = '';

        const back = document.createElement('div');
        back.className = 'tile-face tile-back';

        inner.appendChild(front);
        inner.appendChild(back);
        tile.appendChild(inner);
        fragment.appendChild(tile);
      }

      grid.appendChild(fragment);
    }

    resetToIdle() {
      this.state = 'idle';
      this.nextTarget = 1;
      this.mistakes = 0;
      this.elapsedMs = 0;

      this.buildFaceDownGrid();
      this.el.timerDisplay.textContent = '00.00';
      this.updateMistakeUI();
      this.setStatus('idle', '就绪');
      this.el.primaryActionBtn.textContent = '开始挑战';

      this.el.countdownOverlay.classList.remove('is-visible');
      this.el.idleOverlay.classList.add('is-visible');
    }

    /* ----------------------------------------------------------------------
       3-Second Countdown & Fast Flip Reveal Flow
       ---------------------------------------------------------------------- */
    startCountdownFlow() {
      this.clearAllTimers();
      this.stopRafTimer();
      this.closeResultModal();

      const wasRevealed = this.state === 'playing' || this.state === 'finished';

      this.state = 'countdown';
      this.nextTarget = 1;
      this.mistakes = 0;
      this.elapsedMs = 0;

      this.el.timerDisplay.textContent = '00.00';
      this.updateMistakeUI();
      this.setStatus('counting', '倒计时');
      this.el.primaryActionBtn.textContent = '重新开始';
      this.el.idleOverlay.classList.remove('is-visible');

      const tiles = Array.from(this.el.grid.querySelectorAll('.tile'));

      // Flip tiles back face-down immediately (with zero stagger for snappy reset)
      tiles.forEach((tile) => {
        tile.classList.remove('is-revealed', 'is-playable', 'is-done', 'is-wrong', 'just-clicked');
        tile.setAttribute('tabindex', '-1');
        tile.style.setProperty('--flip-delay', '0ms');
      });

      const beginCountdown = () => {
        // Assign fresh shuffled numbers only AFTER tiles are face-down so players never glimpse them early
        const cfg = MODES[this.mode];
        const numbers = shuffleNumbers(this.mode);
        tiles.forEach((tile, idx) => {
          const row = Math.floor(idx / cfg.size);
          const col = idx % cfg.size;
          tile.dataset.value = String(numbers[idx]);
          tile.style.setProperty('--flip-delay', `${(row + col) * cfg.staggerMs}ms`);
          tile.querySelector('.tile-front').textContent = String(numbers[idx]);
        });

        this.el.grid.classList.add('is-counting');
        this.el.countdownOverlay.classList.add('is-visible');

        const steps = [3, 2, 1];
        steps.forEach((num, idx) => {
          this.schedule(() => {
            this.showCountdownStep(num);
          }, idx * 1000);
        });

        // After 3 full seconds, flip over rapidly and begin timer
        this.schedule(() => {
          this.revealAndStartGame();
        }, 3000);
      };

      if (wasRevealed) {
        // Wait briefly for face-down flip transition to hide old faces before writing new numbers
        this.schedule(beginCountdown, 190);
      } else {
        beginCountdown();
      }
    }

    showCountdownStep(num) {
      const el = this.el.countdownValue;
      el.textContent = String(num);
      el.classList.remove('is-ticking');
      // Force reflow to restart pop animation cleanly
      void el.offsetWidth;
      el.classList.add('is-ticking');
      this.sound.countdownTick(num);
    }

    revealAndStartGame() {
      this.el.grid.classList.remove('is-counting');
      this.el.countdownOverlay.classList.remove('is-visible');

      const tiles = this.el.grid.querySelectorAll('.tile');
      tiles.forEach((tile) => {
        tile.classList.add('is-revealed', 'is-playable');
        tile.setAttribute('tabindex', '0');
      });

      this.sound.flipReveal();
      this.state = 'playing';
      this.setStatus('playing', '计时中');
      this.startTime = performance.now();
      this.startRafTimer();
    }

    /* ----------------------------------------------------------------------
       Tile Click Validation & Feedback
       ---------------------------------------------------------------------- */
    handleTileActivation(tile) {
      if (this.state !== 'playing') return;
      if (tile.classList.contains('is-done')) return;

      const value = Number(tile.dataset.value);

      if (value === this.nextTarget) {
        // Correct tile clicked
        tile.classList.remove('is-wrong');
        tile.classList.add('is-done', 'just-clicked');
        tile.setAttribute('tabindex', '-1');

        const clickedNum = this.nextTarget;
        this.nextTarget += 1;

        if (clickedNum === this.mode) {
          this.finishGame();
        } else {
          this.sound.tapCorrect(clickedNum, this.mode);
        }
      } else {
        // Wrong tile clicked: gentle shake + soft red flash, increment mistakes, timer keeps running
        this.mistakes += 1;
        this.updateMistakeUI();
        this.sound.tapWrong();

        tile.classList.remove('is-wrong');
        void tile.offsetWidth;
        tile.classList.add('is-wrong');

        if (tile._wrongTimer) clearTimeout(tile._wrongTimer);
        tile._wrongTimer = setTimeout(() => {
          tile.classList.remove('is-wrong');
        }, 380);
      }
    }

    finishGame() {
      this.elapsedMs = performance.now() - this.startTime;
      this.stopRafTimer();
      this.state = 'finished';

      this.el.timerDisplay.textContent = formatSeconds(this.elapsedMs);
      this.setStatus('finished', '已完成');
      this.el.primaryActionBtn.textContent = '再来一局';

      // Remove playable cursor from tiles
      this.el.grid.querySelectorAll('.tile').forEach((tile) => {
        tile.classList.remove('is-playable');
      });

      const { isNewRecord, bestMs } = this.storage.addRun(this.mode, this.elapsedMs, this.mistakes);
      this.sound.victory(isNewRecord);
      this.renderStatsAndHistory();

      // Open result sheet smoothly after final tile settles
      this.schedule(() => {
        this.openResultModal({ isNewRecord, bestMs });
      }, 220);
    }

    /* ----------------------------------------------------------------------
       Timer Loop & Helpers
       ---------------------------------------------------------------------- */
    startRafTimer() {
      const tick = () => {
        if (this.state !== 'playing') return;
        const nowElapsed = performance.now() - this.startTime;
        this.el.timerDisplay.textContent = formatSeconds(nowElapsed);
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    }

    stopRafTimer() {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    schedule(fn, delayMs) {
      const id = setTimeout(() => {
        this.pendingTimers = this.pendingTimers.filter((t) => t !== id);
        fn();
      }, delayMs);
      this.pendingTimers.push(id);
      return id;
    }

    clearAllTimers() {
      this.pendingTimers.forEach((id) => clearTimeout(id));
      this.pendingTimers = [];
    }

    /* ----------------------------------------------------------------------
       HUD, History & Result Modal Rendering
       ---------------------------------------------------------------------- */
    setStatus(stateClass, text) {
      this.el.statusPill.className = 'status-pill';
      if (stateClass === 'counting') this.el.statusPill.classList.add('is-counting');
      if (stateClass === 'playing')  this.el.statusPill.classList.add('is-playing');
      if (stateClass === 'finished') this.el.statusPill.classList.add('is-finished');
      this.el.statusText.textContent = text;
    }

    updateMistakeUI() {
      this.el.mistakeDisplay.textContent = String(this.mistakes);
      this.el.mistakeDisplay.classList.toggle('has-mistakes', this.mistakes > 0);
    }

    renderStatsAndHistory() {
      const rec = this.storage.getModeRecord(this.mode);
      this.el.bestDisplay.textContent = formatCompactSeconds(rec.bestMs);

      const list = this.el.historyList;
      list.innerHTML = '';

      if (!rec.history.length) {
        const empty = document.createElement('li');
        empty.className = 'history-empty';
        empty.textContent = '暂无记录，完成一局后将自动保存';
        list.appendChild(empty);
        this.el.clearHistoryBtn.style.visibility = 'hidden';
        return;
      }

      this.el.clearHistoryBtn.style.visibility = 'visible';
      const fragment = document.createDocumentFragment();

      rec.history.forEach((item, idx) => {
        const li = document.createElement('li');
        li.className = 'history-item';

        const left = document.createElement('div');
        left.className = 'history-left';

        const rank = document.createElement('span');
        rank.className = 'history-rank';
        rank.textContent = `#${idx + 1}`;

        const time = document.createElement('span');
        time.className = 'history-time';
        time.textContent = formatCompactSeconds(item.ms);

        left.appendChild(rank);
        left.appendChild(time);

        if (rec.bestMs !== null && Math.abs(item.ms - rec.bestMs) < 0.5) {
          const badge = document.createElement('span');
          badge.className = 'history-pb-tag';
          badge.textContent = '最佳';
          left.appendChild(badge);
        }

        const meta = document.createElement('span');
        meta.className = 'history-meta';
        meta.textContent = item.mistakes > 0 ? `${item.mistakes} 失误` : '零失误';

        li.appendChild(left);
        li.appendChild(meta);
        fragment.appendChild(li);
      });

      list.appendChild(fragment);
    }

    openResultModal({ isNewRecord, bestMs }) {
      const avgSec = (this.elapsedMs / 1000 / this.mode).toFixed(2);

      this.el.newRecordBadge.hidden = !isNewRecord;
      this.el.resultModeTag.textContent = `${this.mode}格 · ${MODES[this.mode].label}`;
      this.el.resultTimeValue.textContent = (this.elapsedMs / 1000).toFixed(2);
      this.el.resultAvgValue.textContent = `${avgSec}s`;
      this.el.resultMistakesValue.textContent = `${this.mistakes} 次`;
      this.el.resultBestValue.textContent = formatCompactSeconds(bestMs);

      this.el.resultModal.classList.add('is-open');
      this.el.resultModal.setAttribute('aria-hidden', 'false');
    }

    closeResultModal() {
      this.el.resultModal.classList.remove('is-open');
      this.el.resultModal.setAttribute('aria-hidden', 'true');
    }
  }

  /* ==========================================================================
     Bootstrap
     ========================================================================== */
  document.addEventListener('DOMContentLoaded', () => {
    window.__schulteGame = new SchulteGame();
  });
})();
