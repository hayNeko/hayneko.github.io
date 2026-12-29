(function (root) {
  'use strict';
  const SIM = (root.SIM = root.SIM || {});

  // Exact weekday counts before 2027-01-04 (Monday) so multi-year history starts cleanly at Jan of start year
  // 'all' dynamically resolves to SIM.Market.FULL_HISTORY_DAYS (earliest real-world inception date to 2027-01-04)
  function getHistoryDays(yearsKey) {
    if (yearsKey === 'all') {
      return (SIM.Market && SIM.Market.FULL_HISTORY_DAYS) || 34074;
    }
    return HISTORY_DAYS_BY_YEARS[yearsKey] || ((SIM.Market && SIM.Market.FULL_HISTORY_DAYS) || 34074);
  }
  const HISTORY_DAYS_BY_YEARS = {
    5: 1305,  // 2022-01-03 ~ 2027-01-04
    10: 2610, // 2017-01-02 ~ 2027-01-04
    20: 5220, // 2007-01-01 ~ 2027-01-04
    30: 7825, // 1997-01-06 ~ 2027-01-04
    all: (SIM.Market && SIM.Market.FULL_HISTORY_DAYS) || 34074
  };
  const DEFAULT_HISTORY_YEARS = 'all';

  // 15 simulated-time-per-real-second speed presets (strictly monotonic from 1s/s up to 60d/s)
  const SPEED_PRESETS = [
    { id: '1s',  label: '1s',  group: 'sec', mode: 'sub',     simSecPerRealSec: 1,   stepChunkSec: 0.25, desc: '每秒 1 模拟秒（实时）' },
    { id: '5s',  label: '5s',  group: 'sec', mode: 'sub',     simSecPerRealSec: 5,   stepChunkSec: 1.0,  desc: '每秒 5 模拟秒' },
    { id: '30s', label: '30s', group: 'sec', mode: 'sub',     simSecPerRealSec: 30,  stepChunkSec: 3.0,  desc: '每秒 30 模拟秒' },
    { id: '1m',  label: '1m',  group: 'min', mode: 'tick',    ticksPerRealSec: 1,    desc: '每秒 1 模拟分钟' },
    { id: '5m',  label: '5m',  group: 'min', mode: 'tick',    ticksPerRealSec: 5,    desc: '每秒 5 模拟分钟' },
    { id: '10m', label: '10m', group: 'min', mode: 'tick',    ticksPerRealSec: 10,   desc: '每秒 10 模拟分钟（默认）' },
    { id: '30m', label: '30m', group: 'min', mode: 'tick',    ticksPerRealSec: 30,   desc: '每秒 30 模拟分钟' },
    { id: '1h',  label: '1h',  group: 'min', mode: 'tick',    ticksPerRealSec: 60,   desc: '每秒 1 模拟小时' },
    { id: '4h',  label: '4h',  group: 'min', mode: 'tick',    ticksPerRealSec: 240,  desc: '每秒 4 模拟小时' },
    { id: '12h', label: '12h', group: 'min', mode: 'tick',    ticksPerRealSec: 720,  desc: '每秒 12 模拟小时' },
    { id: '1d',  label: '1d',  group: 'day', mode: 'tick',    ticksPerRealSec: 1440, desc: '每秒 1 个模拟日 (24h)' },
    { id: '5d',  label: '5d',  group: 'day', mode: 'fastDay', daysPerRealSec: 5,     desc: '每秒 5 个交易日（约1周）' },
    { id: '15d', label: '15d', group: 'day', mode: 'fastDay', daysPerRealSec: 15,    desc: '每秒 15 个交易日' },
    { id: '30d', label: '30d', group: 'day', mode: 'fastDay', daysPerRealSec: 30,    desc: '每秒 30 个交易日' },
    { id: '60d', label: '60d', group: 'day', mode: 'fastDay', daysPerRealSec: 60,    desc: '每秒 60 个交易日（约1季）' }
  ];
  const SPEED_MAP = Object.create(null);
  for (let i = 0; i < SPEED_PRESETS.length; i++) {
    SPEED_MAP[SPEED_PRESETS[i].id] = SPEED_PRESETS[i];
  }
  const DEFAULT_SPEED_ID = '10m';

  class SimController {
    constructor() {
      this.seed = 20270104;
      this.initialCash = 100000;
      this.historyYears = DEFAULT_HISTORY_YEARS;
      this.speedId = DEFAULT_SPEED_ID;
      this.paused = false;
      this._fastForwardingEOD = false;
      this._fastForwardTarget = 'close'; // 'close' (16:30) or 'open' (09:30)
      this._accumulatorMs = 0;
      this._subAccSec = 0;
      this._lastFrameTime = 0;
      this._rafId = null;

      this.ui = new SIM.TerminalUI(this);
      this.startNewGame(this.seed, this.initialCash, this.historyYears);
      this._checkInitialDisclaimer();
      this._startLoop();
    }

    getSpeedPreset() {
      return SPEED_MAP[this.speedId] || SPEED_MAP[DEFAULT_SPEED_ID];
    }

    isSubMinuteSpeed() {
      const p = this.getSpeedPreset();
      return !!(p && p.mode === 'sub');
    }

    _checkInitialDisclaimer() {
      let accepted = false;
      try {
        accepted = window.localStorage && window.localStorage.getItem('stx-disclaimer-v1') === '1';
      } catch (e) {
        accepted = false;
      }
      if (!accepted) {
        this.paused = true;
        this.ui.updateSpeedUI(this.speedId, true, false);
        this.ui.renderTopStripAndHeader();
        this.ui.openHelpModal('disclaimer', true);
      }
    }

    acceptDisclaimer() {
      try {
        if (window.localStorage) window.localStorage.setItem('stx-disclaimer-v1', '1');
      } catch (e) {
        // Ignore storage errors under restricted file:// contexts
      }
      if (this.account && !this.account.liquidated && this.paused) {
        this.setPaused(false);
      }
    }

    startNewGame(seed, initialCash, historyYears) {
      this.seed = seed;
      this.initialCash = initialCash || 100000;
      const reqKey = historyYears === 'all' ? 'all' : (historyYears && HISTORY_DAYS_BY_YEARS[historyYears] ? historyYears : null);
      const years = reqKey !== null ? reqKey : (this.historyYears || DEFAULT_HISTORY_YEARS);
      this.historyYears = years;
      if (SIM.Market && SIM.Market.FULL_HISTORY_DAYS) {
        HISTORY_DAYS_BY_YEARS.all = SIM.Market.FULL_HISTORY_DAYS;
      }
      const historyDays = getHistoryDays(years);
      this._fastForwardingEOD = false;
      this._accumulatorMs = 0;
      this._subAccSec = 0;

      // Start from full inception (or N years) before 2027-01-04 so live session opens on 2027-01-04 09:30 with full historical K-lines!
      const rng = new SIM.RNG(this.seed);
      this.market = new SIM.Market(rng, {
        startDayOffset: -historyDays,
        recordIntraday: true,
        trackTape: true,
        enableNews: true
      });

      // Hybrid multi-resolution history pregeneration: waypoint-guided Brownian bridge daily + tick-by-tick intraday warmup
      this.market.pregenerateHistory(historyDays);

      // Create fresh account and bind to market AFTER historical pre-generation
      this.account = new SIM.Account(this.initialCash);
      this.market.bindAccount(this.account);

      // Step 1 tick so 2027-01-04 09:30 opens with live quote & intraday bar
      const openStep = this.market.step();
      this._handleStepEvents(openStep.events, true);

      this.paused = false;
      if (!SPEED_MAP[this.speedId]) this.speedId = DEFAULT_SPEED_ID;
      this.ui.resetCaches();
      this.ui.updateSpeedUI(this.speedId, false, false);
      this.ui.el.toastContainer.innerHTML = '';
      this.ui.el.liqOverlay.classList.add('hidden');
      this.ui.renderAll();
    }

    setPaused(flag) {
      if (this.account && this.account.liquidated) {
        this.paused = true;
        this._fastForwardingEOD = false;
        this.ui.updateSpeedUI(this.speedId, true, false);
        return;
      }
      this._fastForwardingEOD = false;
      this.paused = !!flag;
      this._accumulatorMs = 0;
      this._subAccSec = 0;
      this.ui.updateSpeedUI(this.speedId, this.paused, false);
      this.ui.renderTopStripAndHeader();
    }

    setSpeed(speedId) {
      if (this.account && this.account.liquidated) {
        this.paused = true;
        this._fastForwardingEOD = false;
        this.ui.updateSpeedUI(this.speedId, true, false);
        return;
      }
      if (!SPEED_MAP[speedId]) return;
      this._fastForwardingEOD = false;
      this.speedId = speedId;
      this.paused = false;
      this._accumulatorMs = 0;
      this._subAccSec = 0;
      this.ui.updateSpeedUI(this.speedId, false, false);
      this.ui.renderTopStripAndHeader();
    }

    stepSpeed(delta) {
      if (this.account && this.account.liquidated) return;
      const idx = SPEED_PRESETS.findIndex((p) => p.id === this.speedId);
      const curIdx = idx >= 0 ? idx : SPEED_PRESETS.findIndex((p) => p.id === DEFAULT_SPEED_ID);
      const nextIdx = Math.max(0, Math.min(SPEED_PRESETS.length - 1, curIdx + delta));
      this.setSpeed(SPEED_PRESETS[nextIdx].id);
    }

    togglePause() {
      if (this.account && this.account.liquidated) return;
      if (this._fastForwardingEOD) {
        this.setPaused(true);
        return;
      }
      this.setPaused(!this.paused);
    }

    fastForwardToClose() {
      if (!this.account || this.account.liquidated) return;
      if (this._fastForwardingEOD) {
        this.setPaused(true);
        return;
      }
      this._fastForwardTarget = this.market && this.market.isEquityOpen() ? 'close' : 'open';
      this._fastForwardingEOD = true;
      this.paused = false;
      this._accumulatorMs = 0;
      this._subAccSec = 0;
      this.ui.updateSpeedUI(this.speedId, false, true);
      this.ui.renderTopStripAndHeader();
    }

    _handleStepEvents(events, silentBreaking) {
      if (!events || events.length === 0) return false;
      let shouldStopBatch = false;

      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (ev.type === 'liquidation') {
          this.paused = true;
          this._fastForwardingEOD = false;
          this.ui.updateSpeedUI(this.speedId, true, false);
          this.ui.showLiquidationOverlay();
          return true;
        }
        if (ev.type === 'circuit_breaker' && !silentBreaking) {
          this.ui.showCircuitBreakerToast(ev);
        }
        if (ev.type === 'news' && ev.news && ev.news.isBreaking && !silentBreaking) {
          const autoPaused = !!this.ui.autoPauseBreaking;
          if (autoPaused) {
            this.paused = true;
            this._fastForwardingEOD = false;
            this.ui.updateSpeedUI(this.speedId, true, false);
            shouldStopBatch = true;
          }
          this.ui.showBreakingToast(ev.news, autoPaused);
        }
      }
      return shouldStopBatch;
    }

    _startLoop() {
      const self = this;
      function frame(now) {
        if (!self._lastFrameTime) self._lastFrameTime = now;
        const dt = Math.min(250, now - self._lastFrameTime);
        self._lastFrameTime = now;

        if (self.account && !self.account.liquidated) {
          let didWork = false;

          if (self._fastForwardingEOD) {
            // Run in chunks per frame so UI stays responsive while jumping to 16:30 close or 09:30 open
            const ticksToRun = 80;
            for (let t = 0; t < ticksToRun; t++) {
              const res = self.market.step();
              didWork = true;
              const stop = self._handleStepEvents(res.events, false);
              const reachedTarget =
                self._fastForwardTarget === 'open' ? res.isEquityOpen : res.isEquityClose;
              if (reachedTarget && self._fastForwardingEOD) {
                self._fastForwardingEOD = false;
                self.paused = true;
                self.ui.updateSpeedUI(self.speedId, true, false);
                break;
              }
              if (stop || res.frozen) break;
            }
          } else if (!self.paused) {
            const preset = self.getSpeedPreset();

            if (preset.mode === 'sub') {
              // Sub-minute real-time feel (1s / 5s / 30s per real second)
              self._subAccSec += (dt / 1000) * preset.simSecPerRealSec;
              const chunk = preset.stepChunkSec || 0.25;
              let guard = 0;
              while (self._subAccSec >= chunk && guard < 8) {
                self._subAccSec -= chunk;
                guard++;
                const res = self.market.stepSubSecond(chunk);
                didWork = true;
                const stop = self._handleStepEvents(res.events, false);
                if (stop || res.frozen) break;
              }
            } else if (preset.mode === 'tick') {
              // Tick-by-tick minute engine (1m / 5m / 10m / 30m / 1h / 4h / 12h / 1d)
              const msPerTick = 1000 / preset.ticksPerRealSec;
              self._accumulatorMs += dt;
              let ticksToRun = Math.floor(self._accumulatorMs / msPerTick);
              if (ticksToRun > 0) {
                self._accumulatorMs -= ticksToRun * msPerTick;
                if (ticksToRun > 80) ticksToRun = 80;
                for (let t = 0; t < ticksToRun; t++) {
                  const res = self.market.step();
                  didWork = true;
                  const stop = self._handleStepEvents(res.events, false);
                  if (stop || res.frozen) break;
                }
              }
            } else if (preset.mode === 'fastDay') {
              // Multi-day fast simulation engine (5d / 15d / 30d / 60d per real second)
              const msPerDay = 1000 / preset.daysPerRealSec;
              self._accumulatorMs += dt;
              let daysToRun = Math.floor(self._accumulatorMs / msPerDay);
              if (daysToRun > 0) {
                self._accumulatorMs -= daysToRun * msPerDay;
                if (daysToRun > 4) daysToRun = 4;
                for (let d = 0; d < daysToRun; d++) {
                  const res = self.market.stepDayFast();
                  didWork = true;
                  const stop = self._handleStepEvents(res.events, false);
                  if (stop || res.frozen) break;
                }
              }
            }
          }

          if (didWork) {
            self.ui.renderAll();
          }
        }

        self._rafId = window.requestAnimationFrame(frame);
      }
      this._rafId = window.requestAnimationFrame(frame);
    }
  }

  SimController.SPEED_PRESETS = SPEED_PRESETS;
  SimController.SPEED_MAP = SPEED_MAP;
  SimController.DEFAULT_SPEED_ID = DEFAULT_SPEED_ID;
  SimController.HISTORY_DAYS_BY_YEARS = HISTORY_DAYS_BY_YEARS;
  SimController.DEFAULT_HISTORY_YEARS = DEFAULT_HISTORY_YEARS;
  SIM.SimController = SimController;

  window.addEventListener('DOMContentLoaded', function () {
    SIM.app = new SimController();
  });
})(typeof window !== 'undefined' ? window : globalThis);
