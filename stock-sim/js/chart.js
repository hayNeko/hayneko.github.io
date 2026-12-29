(function (root) {
  'use strict';
  const SIM = (root.SIM = root.SIM || {});

  function fmtPrice(v, decimals) {
    if (!Number.isFinite(v)) return '--';
    const abs = Math.abs(v);
    let dec = decimals !== undefined && decimals !== null ? decimals : (abs >= 10 ? 2 : 3);
    if (abs > 0 && abs < 1) {
      if (abs < 0.001) dec = Math.max(dec, 5);
      else if (abs < 0.01) dec = Math.max(dec, 4);
      else dec = Math.max(dec, 3);
    }
    return v.toFixed(dec);
  }

  function fmtVol(v) {
    if (!Number.isFinite(v)) return '--';
    if (v >= 1e8) return (v / 1e8).toFixed(2) + '亿';
    if (v >= 1e4) return (v / 1e4).toFixed(1) + '万';
    return String(Math.round(v));
  }

  function computeMA(bars, period) {
    const out = new Array(bars.length);
    let sum = 0;
    for (let i = 0; i < bars.length; i++) {
      sum += bars[i].close;
      if (i >= period) sum -= bars[i - period].close;
      out[i] = i >= period - 1 ? sum / period : null;
    }
    return out;
  }

  class TerminalChart {
    constructor(canvas, tooltipEl, callbacks) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.tooltipEl = tooltipEl;
      this.callbacks = callbacks || {};

      this.timeframe = '1d';
      this.showMA = true;
      this.showVol = true;
      this.showPositions = true;
      this.showNews = true;
      this.logScale = false;

      this.bars = [];
      this.prevClose = null;
      this.positions = [];
      this.newsItems = [];
      this.symbol = '';
      this.symbolMeta = null;

      // View window (for zoom & pan)
      this.visibleCount = 110;
      this.rightOffset = 0; // 0 = pinned to latest bar
      this._userZoomedAll = false;

      // Interaction state
      this.mouseX = -1;
      this.mouseY = -1;
      this.isDragging = false;
      this.dragStartX = 0;
      this.dragStartOffset = 0;
      this._newsMarkers = []; // screen hit targets { x, y, news }
      this._logHintRect = null;
      this._lastLogRec = false;

      // Render caches (keeps 34,000+ bar charts smooth at 60fps on mousemove/pan/zoom)
      this._maBarsRef = null;
      this._maBarsLen = -1;
      this._maLastClose = NaN;
      this._ma5Cache = null;
      this._ma20Cache = null;
      this._newsCacheKey = '';
      this._filteredNewsCache = [];
      this._dsCacheKey = '';
      this._dsCache = null;
      this._colorClassKey = '';
      this._colorCache = null;

      this.width = 600;
      this.height = 360;
      this.dpr = window.devicePixelRatio || 1;

      this._bindEvents();
      this.resize();
    }

    _hitLogHint(x, y) {
      const r = this._logHintRect;
      return !!(r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
    }

    _bindEvents() {
      const self = this;
      const c = this.canvas;

      c.addEventListener('mousemove', function (e) {
        const rect = c.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        self.mouseX = x;
        self.mouseY = y;

        if (self.isDragging && self.timeframe !== 'intraday') {
          const dx = x - self.dragStartX;
          const plotW = Math.max(100, self.width - 86);
          const vis = Math.min(self.bars.length, self.visibleCount);
          const barStep = plotW / Math.max(5, vis);
          const shiftBars = Math.round(dx / barStep);
          const minAnchor = Math.min(self.bars.length, Math.min(vis, 15));
          const maxOffset = Math.max(0, self.bars.length - minAnchor);
          self.rightOffset = Math.max(0, Math.min(maxOffset, self.dragStartOffset + shiftBars));
        } else {
          c.style.cursor = self._hitLogHint(x, y) ? 'pointer' : 'crosshair';
        }
        self.render();
      });

      c.addEventListener('mouseleave', function () {
        self.mouseX = -1;
        self.mouseY = -1;
        self.isDragging = false;
        c.style.cursor = 'crosshair';
        self._hideNewsTooltip();
        if (self.callbacks.onHoverBar) self.callbacks.onHoverBar(null);
        self.render();
      });

      c.addEventListener('mousedown', function (e) {
        if (e.button !== 0) return;
        const rect = c.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        if (self._hitLogHint(mx, my)) {
          self.logScale = !self.logScale;
          if (self.callbacks.onToggleLog) self.callbacks.onToggleLog(self.logScale);
          c.style.cursor = 'crosshair';
          self.render();
          return;
        }
        self.isDragging = true;
        self.dragStartX = mx;
        self.dragStartOffset = self.rightOffset;
      });

      c.addEventListener('dblclick', function () {
        self.resetView();
      });

      window.addEventListener('mouseup', function () {
        self.isDragging = false;
      });
      window.addEventListener('blur', function () {
        self.isDragging = false;
      });

      c.addEventListener(
        'wheel',
        function (e) {
          if (self.timeframe === 'intraday') return;
          e.preventDefault();
          const factor = e.deltaY > 0 ? 1.15 : 0.87;
          const minVis = self.timeframe === '1Y' ? 5 : 15;
          const maxVis =
            self.timeframe === 'all'
              ? Math.max(20, self.bars.length)
              : Math.min(3500, Math.max(360, self.bars.length));
          const baseVis = Math.min(maxVis, Math.max(minVis, self.visibleCount));
          const next = Math.round(baseVis * factor);
          self.visibleCount = Math.max(minVis, Math.min(maxVis, next));
          if (self.timeframe === 'all') {
            if (self.visibleCount >= self.bars.length) {
              self._userZoomedAll = false;
              self.rightOffset = 0;
            } else {
              self._userZoomedAll = true;
            }
          }
          self.render();
        },
        { passive: false }
      );

      if (typeof ResizeObserver !== 'undefined') {
        this._ro = new ResizeObserver(function () {
          self.resize();
          self.render();
        });
        this._ro.observe(c.parentElement || c);
      }
      window.addEventListener('resize', function () {
        self.resize();
        self.render();
      });
    }

    resize() {
      const parent = this.canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const w = Math.max(200, Math.floor(rect.width));
      const h = Math.max(140, Math.floor(rect.height));
      const dpr = window.devicePixelRatio || 1;
      this.width = w;
      this.height = h;
      this.dpr = dpr;
      this.canvas.width = Math.floor(w * dpr);
      this.canvas.height = Math.floor(h * dpr);
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
    }

    _defaultVisibleCount(tf, barLen) {
      if (tf === '1m') return 120;
      if (tf === '5m') return 84;
      if (tf === '15m') return 78;
      if (tf === '60m') return 70;
      if (tf === '1d') return 110;
      if (tf === '1w') return 104;
      if (tf === '1M') return 72;
      if (tf === '1Y') return Math.max(12, barLen || 24);
      if (tf === 'all') return Math.max(20, barLen || 240);
      return 110;
    }

    setTimeframe(tf) {
      this.timeframe = tf;
      this.rightOffset = 0;
      this._userZoomedAll = false;
      this.visibleCount = this._defaultVisibleCount(tf, this.bars.length);
      this.render();
    }

    resetView() {
      this.rightOffset = 0;
      this._userZoomedAll = false;
      this.visibleCount = this._defaultVisibleCount(this.timeframe, this.bars.length);
      this.render();
    }

    setData(payload) {
      this.symbol = payload.symbol;
      this.symbolMeta = payload.symbolMeta;
      this.bars = payload.bars || [];
      this.prevClose = payload.prevClose;
      this.positions = payload.positions || [];
      this.newsItems = payload.newsItems || [];
      if (this.timeframe === 'all' && !this._userZoomedAll) {
        this.visibleCount = Math.max(20, this.bars.length);
        this.rightOffset = 0;
      } else if (this.timeframe === '1Y' && this.rightOffset === 0 && this.visibleCount < this.bars.length && this.bars.length <= 40) {
        this.visibleCount = Math.max(12, this.bars.length);
      }
    }

    _getColors() {
      const cls = typeof document !== 'undefined' && document.body ? document.body.className : '';
      if (this._colorCache && this._colorClassKey === cls) {
        return this._colorCache;
      }
      const cs = typeof getComputedStyle === 'function' && typeof document !== 'undefined' && document.body
        ? getComputedStyle(document.body)
        : null;
      this._colorClassKey = cls;
      this._colorCache = {
        up: (cs && cs.getPropertyValue('--up').trim()) || '#f23645',
        down: (cs && cs.getPropertyValue('--down').trim()) || '#089981',
        bg: '#0b0e14',
        grid: '#18202f',
        axisText: '#7a879e',
        crosshair: '#64748b',
        ma5: '#f59e0b',
        ma20: '#06b6d4',
        line: '#60a5fa'
      };
      return this._colorCache;
    }

    _ensureMACache(bars) {
      const len = bars.length;
      const lastClose = len > 0 ? bars[len - 1].close : NaN;
      if (this._maBarsRef !== bars || this._maBarsLen !== len || this._maLastClose !== lastClose || !this._ma5Cache) {
        this._maBarsRef = bars;
        this._maBarsLen = len;
        this._maLastClose = lastClose;
        this._ma5Cache = computeMA(bars, 5);
        this._ma20Cache = computeMA(bars, 20);
      }
    }

    _getRenderSlice(bars, startIdx, endIdx, ma5All, ma20All, plotW) {
      const sliceLen = endIdx - startIdx;
      const maxDrawBars = Math.max(320, Math.min(1200, Math.floor(plotW * 1.1)));
      if (this.timeframe === 'intraday' || sliceLen <= maxDrawBars) {
        return {
          downsampled: false,
          bars: bars,
          startIdx: startIdx,
          len: sliceLen,
          ma5: ma5All,
          ma20: ma20All
        };
      }

      const targetBuckets = Math.max(240, Math.min(900, Math.floor(plotW * 0.85)));
      const lastClose = endIdx > 0 ? bars[endIdx - 1].close : NaN;
      const key = startIdx + ':' + endIdx + ':' + targetBuckets + ':' + (this.showMA ? 1 : 0) + ':' + lastClose;
      if (this._dsCache && this._dsCache.barsRef === bars && this._dsCacheKey === key) {
        return this._dsCache.result;
      }

      const dsBars = new Array(targetBuckets);
      const dsMA5 = ma5All ? new Array(targetBuckets) : null;
      const dsMA20 = ma20All ? new Array(targetBuckets) : null;
      let count = 0;

      for (let b = 0; b < targetBuckets; b++) {
        const s = startIdx + Math.floor((b * sliceLen) / targetBuckets);
        let e = startIdx + Math.floor(((b + 1) * sliceLen) / targetBuckets);
        if (e <= s) e = Math.min(endIdx, s + 1);
        if (s >= endIdx) break;
        const first = bars[s];
        const last = bars[e - 1];
        let hi = first.high;
        let lo = first.low;
        let vol = 0;
        for (let i = s; i < e; i++) {
          const item = bars[i];
          if (item.high > hi) hi = item.high;
          if (item.low < lo) lo = item.low;
          vol += item.volume || 0;
        }
        dsBars[count] = {
          open: first.open,
          high: hi,
          low: lo,
          close: last.close,
          volume: vol,
          label: last.label,
          dateStr: last.dateStr,
          dayIndex: last.dayIndex,
          startDayIndex: first.startDayIndex !== undefined ? first.startDayIndex : first.dayIndex,
          endDayIndex: last.endDayIndex !== undefined ? last.endDayIndex : last.dayIndex,
          rawIdx: e - 1
        };
        if (dsMA5) dsMA5[count] = ma5All[e - 1];
        if (dsMA20) dsMA20[count] = ma20All[e - 1];
        count++;
      }
      dsBars.length = count;
      if (dsMA5) dsMA5.length = count;
      if (dsMA20) dsMA20.length = count;

      const result = {
        downsampled: true,
        bars: dsBars,
        startIdx: 0,
        len: count,
        ma5: dsMA5,
        ma20: dsMA20
      };
      this._dsCacheKey = key;
      this._dsCache = { barsRef: bars, result: result };
      return result;
    }

    _hideNewsTooltip() {
      if (this.tooltipEl) this.tooltipEl.classList.add('hidden');
    }

    _showNewsTooltip(marker) {
      if (!this.tooltipEl) return;
      const n = marker.news;
      const extraNote = marker.count > 1 ? ' · 本周期共' + marker.count + '条' : '';
      this.tooltipEl.innerHTML =
        '<div class="cnt-time">' +
        n.dateStr +
        ' ' +
        n.timeStr +
        (n.isBreaking ? ' · 突发' : '') +
        extraNote +
        '</div><div class="cnt-head">' +
        n.headline +
        '</div>';
      this.tooltipEl.classList.remove('hidden');
      const left = Math.min(this.width - 310, Math.max(8, marker.x - 90));
      const top = Math.max(8, marker.y - 68);
      this.tooltipEl.style.left = left + 'px';
      this.tooltipEl.style.top = top + 'px';
    }

    _filterRelevantNews() {
      const sym = this.symbol;
      const meta = this.symbolMeta;
      const items = this.newsItems;
      const len = items.length;
      const lastId = len > 0 && items[len - 1] ? items[len - 1].id : 0;
      const cacheKey = sym + ':' + len + ':' + lastId;
      if (this._newsCacheKey === cacheKey) {
        return this._filteredNewsCache;
      }
      const res = [];
      for (let i = 0; i < len; i++) {
        const n = items[i];
        if (!n) continue;
        if (!n.impacts) {
          if (n.severity >= 4 || n.targetSymbol === sym) res.push(n);
          continue;
        }
        if (
          n.severity >= 4 ||
          n.targetSymbol === sym ||
          n.impacts[sym] !== undefined ||
          (meta && meta.parentIndex && n.impacts[meta.parentIndex] !== undefined) ||
          (meta && meta.sector && n.impacts[meta.sector] !== undefined) ||
          (meta && meta.board === 'fx' && n.impacts.FX_USD !== undefined) ||
          (meta && meta.board === 'crypto' && n.impacts.CRYPTO !== undefined)
        ) {
          res.push(n);
        }
      }
      this._newsCacheKey = cacheKey;
      this._filteredNewsCache = res;
      return res;
    }

    render() {
      const ctx = this.ctx;
      const w = this.width;
      const h = this.height;
      const dpr = this.dpr;
      const colors = this._getColors();

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = colors.bg;
      ctx.fillRect(0, 0, w, h);

      const padLeft = 10;
      const padRight = 76;
      const padTop = 14;
      const padBottom = 22;
      const priceDecimals = this.symbolMeta && this.symbolMeta.decimals !== undefined ? this.symbolMeta.decimals : undefined;
      const plotW = w - padLeft - padRight;
      const totalPlotH = h - padTop - padBottom;
      const volH = this.showVol ? Math.max(38, Math.floor(totalPlotH * 0.21)) : 0;
      const volGap = this.showVol ? 8 : 0;
      const priceH = totalPlotH - volH - volGap;
      const priceTop = padTop;
      const priceBottom = priceTop + priceH;
      const volTop = priceBottom + volGap;
      const volBottom = volTop + volH;
      this._logHintRect = null;

      const rawBars = this.bars;
      if (!rawBars || rawBars.length === 0) {
        ctx.fillStyle = colors.axisText;
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('等待行情数据...', w / 2, h / 2);
        ctx.restore();
        return;
      }

      // Compute/reuse cached MA5 and MA20
      let rawMA5 = null;
      let rawMA20 = null;
      if (this.showMA) {
        this._ensureMACache(rawBars);
        rawMA5 = this._ma5Cache;
        rawMA20 = this._ma20Cache;
      }

      let rawStartIdx = 0;
      let rawEndIdx = rawBars.length;
      if (this.timeframe !== 'intraday') {
        const vis = Math.min(rawBars.length, this.visibleCount);
        rawEndIdx = Math.max(vis, rawBars.length - this.rightOffset);
        rawStartIdx = Math.max(0, rawEndIdx - vis);
      }

      const view = this._getRenderSlice(rawBars, rawStartIdx, rawEndIdx, rawMA5, rawMA20, plotW);
      const bars = view.bars;
      const startIdx = view.startIdx;
      const sliceLen = view.len;
      const endIdx = startIdx + sliceLen;
      const ma5All = view.ma5;
      const ma20All = view.ma20;
      const daySlots = this.symbolMeta && this.symbolMeta.board === 'equity' ? 420 : 1440;
      const slotCount = this.timeframe === 'intraday' ? Math.max(daySlots, sliceLen) : Math.max(1, sliceLen);

      // Compute price & volume bounds
      let minP = Infinity;
      let minPosP = Infinity;
      let maxP = -Infinity;
      let maxV = 1;
      for (let i = startIdx; i < endIdx; i++) {
        const b = bars[i];
        if (b.high > maxP) maxP = b.high;
        if (b.low < minP) minP = b.low;
        if (b.low > 0 && b.low < minPosP) minPosP = b.low;
        if (b.volume > maxV) maxV = b.volume;
        if (this.showMA && ma5All && ma20All) {
          if (ma5All[i] !== null) {
            if (ma5All[i] > maxP) maxP = ma5All[i];
            if (ma5All[i] < minP) minP = ma5All[i];
            if (ma5All[i] > 0 && ma5All[i] < minPosP) minPosP = ma5All[i];
          }
          if (ma20All[i] !== null) {
            if (ma20All[i] > maxP) maxP = ma20All[i];
            if (ma20All[i] < minP) minP = ma20All[i];
            if (ma20All[i] > 0 && ma20All[i] < minPosP) minPosP = ma20All[i];
          }
        }
      }
      if (this.timeframe === 'intraday' && this.prevClose > 0) {
        if (this.prevClose > maxP) maxP = this.prevClose;
        if (this.prevClose < minP) minP = this.prevClose;
        if (this.prevClose < minPosP) minPosP = this.prevClose;
      }
      if (this.showPositions) {
        for (let i = 0; i < this.positions.length; i++) {
          const ep = this.positions[i].entryPrice;
          if (ep > 0) {
            // Only expand slightly if close to visible range so scale doesn't get crushed
            if (Math.abs(ep - (minP + maxP) * 0.5) / ((minP + maxP) * 0.5) < 0.25) {
              if (ep > maxP) maxP = ep;
              if (ep < minP) minP = ep;
              if (ep < minPosP) minPosP = ep;
            }
          }
        }
      }
      if (!Number.isFinite(minP) || !Number.isFinite(maxP)) {
        ctx.restore();
        return;
      }

      const rawRatio = minPosP > 0 && Number.isFinite(minPosP) && maxP > 0 ? maxP / minPosP : 1;
      const useLog = this.logScale && minPosP > 0 && Number.isFinite(minPosP) && maxP > 0;
      const logRecommended = !useLog && this.timeframe !== 'intraday' && rawRatio >= 8;
      if (logRecommended !== this._lastLogRec) {
        this._lastLogRec = logRecommended;
        if (this.callbacks.onLogRecommended) this.callbacks.onLogRecommended(logRecommended, rawRatio);
      }

      let lnMin = 0;
      let lnMax = 1;
      if (useLog) {
        lnMin = Math.log(Math.max(minPosP, 1e-9));
        lnMax = Math.log(Math.max(maxP, 1e-9));
        const lnSpan = Math.max(lnMax - lnMin, 0.004);
        lnMin -= lnSpan * 0.08;
        lnMax += lnSpan * 0.08;
      } else {
        const pSpan = Math.max(maxP - minP, maxP * 0.002, 0.0002);
        minP -= pSpan * 0.08;
        maxP += pSpan * 0.08;
      }

      function priceToY(p) {
        if (useLog) {
          const lp = Math.log(Math.max(p, 1e-9));
          return priceTop + ((lnMax - lp) / (lnMax - lnMin)) * priceH;
        }
        return priceTop + ((maxP - p) / (maxP - minP)) * priceH;
      }
      function yToPrice(y) {
        const frac = Math.max(-0.5, Math.min(1.5, (y - priceTop) / priceH));
        if (useLog) {
          return Math.exp(lnMax - frac * (lnMax - lnMin));
        }
        return maxP - frac * (maxP - minP);
      }
      function idxToX(localIdx) {
        return padLeft + ((localIdx + 0.5) / slotCount) * plotW;
      }

      // Draw horizontal grid & price labels
      ctx.strokeStyle = colors.grid;
      ctx.lineWidth = 1;
      ctx.font = '10px Consolas, monospace';
      ctx.fillStyle = colors.axisText;
      ctx.textAlign = 'left';
      const gridRows = 5;
      for (let g = 0; g <= gridRows; g++) {
        const y = Math.round(priceTop + (priceH * g) / gridRows) + 0.5;
        const val = useLog
          ? Math.exp(lnMax - ((lnMax - lnMin) * g) / gridRows)
          : maxP - ((maxP - minP) * g) / gridRows;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(w - padRight, y);
        ctx.stroke();
        ctx.fillText(fmtPrice(val, priceDecimals), w - padRight + 5, y + 3);
      }

      // Separator between price & volume
      if (this.showVol) {
        ctx.strokeStyle = '#232c3d';
        ctx.beginPath();
        ctx.moveTo(padLeft, Math.round(volTop) + 0.5);
        ctx.lineTo(w - padRight, Math.round(volTop) + 0.5);
        ctx.stroke();
      }

      // Draw X-axis vertical grid & labels (prevent left/right edge clipping)
      const labelStep = Math.max(1, Math.floor(sliceLen / 6));
      ctx.fillStyle = colors.axisText;
      let lastLabelRight = -Infinity;
      for (let local = 0; local < sliceLen; local += labelStep) {
        const x = Math.round(idxToX(local)) + 0.5;
        ctx.strokeStyle = colors.grid;
        ctx.beginPath();
        ctx.moveTo(x, priceTop);
        ctx.lineTo(x, volBottom);
        ctx.stroke();
        const bar = bars[startIdx + local];
        if (bar && bar.label) {
          const textW = ctx.measureText(bar.label).width;
          const halfW = textW * 0.5;
          let drawX = x;
          let align = 'center';
          if (x - halfW < padLeft) {
            drawX = padLeft;
            align = 'left';
          } else if (x + halfW > w - padRight) {
            drawX = w - padRight;
            align = 'right';
          }
          const leftEdge = align === 'left' ? drawX : align === 'right' ? drawX - textW : drawX - halfW;
          const rightEdge = leftEdge + textW;
          if (leftEdge >= lastLabelRight + 8) {
            ctx.textAlign = align;
            ctx.fillText(bar.label, drawX, h - 6);
            lastLabelRight = rightEdge;
          }
        }
      }

      // Draw prevClose reference line in intraday mode
      if (this.timeframe === 'intraday' && this.prevClose > 0) {
        const py = Math.round(priceToY(this.prevClose)) + 0.5;
        ctx.save();
        ctx.strokeStyle = '#475569';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(padLeft, py);
        ctx.lineTo(w - padRight, py);
        ctx.stroke();
        ctx.restore();
      }

      // Draw candles or intraday line + volume bars
      const candleW = Math.max(1.4, Math.min(26, (plotW / slotCount) * 0.68));

      if (this.timeframe === 'intraday') {
        // Area + crisp line for 分时
        ctx.save();
        ctx.beginPath();
        for (let local = 0; local < sliceLen; local++) {
          const b = bars[startIdx + local];
          const x = idxToX(local);
          const y = priceToY(b.close);
          if (local === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = colors.line;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Gradient fill
        if (sliceLen > 1) {
          ctx.lineTo(idxToX(sliceLen - 1), priceBottom);
          ctx.lineTo(idxToX(0), priceBottom);
          ctx.closePath();
          const grad = ctx.createLinearGradient(0, priceTop, 0, priceBottom);
          grad.addColorStop(0, 'rgba(96, 165, 250, 0.24)');
          grad.addColorStop(1, 'rgba(96, 165, 250, 0.01)');
          ctx.fillStyle = grad;
          ctx.fill();
        }
        ctx.restore();

        // Volume bars
        if (this.showVol) {
          const vw = Math.max(1, (plotW / slotCount) * 0.65);
          for (let local = 0; local < sliceLen; local++) {
            const b = bars[startIdx + local];
            const isUp = b.close >= b.open;
            const vh = (b.volume / maxV) * (volH - 4);
            const x = idxToX(local) - vw / 2;
            ctx.fillStyle = isUp ? colors.up : colors.down;
            ctx.globalAlpha = 0.65;
            ctx.fillRect(x, volBottom - vh, vw, vh);
          }
          ctx.globalAlpha = 1;
        }
      } else {
        // Candlesticks (adaptive width + batched volume pass for smooth 60fps across 130-year spans)
        const effCandleW = Math.max(1, candleW);
        const halfCW = effCandleW * 0.5;
        ctx.lineWidth = 1;
        for (let local = 0; local < sliceLen; local++) {
          const b = bars[startIdx + local];
          const x = idxToX(local);
          const isUp = b.close >= b.open;
          const col = isUp ? colors.up : colors.down;
          const yO = priceToY(b.open);
          const yC = priceToY(b.close);
          const yH = priceToY(b.high);
          const yL = priceToY(b.low);

          // Wick
          ctx.strokeStyle = col;
          ctx.beginPath();
          const rx = Math.round(x) + 0.5;
          ctx.moveTo(rx, yH);
          ctx.lineTo(rx, yL);
          ctx.stroke();

          // Body
          const bodyTop = Math.min(yO, yC);
          const bodyH = Math.max(1.2, Math.abs(yC - yO));
          ctx.fillStyle = col;
          ctx.fillRect(x - halfCW, bodyTop, effCandleW, bodyH);
        }

        // Batched volume bars (avoids per-bar globalAlpha state thrash)
        if (this.showVol) {
          ctx.globalAlpha = 0.58;
          for (let local = 0; local < sliceLen; local++) {
            const b = bars[startIdx + local];
            const x = idxToX(local);
            const vh = (b.volume / maxV) * (volH - 4);
            ctx.fillStyle = b.close >= b.open ? colors.up : colors.down;
            ctx.fillRect(x - halfCW, volBottom - vh, effCandleW, vh);
          }
          ctx.globalAlpha = 1;
        }
      }

      // Draw MA5 & MA20
      if (this.showMA) {
        const drawLine = function (arr, stroke) {
          ctx.save();
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          let started = false;
          for (let local = 0; local < sliceLen; local++) {
            const v = arr[startIdx + local];
            if (v === null) continue;
            const x = idxToX(local);
            const y = priceToY(v);
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              ctx.lineTo(x, y);
            }
          }
          ctx.stroke();
          ctx.restore();
        };
        drawLine(ma5All, colors.ma5);
        drawLine(ma20All, colors.ma20);
      }

      // Draw open position entry price horizontal lines
      if (this.showPositions && this.positions.length > 0) {
        ctx.save();
        ctx.font = '10px Consolas, monospace';
        for (let i = 0; i < this.positions.length; i++) {
          const p = this.positions[i];
          const py = Math.round(priceToY(p.entryPrice)) + 0.5;
          if (py < priceTop || py > priceBottom) continue;
          const col = p.side === 'long' ? colors.up : colors.down;
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([5, 3]);
          ctx.beginPath();
          ctx.moveTo(padLeft, py);
          ctx.lineTo(w - padRight, py);
          ctx.stroke();

          ctx.setLineDash([]);
          const tagText = (p.side === 'long' ? '多 ' : '空 ') + p.leverage + 'x @ ' + fmtPrice(p.entryPrice, priceDecimals);
          const tw = ctx.measureText(tagText).width + 10;
          ctx.fillStyle = col;
          ctx.fillRect(padLeft + 4, py - 9, tw, 16);
          ctx.fillStyle = '#fff';
          ctx.textAlign = 'left';
          ctx.fillText(tagText, padLeft + 9, py + 2);
        }
        ctx.restore();
      }

      // Draw news markers along bottom of price pane
      this._newsMarkers = [];
      if (this.showNews && sliceLen > 0) {
        const relNews = this._filterRelevantNews();
        const isMultiDay =
          this.timeframe === '1d' ||
          this.timeframe === '1w' ||
          this.timeframe === '1M' ||
          this.timeframe === '1Y' ||
          this.timeframe === 'all';
        const firstVis = bars[startIdx];
        const lastVis = bars[endIdx - 1];
        const visMinDay = firstVis.startDayIndex !== undefined ? firstVis.startDayIndex : firstVis.dayIndex;
        const visMaxDay = lastVis.endDayIndex !== undefined ? lastVis.endDayIndex : lastVis.dayIndex;

        // Collect best (highest severity, then latest) news per visible bar slot
        const bucketMap = Object.create(null);
        for (let i = relNews.length - 1; i >= 0; i--) {
          const n = relNews[i];
          if (n.dayIndex < visMinDay || n.dayIndex > visMaxDay) continue;
          let matchLocal = -1;
          if (isMultiDay) {
            // Binary search visible bars by [startDayIndex, endDayIndex]
            let lo = 0;
            let hi = sliceLen - 1;
            while (lo <= hi) {
              const mid = (lo + hi) >> 1;
              const b = bars[startIdx + mid];
              const sDay = b.startDayIndex !== undefined ? b.startDayIndex : b.dayIndex;
              const eDay = b.endDayIndex !== undefined ? b.endDayIndex : b.dayIndex;
              if (n.dayIndex < sDay) hi = mid - 1;
              else if (n.dayIndex > eDay) lo = mid + 1;
              else {
                matchLocal = mid;
                break;
              }
            }
          } else {
            // Intraday / 1m / 5m / 15m / 60m
            for (let local = sliceLen - 1; local >= 0; local--) {
              const b = bars[startIdx + local];
              if (b.dayIndex !== n.dayIndex) continue;
              const stepM = b.bucketMinutes || 1;
              if (n.tickOfDay >= b.tickOfDay && n.tickOfDay < b.tickOfDay + stepM) {
                matchLocal = local;
                break;
              }
            }
          }
          if (matchLocal >= 0) {
            const existing = bucketMap[matchLocal];
            if (!existing) {
              bucketMap[matchLocal] = { local: matchLocal, news: n, count: 1 };
            } else {
              existing.count++;
              if (n.severity > existing.news.severity) {
                existing.news = n;
              }
            }
          }
        }

        const keys = Object.keys(bucketMap);
        for (let k = 0; k < keys.length; k++) {
          const entry = bucketMap[keys[k]];
          const n = entry.news;
          const mx = idxToX(entry.local);
          const my = priceBottom - 9;
          this._newsMarkers.push({ x: mx, y: my, news: n, count: entry.count });
          ctx.save();
          ctx.beginPath();
          ctx.arc(mx, my, n.isBreaking ? 4.8 : 3.5, 0, Math.PI * 2);
          ctx.fillStyle = n.isBreaking ? '#ef4444' : n.sentiment >= 0 ? '#f59e0b' : '#a855f7';
          ctx.fill();
          ctx.strokeStyle = '#0b0e14';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.restore();
        }
      }

      // Draw latest price horizontal line + right-axis price pill
      const lastBar = rawBars[rawBars.length - 1];
      if (lastBar) {
        const ly = Math.round(priceToY(lastBar.close)) + 0.5;
        if (ly >= priceTop && ly <= priceBottom) {
          const lastCol = lastBar.close >= lastBar.open ? colors.up : colors.down;
          ctx.save();
          ctx.strokeStyle = lastCol;
          ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(padLeft, ly);
          ctx.lineTo(w - padRight, ly);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = lastCol;
          ctx.fillRect(w - padRight + 1, ly - 8, padRight - 2, 16);
          ctx.fillStyle = '#fff';
          ctx.font = 'bold 10px Consolas, monospace';
          ctx.textAlign = 'left';
          ctx.fillText(fmtPrice(lastBar.close, priceDecimals), w - padRight + 5, ly + 3);
          ctx.restore();
        }
      }

      // Draw subtle top-left listing metadata & wide-range LOG hint badge
      if (this.symbolMeta) {
        const isFict = !!this.symbolMeta.isFictional;
        const metaParts = [];
        if (isFict) {
          metaParts.push('完全虚构');
        }
        if (this.symbolMeta.listedDate) {
          metaParts.push((this.symbolMeta.type === 'stock' ? '上市: ' : '基准: ') + this.symbolMeta.listedDate);
        }
        if (!isFict && this.symbolMeta.realCounterpart) {
          metaParts.push('原型: ' + this.symbolMeta.realCounterpart);
        }
        if (metaParts.length > 0 || logRecommended) {
          ctx.save();
          ctx.font = '10px Consolas, "PingFang SC", "Microsoft YaHei", monospace';
          let curX = padLeft + 5;
          const badgeY = priceTop + 3;
          const badgeH = 17;
          if (metaParts.length > 0) {
            const metaText = metaParts.join(' · ');
            const tw = ctx.measureText(metaText).width + 12;
            if (curX + tw < w - padRight - 8) {
              ctx.fillStyle = isFict ? 'rgba(20, 45, 58, 0.84)' : 'rgba(17, 22, 31, 0.78)';
              ctx.strokeStyle = isFict ? 'rgba(45, 212, 191, 0.48)' : 'rgba(59, 130, 246, 0.28)';
              ctx.lineWidth = 1;
              ctx.fillRect(curX, badgeY, tw, badgeH);
              ctx.strokeRect(curX + 0.5, badgeY + 0.5, tw - 1, badgeH - 1);
              ctx.fillStyle = isFict ? '#99f6e4' : '#9aa7bd';
              ctx.textAlign = 'left';
              ctx.fillText(metaText, curX + 6, badgeY + 12);
              curX += tw + 6;
            }
          }
          if (logRecommended) {
            const ratioLabel = rawRatio >= 10000
              ? (rawRatio / 1000).toFixed(1) + 'k×'
              : rawRatio >= 100
              ? Math.round(rawRatio) + '×'
              : rawRatio.toFixed(1) + '×';
            const hintText = '跨度 ' + ratioLabel + ' · 点击开启「对数」';
            const hw = ctx.measureText(hintText).width + 12;
            if (curX + hw < w - padRight - 8) {
              ctx.fillStyle = 'rgba(168, 85, 247, 0.24)';
              ctx.strokeStyle = 'rgba(192, 132, 252, 0.70)';
              ctx.lineWidth = 1;
              ctx.fillRect(curX, badgeY, hw, badgeH);
              ctx.strokeRect(curX + 0.5, badgeY + 0.5, hw - 1, badgeH - 1);
              ctx.fillStyle = '#e9d5ff';
              ctx.textAlign = 'left';
              ctx.fillText(hintText, curX + 6, badgeY + 12);
              this._logHintRect = { x: curX, y: badgeY, w: hw, h: badgeH };
            }
          }
          ctx.restore();
        }
      }

      // Draw Crosshair & check news marker hover
      let hoveredBar = null;
      let hoveredIdx = -1;
      let hoveredMA5 = null;
      let hoveredMA20 = null;
      let hitMarker = null;

      if (this.mouseX >= padLeft && this.mouseX <= w - padRight && this.mouseY >= priceTop && this.mouseY <= volBottom) {
        // Check news marker hit first
        for (let i = 0; i < this._newsMarkers.length; i++) {
          const m = this._newsMarkers[i];
          const dx = this.mouseX - m.x;
          const dy = this.mouseY - m.y;
          if (dx * dx + dy * dy <= 100) {
            hitMarker = m;
            break;
          }
        }

        const localFloat = ((this.mouseX - padLeft) / plotW) * slotCount - 0.5;
        const localIdx = Math.max(0, Math.min(sliceLen - 1, Math.round(localFloat)));
        const snapX = Math.round(idxToX(localIdx)) + 0.5;
        const snapY = Math.round(this.mouseY) + 0.5;
        hoveredIdx = startIdx + localIdx;
        hoveredBar = bars[hoveredIdx];
        hoveredMA5 = ma5All ? ma5All[hoveredIdx] : null;
        hoveredMA20 = ma20All ? ma20All[hoveredIdx] : null;

        ctx.save();
        ctx.strokeStyle = colors.crosshair;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(snapX, priceTop);
        ctx.lineTo(snapX, volBottom);
        ctx.moveTo(padLeft, snapY);
        ctx.lineTo(w - padRight, snapY);
        ctx.stroke();
        ctx.setLineDash([]);

        // Price pill on Y axis
        if (this.mouseY <= priceBottom) {
          const hoverPrice = yToPrice(this.mouseY);
          ctx.fillStyle = '#334155';
          ctx.fillRect(w - padRight + 1, snapY - 8, padRight - 2, 16);
          ctx.fillStyle = '#fff';
          ctx.font = '10px Consolas, monospace';
          ctx.textAlign = 'left';
          ctx.fillText(fmtPrice(hoverPrice, priceDecimals), w - padRight + 5, snapY + 3);
        }

        // Date/time pill on X axis
        if (hoveredBar && hoveredBar.label) {
          ctx.font = '10px Consolas, monospace';
          const tw = ctx.measureText(hoveredBar.label).width + 10;
          const bx = Math.max(padLeft, Math.min(w - padRight - tw, snapX - tw / 2));
          ctx.fillStyle = '#334155';
          ctx.fillRect(bx, volBottom + 2, tw, 16);
          ctx.fillStyle = '#fff';
          ctx.textAlign = 'center';
          ctx.fillText(hoveredBar.label, bx + tw / 2, volBottom + 13);
        }
        ctx.restore();
      }

      if (hitMarker) this._showNewsTooltip(hitMarker);
      else this._hideNewsTooltip();

      if (this.callbacks.onHoverBar) {
        const displayBar = hoveredBar || lastBar;
        const displayMA5 = hoveredBar ? hoveredMA5 : (rawMA5 && rawBars.length > 0 ? rawMA5[rawBars.length - 1] : null);
        const displayMA20 = hoveredBar ? hoveredMA20 : (rawMA20 && rawBars.length > 0 ? rawMA20[rawBars.length - 1] : null);
        this.callbacks.onHoverBar(
          displayBar,
          displayMA5,
          displayMA20,
          {
            timeframe: this.timeframe,
            firstBar: rawBars[0],
            lastBar: lastBar,
            barCount: rawBars.length,
            downsampled: view.downsampled
          }
        );
      }

      ctx.restore();
    }
  }

  TerminalChart.fmtPrice = fmtPrice;
  TerminalChart.fmtVol = fmtVol;
  SIM.TerminalChart = TerminalChart;
})(typeof window !== 'undefined' ? window : globalThis);
