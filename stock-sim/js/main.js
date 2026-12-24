(function (root) {
  'use strict';
  const SIM = (root.SIM = root.SIM || {});

  const HISTORY_DAYS = 250;

  class SimController {
    constructor() {
      this.seed = 20270104;
      this.initialCash = 100000;
      this.speed = 1; // 0 = paused, 1 = 100ms/tick, 3, 10, 30
      this._lastNonZeroSpeed = 1;
      this._fastForwardingEOD = false;
      this._accumulatorMs = 0;
      this._lastFrameTime = 0;
      this._rafId = null;

      this.ui = new SIM.TerminalUI(this);
      this.startNewGame(this.seed, this.initialCash);
      this._checkInitialDisclaimer();
      this._startLoop();
    }

    _checkInitialDisclaimer() {
      let accepted = false;
      try {
        accepted = window.localStorage && window.localStorage.getItem('stx-disclaimer-v1') === '1';
      } catch (e) {
        accepted = false;
      }
      if (!accepted) {
        this.speed = 0;
        this.ui.updateSpeedUI(0, false);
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
      if (this.account && !this.account.liquidated && this.speed === 0) {
        this.setSpeed(1);
      }
    }

    startNewGame(seed, initialCash) {
      this.seed = seed;
      this.initialCash = initialCash || 100000;
      this._fastForwardingEOD = false;
      this._accumulatorMs = 0;

      // Start 250 trading days before 2027-01-04 so live session opens on 2027-01-04 09:30!
      const rng = new SIM.RNG(this.seed);
      this.market = new SIM.Market(rng, {
        startDayOffset: -HISTORY_DAYS,
        recordIntraday: true,
        trackTape: true,
        enableNews: true
      });

      // Silently pre-generate 250 trading days of history (news recorded into history without popups)
      this.market.pregenerateHistory(HISTORY_DAYS);

      // Create fresh account and bind to market AFTER historical pre-generation
      this.account = new SIM.Account(this.initialCash);
      this.market.bindAccount(this.account);

      // Step 1 tick so 2027-01-04 09:30 opens with live quote & intraday bar
      const openStep = this.market.step();
      this._handleStepEvents(openStep.events, true);

      this.speed = 1;
      this._lastNonZeroSpeed = 1;
      this.ui.resetCaches();
      this.ui.updateSpeedUI(this.speed, false);
      this.ui.el.toastContainer.innerHTML = '';
      this.ui.el.liqOverlay.classList.add('hidden');
      this.ui.renderAll();
    }

    setSpeed(spd) {
      if (this.account && this.account.liquidated) {
        this.speed = 0;
        this._fastForwardingEOD = false;
        this.ui.updateSpeedUI(0, false);
        return;
      }
      this._fastForwardingEOD = false;
      this.speed = spd;
      if (spd > 0) this._lastNonZeroSpeed = spd;
      this.ui.updateSpeedUI(this.speed, false);
      this.ui.renderTopStripAndHeader();
    }

    togglePause() {
      if (this.account && this.account.liquidated) return;
      if (this._fastForwardingEOD) {
        this.setSpeed(0);
        return;
      }
      if (this.speed === 0) {
        this.setSpeed(this._lastNonZeroSpeed || 1);
      } else {
        this.setSpeed(0);
      }
    }

    fastForwardToClose() {
      if (!this.account || this.account.liquidated) return;
      if (this._fastForwardingEOD) {
        this.setSpeed(0);
        return;
      }
      this._fastForwardingEOD = true;
      if (this.speed === 0) {
        this.speed = this._lastNonZeroSpeed || 1;
      }
      this.ui.updateSpeedUI(this.speed, true);
      this.ui.renderTopStripAndHeader();
    }

    _handleStepEvents(events, silentBreaking) {
      if (!events || events.length === 0) return false;
      let shouldStopBatch = false;

      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (ev.type === 'liquidation') {
          this.speed = 0;
          this._fastForwardingEOD = false;
          this.ui.updateSpeedUI(0, false);
          this.ui.showLiquidationOverlay();
          return true;
        }
        if (ev.type === 'circuit_breaker' && !silentBreaking) {
          this.ui.showCircuitBreakerToast(ev);
        }
        if (ev.type === 'news' && ev.news && ev.news.isBreaking && !silentBreaking) {
          const autoPaused = !!this.ui.autoPauseBreaking;
          if (autoPaused) {
            this.speed = 0;
            this._fastForwardingEOD = false;
            this.ui.updateSpeedUI(0, false);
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
          let ticksToRun = 0;

          if (self._fastForwardingEOD) {
            // Run in chunks per frame so UI stays responsive
            const remaining = SIM.Market.TICKS_PER_DAY - self.market.tickOfDay;
            ticksToRun = Math.min(remaining > 0 ? remaining : SIM.Market.TICKS_PER_DAY, 65);
          } else if (self.speed > 0) {
            // 1x = 1 tick per 100ms
            const msPerTick = 100 / self.speed;
            self._accumulatorMs += dt;
            ticksToRun = Math.floor(self._accumulatorMs / msPerTick);
            if (ticksToRun > 0) {
              self._accumulatorMs -= ticksToRun * msPerTick;
              // Cap ticks per frame to keep UI smooth at 60fps
              if (ticksToRun > 40) ticksToRun = 40;
            }
          }

          if (ticksToRun > 0) {
            for (let t = 0; t < ticksToRun; t++) {
              const res = self.market.step();
              const stop = self._handleStepEvents(res.events, false);
              if (res.isDayEnd && self._fastForwardingEOD) {
                self._fastForwardingEOD = false;
                self.speed = 0;
                self.ui.updateSpeedUI(0, false);
                break;
              }
              if (stop || res.frozen) break;
            }
            // Render at most once per animation frame
            self.ui.renderAll();
          }
        }

        self._rafId = window.requestAnimationFrame(frame);
      }
      this._rafId = window.requestAnimationFrame(frame);
    }
  }

  window.addEventListener('DOMContentLoaded', function () {
    SIM.app = new SimController();
  });
})(typeof window !== 'undefined' ? window : globalThis);
