(function (root) {
  'use strict';
  const SIM = (root.SIM = root.SIM || {});

  function fmtMoney(v) {
    if (!Number.isFinite(v)) return '--';
    return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtPrice(v, decimals) {
    if (!Number.isFinite(v)) return '--';
    if (decimals !== undefined && decimals !== null) return v.toFixed(decimals);
    if (v >= 1000) return v.toFixed(2);
    if (v >= 10) return v.toFixed(2);
    return v.toFixed(3);
  }

  function fmtVol(v) {
    if (!Number.isFinite(v)) return '--';
    if (v >= 1e8) return (v / 1e8).toFixed(2) + '亿';
    if (v >= 1e4) return (v / 1e4).toFixed(1) + '万';
    return String(Math.round(v));
  }

  function fmtSign(v, decimals) {
    if (!Number.isFinite(v)) return '--';
    const d = decimals === undefined ? 2 : decimals;
    return (v >= 0 ? '+' : '') + v.toFixed(d);
  }

  function clsDir(v) {
    if (v > 1e-9) return 'up';
    if (v < -1e-9) return 'down';
    return 'flat';
  }

  function buildSparklineSVG(bars, colorClass) {
    if (!bars || bars.length < 2) return '';
    const pts = bars.slice(-24);
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const c = pts[i].close;
      if (c < min) min = c;
      if (c > max) max = c;
    }
    const span = Math.max(max - min, 1e-6);
    const coords = [];
    for (let i = 0; i < pts.length; i++) {
      const x = ((i / (pts.length - 1)) * 30 + 1).toFixed(1);
      const y = (13 - ((pts[i].close - min) / span) * 11).toFixed(1);
      coords.push(x + ',' + y);
    }
    const stroke = colorClass === 'up' ? 'var(--up)' : colorClass === 'down' ? 'var(--down)' : 'var(--text-2)';
    return (
      '<svg class="wl-spark" viewBox="0 0 32 14" preserveAspectRatio="none">' +
      '<polyline fill="none" stroke="' + stroke + '" stroke-width="1.2" points="' + coords.join(' ') + '" />' +
      '</svg>'
    );
  }

  class TerminalUI {
    constructor(controller) {
      this.ctrl = controller;
      this.selectedSymbol = 'NQX';
      this.timeframe = '1d';
      this.orderSide = 'long';
      this.orderType = 'market';
      this.qtyMode = 'notional';
      this.leverage = 5;

      // Watchlist state
      this.wlFilter = 'all';
      this.wlGrouped = true;
      this.wlSortKey = null;
      this.wlSortDir = -1;
      this._wlHovering = false;

      // Bottom panel state
      this.activeBottomTab = 'positions';
      this.newsFilter = 'all';

      // Settings
      this.colorScheme = 'western'; // 'cn' (红涨绿跌) | 'western' (绿涨红跌)
      this.autoPauseBreaking = false;
      this._selectedCapital = 100000;
      this._disclaimerForced = false;
      this._helpMarketsBuilt = false;

      // Persistent DOM caches (prevents innerHTML destruction from swallowing clicks)
      this._prevPrices = Object.create(null);
      this._flashTimes = Object.create(null);
      this._tickerNodes = Object.create(null);
      this._wlNodes = Object.create(null);
      this._wlBoardRows = Object.create(null);
      this._wlOrderKey = '';
      this._lastSparkDay = -1;
      this._lastSparkTime = 0;
      this._obAskNodes = [];
      this._obBidNodes = [];
      this._tapeNodes = [];
      this._tapeEmptyEl = null;
      this._posNodes = new Map();
      this._posEmptyRow = null;
      this._fundValueNodes = [];
      this._lastOrdersSig = null;
      this._lastTradesSig = null;
      this._lastNewsSig = null;
      this._lastCalSig = null;
      this._lastMarqueeId = null;

      this._cacheElements();
      this._initChart();
      this._initStaticPools();
      this._bindUIEvents();
      this._initResizer();
    }

    getDecimals(sym) {
      const m = this.ctrl && this.ctrl.market;
      const meta = m && m.instrumentMap ? m.instrumentMap[sym] : null;
      return meta && meta.decimals !== undefined ? meta.decimals : 2;
    }

    fp(sym, v) {
      return fmtPrice(v, this.getDecimals(sym));
    }

    resetCaches() {
      this._prevPrices = Object.create(null);
      this._flashTimes = Object.create(null);
      this._tickerNodes = Object.create(null);
      this.el.indexTickerList.innerHTML = '';
      this._wlNodes = Object.create(null);
      this._wlBoardRows = Object.create(null);
      this._wlOrderKey = '';
      this.el.watchlistBody.innerHTML = '';
      this._lastSparkDay = -1;
      this._lastSparkTime = 0;
      this._posNodes.clear();
      this.el.positionsBody.innerHTML = '';
      this._lastOrdersSig = null;
      this._lastTradesSig = null;
      this._lastNewsSig = null;
      this._lastCalSig = null;
      this._lastMarqueeId = null;
      this._helpMarketsBuilt = false;
      this.syncLeverageCap(false);
    }

    _cacheElements() {
      const $ = function (id) { return document.getElementById(id); };
      this.el = {
        indexTickerList: $('index-ticker-list'),
        newsMarquee: $('news-marquee'),
        marqueeText: $('marquee-text'),
        clockDatetime: $('clock-datetime'),
        marketStatusPill: $('market-status-pill'),
        btnPause: $('btn-pause'),
        btnFastEod: $('btn-fast-eod'),
        hdrEquity: $('hdr-equity'),
        hdrAvail: $('hdr-avail'),
        hdrUpnl: $('hdr-upnl'),
        hdrMarginLvl: $('hdr-margin-lvl'),
        hdrMarginBar: $('hdr-margin-bar'),
        marginAlertBadge: $('margin-alert-badge'),
        hdrFrx: $('hdr-frx'),
        watchlistBody: $('watchlist-body'),
        btnWlGroup: $('btn-wl-group'),

        qSymbol: $('q-symbol'),
        qName: $('q-name'),
        qTag: $('q-tag'),
        qHaltBadge: $('q-halt-badge'),
        qPrice: $('q-price'),
        qChange: $('q-change'),
        qChangepct: $('q-changepct'),
        qTraits: $('q-traits'),
        qOpen: $('q-open'),
        qHigh: $('q-high'),
        qLow: $('q-low'),
        qPrev: $('q-prev'),
        qVol: $('q-vol'),
        qBidask: $('q-bidask'),
        chartOhlcReadout: $('chart-ohlc-readout'),
        chartCanvas: $('main-chart'),
        chartNewsTooltip: $('chart-news-tooltip'),

        obAsks: $('orderbook-asks'),
        obMid: $('orderbook-mid'),
        obBids: $('orderbook-bids'),
        tapeList: $('tape-list'),

        tabSideLong: $('tab-side-long'),
        tabSideShort: $('tab-side-short'),
        rowLimitPrice: $('row-limit-price'),
        inpLimitPrice: $('inp-limit-price'),
        lblAmount: $('lbl-amount'),
        inpAmount: $('inp-amount'),
        lblLevCap: $('lbl-lev-cap'),
        lblLevVal: $('lbl-leverage-val'),
        inpLevSlider: $('inp-lev-slider'),
        inpSl: $('inp-sl'),
        inpTp: $('inp-tp'),
        prevPrice: $('prev-price'),
        prevNotional: $('prev-notional'),
        prevMargin: $('prev-margin'),
        prevFee: $('prev-fee'),
        prevLiq: $('prev-liq'),
        btnSubmitOrder: $('btn-submit-order'),
        orderFeedback: $('order-feedback'),

        bottomPanel: $('bottom-panel'),
        bottomResizer: $('bottom-resizer'),
        cntPos: $('cnt-pos'),
        cntOrd: $('cnt-ord'),
        cntNews: $('cnt-news'),
        newsFilterBar: $('news-filter-bar'),
        btnCloseAll: $('btn-close-all'),
        positionsBody: $('positions-body'),
        ordersBody: $('orders-body'),
        tradesBody: $('trades-body'),
        fundsGrid: $('funds-grid'),
        newsList: $('news-list'),
        calendarBody: $('calendar-body'),

        sbConnDot: $('sb-conn-dot'),
        sbConnText: $('sb-conn-text'),
        sbClock: $('sb-clock'),
        sbDay: $('sb-day'),
        sbSeed: $('sb-seed'),
        sbSpeed: $('sb-speed'),

        toastContainer: $('toast-container'),
        helpModal: $('help-modal'),
        helpModalTitle: $('help-modal-title'),
        btnHelpClose: $('btn-help-close'),
        btnHelpOk: $('btn-help-ok'),
        btnDisclaimerAgree: $('btn-disclaimer-agree'),
        helpMarketsBody: $('help-markets-body'),
        settingsModal: $('settings-modal'),
        newgameModal: $('newgame-modal'),
        ngSeed: $('ng-seed'),
        setAutopause: $('set-autopause'),
        setColorCn: $('set-color-cn'),
        setColorWest: $('set-color-west'),

        liqOverlay: $('liquidation-overlay'),
        liqBankruptBadge: $('liq-bankrupt-badge'),
        liqStats: $('liq-stats'),
        liqNewsHeadline: $('liq-news-headline'),
        liqNewsBody: $('liq-news-body')
      };
    }

    _initChart() {
      const self = this;
      this.chart = new SIM.TerminalChart(this.el.chartCanvas, this.el.chartNewsTooltip, {
        onHoverBar: function (bar, ma5, ma20) {
          if (!bar) {
            self.el.chartOhlcReadout.innerHTML = '';
            return;
          }
          const dec = self.getDecimals(self.selectedSymbol);
          const chg = bar.open > 0 ? ((bar.close - bar.open) / bar.open) * 100 : 0;
          const dc = clsDir(bar.close - bar.open);
          let html =
            '<span>' + (bar.label || '') + '</span> ' +
            '开:<b class="' + dc + '">' + fmtPrice(bar.open, dec) + '</b> ' +
            '高:<b class="' + dc + '">' + fmtPrice(bar.high, dec) + '</b> ' +
            '低:<b class="' + dc + '">' + fmtPrice(bar.low, dec) + '</b> ' +
            '收:<b class="' + dc + '">' + fmtPrice(bar.close, dec) + '</b> ' +
            '(' + fmtSign(chg, 2) + '%) 量:' + fmtVol(bar.volume);
          if (ma5 !== null && ma5 !== undefined) html += ' <span style="color:#f59e0b">MA5:' + fmtPrice(ma5, dec) + '</span>';
          if (ma20 !== null && ma20 !== undefined) html += ' <span style="color:#06b6d4">MA20:' + fmtPrice(ma20, dec) + '</span>';
          self.el.chartOhlcReadout.innerHTML = html;
        }
      });
    }

    _initStaticPools() {
      // 1. Pre-create 5 ask + 5 bid persistent orderbook rows
      const askLabels = ['卖五', '卖四', '卖三', '卖二', '卖一'];
      const bidLabels = ['买一', '买二', '买三', '买四', '买五'];
      this.el.obAsks.innerHTML = '';
      this.el.obBids.innerHTML = '';
      this._obAskNodes = [];
      this._obBidNodes = [];

      for (let i = 0; i < 5; i++) {
        const row = document.createElement('div');
        row.className = 'ob-row ask mono';
        row.innerHTML =
          '<div class="ob-bar" style="width:0%"></div>' +
          '<span class="ob-lvl">' + askLabels[i] + '</span>' +
          '<span class="ob-price down">--</span>' +
          '<span class="ob-size">--</span>';
        this.el.obAsks.appendChild(row);
        this._obAskNodes.push({
          row: row,
          bar: row.querySelector('.ob-bar'),
          price: row.querySelector('.ob-price'),
          size: row.querySelector('.ob-size')
        });
      }

      for (let i = 0; i < 5; i++) {
        const row = document.createElement('div');
        row.className = 'ob-row bid mono';
        row.innerHTML =
          '<div class="ob-bar" style="width:0%"></div>' +
          '<span class="ob-lvl">' + bidLabels[i] + '</span>' +
          '<span class="ob-price up">--</span>' +
          '<span class="ob-size">--</span>';
        this.el.obBids.appendChild(row);
        this._obBidNodes.push({
          row: row,
          bar: row.querySelector('.ob-bar'),
          price: row.querySelector('.ob-price'),
          size: row.querySelector('.ob-size')
        });
      }

      // 2. Pre-create persistent 28-row Time & Sales tape pool
      this.el.tapeList.innerHTML = '';
      this._tapeNodes = [];
      const emptyEl = document.createElement('div');
      emptyEl.className = 'tape-row';
      emptyEl.innerHTML = '<span class="tape-time">暂无成交</span>';
      this.el.tapeList.appendChild(emptyEl);
      this._tapeEmptyEl = emptyEl;

      for (let i = 0; i < 28; i++) {
        const row = document.createElement('div');
        row.className = 'tape-row hidden';
        row.innerHTML =
          '<span class="tape-time"></span>' +
          '<span class="tape-price"></span>' +
          '<span class="tape-vol"></span>';
        this.el.tapeList.appendChild(row);
        this._tapeNodes.push({
          row: row,
          time: row.querySelector('.tape-time'),
          price: row.querySelector('.tape-price'),
          vol: row.querySelector('.tape-vol')
        });
      }

      // 3. Pre-create persistent 12-card Funds grid
      const fundLabels = [
        '初始资金',
        '账户总权益',
        '现金余额',
        '未实现盈亏',
        '已用保证金',
        '维持保证金红线 (50%)',
        '可用保证金',
        '峰值权益 / 最大回撤',
        '累计已实现盈亏',
        '平仓次数 / 胜率',
        '累计手续费',
        '累计隔夜融资利息'
      ];
      this.el.fundsGrid.innerHTML = '';
      this._fundValueNodes = [];
      for (let i = 0; i < fundLabels.length; i++) {
        const card = document.createElement('div');
        card.className = 'fund-card';
        card.innerHTML = '<div class="fund-card-l">' + fundLabels[i] + '</div><div class="fund-card-v">--</div>';
        this.el.fundsGrid.appendChild(card);
        this._fundValueNodes.push(card.querySelector('.fund-card-v'));
      }

      // 4. Persistent empty row for positions table
      const emptyPos = document.createElement('tr');
      emptyPos.className = 'empty-row';
      emptyPos.innerHTML = '<td colspan="12">当前无持仓 — 在右侧下单面板选择标的与杠杆开仓，或按 B/S 快捷下单</td>';
      this._posEmptyRow = emptyPos;
    }

    _bindUIEvents() {
      const self = this;

      // Speed controls & Pause/Resume toggle
      this.el.btnPause.addEventListener('click', function () {
        self.ctrl.togglePause();
      });
      document.querySelectorAll('.speed-btn[data-speed]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const spd = Number(btn.getAttribute('data-speed'));
          self.ctrl.setSpeed(spd);
        });
      });
      this.el.btnFastEod.addEventListener('click', function () {
        self.ctrl.fastForwardToClose();
      });

      // Delegated click for top index ticker strip (never destroyed on tick!)
      this.el.indexTickerList.addEventListener('click', function (e) {
        const chip = e.target.closest('.ticker-chip');
        if (!chip) return;
        const sym = chip.getAttribute('data-sym');
        if (sym) self.selectSymbol(sym);
      });

      // Marquee click -> switch to news tab
      this.el.newsMarquee.addEventListener('click', function () {
        self.switchBottomTab('news');
      });

      // Watchlist hover tracking (prevents live sort jumping under cursor before click)
      this.el.watchlistBody.addEventListener('mouseenter', function () {
        self._wlHovering = true;
      });
      this.el.watchlistBody.addEventListener('mouseleave', function () {
        self._wlHovering = false;
      });

      // Delegated click for watchlist rows
      this.el.watchlistBody.addEventListener('click', function (e) {
        const tr = e.target.closest('tr[data-sym]');
        if (!tr) return;
        const sym = tr.getAttribute('data-sym');
        if (sym) self.selectSymbol(sym);
      });

      // Watchlist filters & grouping
      document.querySelectorAll('[data-wl-filter]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          document.querySelectorAll('[data-wl-filter]').forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          self.wlFilter = btn.getAttribute('data-wl-filter');
          self._wlOrderKey = '';
          self.renderWatchlist(true);
        });
      });
      this.el.btnWlGroup.classList.add('active');
      this.el.btnWlGroup.addEventListener('click', function () {
        self.wlGrouped = !self.wlGrouped;
        self.el.btnWlGroup.classList.toggle('active', self.wlGrouped);
        if (self.wlGrouped) {
          self.wlSortKey = null;
          document.querySelectorAll('#watchlist-table th').forEach(function (th) {
            th.classList.remove('sort-asc', 'sort-desc');
          });
        }
        self._wlOrderKey = '';
        self.renderWatchlist(true);
      });

      // Watchlist column header sorting
      document.querySelectorAll('#watchlist-table th.sortable').forEach(function (th) {
        th.addEventListener('click', function () {
          const key = th.getAttribute('data-sort');
          self.wlGrouped = false;
          self.el.btnWlGroup.classList.remove('active');
          if (self.wlSortKey === key) {
            self.wlSortDir *= -1;
          } else {
            self.wlSortKey = key;
            self.wlSortDir = key === 'symbol' ? 1 : -1;
          }
          document.querySelectorAll('#watchlist-table th').forEach(function (h) {
            h.classList.remove('sort-asc', 'sort-desc');
          });
          th.classList.add(self.wlSortDir > 0 ? 'sort-asc' : 'sort-desc');
          self._wlOrderKey = '';
          self.renderWatchlist(true);
        });
      });

      // Delegated click for 5-level Order Book -> fill limit price
      const handleObClick = function (e) {
        const row = e.target.closest('.ob-row');
        if (!row) return;
        const p = row.getAttribute('data-p');
        if (!p) return;
        document.querySelectorAll('[data-otype]').forEach(function (b) {
          b.classList.toggle('active', b.getAttribute('data-otype') === 'limit');
        });
        self.orderType = 'limit';
        self.el.rowLimitPrice.classList.remove('hidden');
        self.el.inpLimitPrice.value = p;
        self.el.inpLimitPrice.classList.remove('input-flash');
        void self.el.inpLimitPrice.offsetWidth;
        self.el.inpLimitPrice.classList.add('input-flash');
        self.showOrderFeedback('已切换限价单并填入价格 ' + p, true);
        self.renderOrderPreview();
      };
      this.el.obAsks.addEventListener('click', handleObClick);
      this.el.obBids.addEventListener('click', handleObClick);

      // Chart timeframe & indicator toggles
      document.querySelectorAll('.tf-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          document.querySelectorAll('.tf-btn').forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          self.timeframe = btn.getAttribute('data-tf');
          self.chart.setTimeframe(self.timeframe);
          self.renderChart();
        });
      });
      document.getElementById('ind-ma').addEventListener('click', function (e) {
        self.chart.showMA = !self.chart.showMA;
        e.currentTarget.classList.toggle('active', self.chart.showMA);
        self.chart.render();
      });
      document.getElementById('ind-vol').addEventListener('click', function (e) {
        self.chart.showVol = !self.chart.showVol;
        e.currentTarget.classList.toggle('active', self.chart.showVol);
        self.chart.render();
      });
      document.getElementById('ind-pos').addEventListener('click', function (e) {
        self.chart.showPositions = !self.chart.showPositions;
        e.currentTarget.classList.toggle('active', self.chart.showPositions);
        self.chart.render();
      });
      document.getElementById('ind-news').addEventListener('click', function (e) {
        self.chart.showNews = !self.chart.showNews;
        e.currentTarget.classList.toggle('active', self.chart.showNews);
        self.chart.render();
      });
      const btnChartReset = document.getElementById('btn-chart-reset');
      if (btnChartReset) {
        btnChartReset.addEventListener('click', function () {
          self.chart.resetView();
        });
      }

      // Order side tabs
      document.querySelectorAll('.side-tab').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (self.ctrl.account && self.ctrl.account.liquidated) return;
          self.setOrderSide(btn.getAttribute('data-side'));
        });
      });

      // Order type & qty mode toggles
      document.querySelectorAll('[data-otype]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (self.ctrl.account && self.ctrl.account.liquidated) return;
          document.querySelectorAll('[data-otype]').forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          self.orderType = btn.getAttribute('data-otype');
          self.el.rowLimitPrice.classList.toggle('hidden', self.orderType !== 'limit');
          if (self.orderType === 'limit' && !self.el.inpLimitPrice.value) {
            const q = self.ctrl.market.getQuote(self.selectedSymbol);
            if (q) self.el.inpLimitPrice.value = self.fp(self.selectedSymbol, q.price);
          }
          self.renderOrderPreview();
        });
      });
      document.querySelectorAll('[data-qmode]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (self.ctrl.account && self.ctrl.account.liquidated) return;
          document.querySelectorAll('[data-qmode]').forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          self.qtyMode = btn.getAttribute('data-qmode');
          self.el.lblAmount.textContent = self.qtyMode === 'notional' ? '名义金额' : '数量 (股/手)';
          const q = self.ctrl.market.getQuote(self.selectedSymbol);
          if (q && q.price > 0) {
            const cur = Number(self.el.inpAmount.value) || 0;
            if (self.qtyMode === 'qty' && cur > 1000) {
              self.el.inpAmount.value = Math.max(0.01, +(cur / q.price).toFixed(2));
            } else if (self.qtyMode === 'notional' && cur > 0 && cur < 500) {
              self.el.inpAmount.value = Math.round(cur * q.price);
            }
          }
          self.renderOrderPreview();
        });
      });

      // Quick % buying power buttons
      document.querySelectorAll('.pct-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (self.ctrl.account && self.ctrl.account.liquidated) return;
          const pct = Number(btn.getAttribute('data-pct'));
          const sum = self.ctrl.account.getSummary(self.ctrl.market);
          const q = self.ctrl.market.getQuote(self.selectedSymbol);
          if (!q) return;
          if (sum.availableMargin <= 0) {
            self.showOrderFeedback('可用保证金不足，无法计算仓位', false);
            return;
          }
          // Account for per-instrument commission: M = N/L + feeRate*N => N = M / (1/L + feeRate)
          const feeRate = q.feeRate !== undefined ? q.feeRate : 0.0005;
          const maxNotional = sum.availableMargin / (1 / self.leverage + feeRate);
          const targetNotional = Math.floor(maxNotional * pct);
          if (self.qtyMode === 'notional') {
            self.el.inpAmount.value = targetNotional;
          } else {
            const rawQty = targetNotional / q.price;
            self.el.inpAmount.value = rawQty >= 100 ? rawQty.toFixed(1) : rawQty >= 1 ? rawQty.toFixed(3) : rawQty.toFixed(5);
          }
          self.renderOrderPreview();
        });
      });

      // Leverage presets & slider
      document.querySelectorAll('.lev-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (self.ctrl.account && self.ctrl.account.liquidated) return;
          self.setLeverage(Number(btn.getAttribute('data-lev')));
        });
      });
      this.el.inpLevSlider.addEventListener('input', function () {
        self.setLeverage(Number(self.el.inpLevSlider.value));
      });

      // Order form inputs live preview & Enter to submit
      [this.el.inpAmount, this.el.inpLimitPrice, this.el.inpSl, this.el.inpTp].forEach(function (inp) {
        inp.addEventListener('input', function () {
          self.renderOrderPreview();
        });
        inp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') {
            e.preventDefault();
            self.submitCurrentOrder();
          }
        });
      });

      // Submit order
      this.el.btnSubmitOrder.addEventListener('click', function () {
        self.submitCurrentOrder();
      });

      // Bottom tabs
      document.querySelectorAll('.btab').forEach(function (btn) {
        btn.addEventListener('click', function () {
          self.switchBottomTab(btn.getAttribute('data-btab'));
        });
      });
      document.querySelectorAll('[data-nfilter]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          document.querySelectorAll('[data-nfilter]').forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          self.newsFilter = btn.getAttribute('data-nfilter');
          self._lastNewsSig = null;
          self.renderNewsTab();
        });
      });

      // Delegated clicks for Positions table (close button + click symbol to view chart)
      this.el.positionsBody.addEventListener('click', function (e) {
        const closeBtn = e.target.closest('.btn-close-pos');
        if (closeBtn) {
          e.stopPropagation();
          if (closeBtn.disabled) return;
          const id = Number(closeBtn.getAttribute('data-pos-id'));
          const res = self.ctrl.account.closePosition(self.ctrl.market, id);
          if (res.ok) {
            self.showOrderFeedback('已平仓，净盈亏 ' + fmtSign(res.realizedPnL, 2), res.realizedPnL >= 0);
            self.renderAll();
          } else {
            self.showOrderFeedback(res.error || '平仓失败', false);
          }
          return;
        }
        const symEl = e.target.closest('[data-jump-sym]');
        if (symEl) {
          self.selectSymbol(symEl.getAttribute('data-jump-sym'));
        }
      });

      // Delegated clicks for Pending Orders table (cancel button + jump symbol)
      this.el.ordersBody.addEventListener('click', function (e) {
        const cancelBtn = e.target.closest('.btn-cancel-ord');
        if (cancelBtn) {
          e.stopPropagation();
          const res = self.ctrl.account.cancelOrder(Number(cancelBtn.getAttribute('data-ord-id')));
          if (res.ok) {
            self.showOrderFeedback('委托已撤单', true);
            self._lastOrdersSig = null;
            self.renderBottomPanel();
          }
          return;
        }
        const symEl = e.target.closest('[data-jump-sym]');
        if (symEl) {
          self.selectSymbol(symEl.getAttribute('data-jump-sym'));
        }
      });

      // Delegated clicks for Trades & News (jump symbol)
      this.el.tradesBody.addEventListener('click', function (e) {
        const symEl = e.target.closest('[data-jump-sym]');
        if (symEl) self.selectSymbol(symEl.getAttribute('data-jump-sym'));
      });
      this.el.newsList.addEventListener('click', function (e) {
        const card = e.target.closest('.news-card[data-jump-sym]');
        if (card) self.selectSymbol(card.getAttribute('data-jump-sym'));
      });

      // Close all positions
      this.el.btnCloseAll.addEventListener('click', function () {
        if (self.ctrl.account.liquidated) return;
        const totalPos = self.ctrl.account.positions.length;
        if (totalPos === 0) return;
        const res = self.ctrl.account.closeAllPositions(self.ctrl.market, '一键平仓');
        if (res.ok && res.closedCount > 0) {
          const msg = res.closedCount < totalPos
            ? '已平仓 ' + res.closedCount + ' 笔（其余标的处于熔断停牌）'
            : '已平仓全部 ' + res.closedCount + ' 笔持仓';
          self.showOrderFeedback(msg, true);
          self.renderAll();
        } else {
          self.showOrderFeedback('当前持仓标的处于熔断停牌，暂无法平仓', false);
        }
      });

      // Help / Disclaimer modal
      document.getElementById('btn-help').addEventListener('click', function () {
        self.openHelpModal('guide', false);
      });
      document.getElementById('btn-disclaimer-link').addEventListener('click', function () {
        self.openHelpModal('disclaimer', false);
      });
      document.querySelectorAll('.help-tab').forEach(function (btn) {
        btn.addEventListener('click', function () {
          self.switchHelpTab(btn.getAttribute('data-htab'));
        });
      });
      this.el.btnDisclaimerAgree.addEventListener('click', function () {
        self._disclaimerForced = false;
        self.el.helpModal.classList.add('hidden');
        self.ctrl.acceptDisclaimer();
      });

      // Settings modal
      document.getElementById('btn-settings').addEventListener('click', function () {
        self.el.settingsModal.classList.remove('hidden');
      });
      this.el.setColorCn.addEventListener('click', function () {
        self.setColorScheme('cn');
      });
      this.el.setColorWest.addEventListener('click', function () {
        self.setColorScheme('western');
      });
      this.el.setAutopause.addEventListener('change', function () {
        self.autoPauseBreaking = self.el.setAutopause.checked;
      });

      // New Game modal
      document.getElementById('btn-newgame').addEventListener('click', function () {
        self.el.ngSeed.value = String(self.ctrl.seed);
        self.el.newgameModal.classList.remove('hidden');
      });
      document.getElementById('btn-rand-seed').addEventListener('click', function () {
        self.el.ngSeed.value = String(Math.floor(100000 + Math.random() * 89999999));
      });
      document.querySelectorAll('.cap-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          document.querySelectorAll('.cap-btn').forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          self._selectedCapital = Number(btn.getAttribute('data-cap'));
        });
      });
      document.getElementById('btn-start-newgame').addEventListener('click', function () {
        const rawSeed = self.el.ngSeed.value.trim();
        const seed = rawSeed === '' ? Math.floor(100000 + Math.random() * 89999999) : rawSeed;
        self.el.newgameModal.classList.add('hidden');
        self.ctrl.startNewGame(seed, self._selectedCapital);
      });

      // Close modal buttons & backdrop click
      document.querySelectorAll('[data-close]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const targetId = btn.getAttribute('data-close');
          if (targetId === 'help-modal' && self._disclaimerForced) return;
          const el = document.getElementById(targetId);
          if (el) el.classList.add('hidden');
        });
      });
      [this.el.settingsModal, this.el.newgameModal, this.el.helpModal].forEach(function (modal) {
        modal.addEventListener('click', function (e) {
          if (e.target !== modal) return;
          if (modal === self.el.helpModal && self._disclaimerForced) return;
          modal.classList.add('hidden');
        });
      });

      // Liquidation restart buttons
      document.getElementById('btn-liq-newseed').addEventListener('click', function () {
        self.el.liqOverlay.classList.add('hidden');
        const newSeed = Math.floor(100000 + Math.random() * 89999999);
        self.ctrl.startNewGame(newSeed, self.ctrl.initialCash);
      });
      document.getElementById('btn-liq-sameseed').addEventListener('click', function () {
        self.el.liqOverlay.classList.add('hidden');
        self.ctrl.startNewGame(self.ctrl.seed, self.ctrl.initialCash);
      });

      // Keyboard shortcuts: Space pause, B quick buy, S quick sell
      window.addEventListener('keydown', function (e) {
        const tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        const anyModalOpen =
          !self.el.settingsModal.classList.contains('hidden') ||
          !self.el.newgameModal.classList.contains('hidden') ||
          !self.el.helpModal.classList.contains('hidden');
        if (anyModalOpen) {
          if (e.key === 'Escape') {
            self.el.settingsModal.classList.add('hidden');
            self.el.newgameModal.classList.add('hidden');
            if (!self._disclaimerForced) self.el.helpModal.classList.add('hidden');
          }
          return;
        }
        if (e.code === 'Space') {
          e.preventDefault();
          self.ctrl.togglePause();
        } else if (e.key === 'b' || e.key === 'B') {
          e.preventDefault();
          self.setOrderSide('long');
          self.submitCurrentOrder('long');
        } else if (e.key === 's' || e.key === 'S') {
          e.preventDefault();
          self.setOrderSide('short');
          self.submitCurrentOrder('short');
        }
      });
    }

    _initResizer() {
      const resizer = this.el.bottomResizer;
      const panel = this.el.bottomPanel;
      const self = this;
      let dragging = false;
      let startY = 0;
      let startH = 0;

      resizer.addEventListener('mousedown', function (e) {
        dragging = true;
        startY = e.clientY;
        startH = panel.getBoundingClientRect().height;
        resizer.classList.add('dragging');
        document.body.style.userSelect = 'none';
      });
      window.addEventListener('mousemove', function (e) {
        if (!dragging) return;
        const dy = startY - e.clientY;
        const maxH = Math.floor(window.innerHeight * 0.55);
        const nextH = Math.max(110, Math.min(maxH, startH + dy));
        panel.style.height = nextH + 'px';
        self.chart.resize();
        self.chart.render();
      });
      const stopDrag = function () {
        if (!dragging) return;
        dragging = false;
        resizer.classList.remove('dragging');
        document.body.style.userSelect = '';
      };
      window.addEventListener('mouseup', stopDrag);
      window.addEventListener('blur', stopDrag);
    }

    setColorScheme(scheme) {
      this.colorScheme = scheme;
      document.body.classList.toggle('color-western', scheme === 'western');
      document.body.classList.toggle('color-cn', scheme === 'cn');
      this.el.setColorCn.classList.toggle('active', scheme === 'cn');
      this.el.setColorWest.classList.toggle('active', scheme === 'western');
      this._lastSparkDay = -1;
      this.chart.render();
      this.renderWatchlist(true);
    }

    setOrderSide(side) {
      this.orderSide = side;
      this.el.tabSideLong.classList.toggle('active', side === 'long');
      this.el.tabSideShort.classList.toggle('active', side === 'short');
      this.el.btnSubmitOrder.classList.toggle('buy', side === 'long');
      this.el.btnSubmitOrder.classList.toggle('sell', side === 'short');
      this.renderOrderPreview();
    }

    openHelpModal(tabName, forced) {
      this._disclaimerForced = !!forced;
      this.renderHelpMarketsTable();
      this.switchHelpTab(tabName || 'guide');
      this.el.helpModalTitle.textContent = forced ? '使用前请阅读免责声明' : 'STX 模拟终端说明与免责声明';
      this.el.btnHelpClose.classList.toggle('hidden', !!forced);
      this.el.btnHelpOk.classList.toggle('hidden', !!forced);
      this.el.btnDisclaimerAgree.classList.toggle('hidden', !forced);
      this.el.helpModal.classList.remove('hidden');
    }

    switchHelpTab(tabName) {
      document.querySelectorAll('.help-tab').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-htab') === tabName);
      });
      document.querySelectorAll('.htab-pane').forEach(function (p) {
        p.classList.toggle('active', p.id === 'hpane-' + tabName);
      });
    }

    renderHelpMarketsTable() {
      if (this._helpMarketsBuilt || !this.ctrl || !this.ctrl.market) return;
      this._helpMarketsBuilt = true;
      const list = this.ctrl.market.instruments;
      const boardLabel = function (meta) {
        if (meta.type === 'index') return '股指';
        if (meta.type === 'stock') return '个股';
        if (meta.type === 'fx') return '外汇';
        return '加密';
      };
      let html = '';
      for (let i = 0; i < list.length; i++) {
        const ins = list[i];
        html +=
          '<tr>' +
          '<td class="col-left mono"><strong>' + ins.symbol + '</strong></td>' +
          '<td class="col-left">' + ins.name + '</td>' +
          '<td class="col-center"><span class="board-pill ' + ins.board + '">' + boardLabel(ins) + '</span></td>' +
          '<td class="col-right mono">~' + Math.round((ins.targetVol || 0) * 100) + '%</td>' +
          '<td class="col-right mono">' + ((ins.spread || 0) * 100).toFixed(3) + '%</td>' +
          '<td class="col-right mono">' + ((ins.feeRate || 0) * 100).toFixed(2) + '%</td>' +
          '<td class="col-right mono">' + (ins.maxLeverage || 100) + 'x</td>' +
          '<td class="col-left help-trait-cell">' + (ins.traits || '') + '</td>' +
          '</tr>';
      }
      this.el.helpMarketsBody.innerHTML = html;
    }

    getCurrentMaxLeverage() {
      const m = this.ctrl && this.ctrl.market;
      const meta = m && m.instrumentMap ? m.instrumentMap[this.selectedSymbol] : null;
      return meta && meta.maxLeverage ? meta.maxLeverage : 100;
    }

    syncLeverageCap(notifyIfClamped) {
      const maxLev = this.getCurrentMaxLeverage();
      this.el.inpLevSlider.max = String(maxLev);
      this.el.lblLevCap.textContent = '上限 ' + maxLev + 'x';
      const isLiq = !!(this.ctrl && this.ctrl.account && this.ctrl.account.liquidated);
      document.querySelectorAll('.lev-btn').forEach(function (b) {
        const lv = Number(b.getAttribute('data-lev'));
        b.disabled = isLiq || lv > maxLev;
      });
      if (this.leverage > maxLev) {
        this.leverage = maxLev;
        this.el.inpLevSlider.value = String(maxLev);
        this.el.lblLevVal.textContent = maxLev + 'x';
        document.querySelectorAll('.lev-btn').forEach(function (b) {
          b.classList.toggle('active', Number(b.getAttribute('data-lev')) === maxLev);
        });
        if (notifyIfClamped) {
          this.showOrderFeedback('已调整为该品种最高杠杆 ' + maxLev + 'x', true);
        }
      }
    }

    setLeverage(lev) {
      const maxLev = this.getCurrentMaxLeverage();
      const clamped = Math.max(1, Math.min(maxLev, Math.round(lev)));
      this.leverage = clamped;
      this.el.inpLevSlider.value = String(clamped);
      this.el.lblLevVal.textContent = clamped + 'x';
      document.querySelectorAll('.lev-btn').forEach(function (b) {
        b.classList.toggle('active', Number(b.getAttribute('data-lev')) === clamped);
      });
      this.renderOrderPreview();
    }

    selectSymbol(sym) {
      if (!this.ctrl.market.instrumentMap[sym]) return;
      this.selectedSymbol = sym;
      const q = this.ctrl.market.getQuote(sym);
      this.el.inpLimitPrice.value = this.orderType === 'limit' && q ? this.fp(sym, q.price) : '';
      this.el.inpSl.value = '';
      this.el.inpTp.value = '';
      this.chart.rightOffset = 0;
      this.syncLeverageCap(true);
      if (this.newsFilter === 'symbol') this._lastNewsSig = null;
      this.renderAll();
    }

    switchBottomTab(tabName) {
      this.activeBottomTab = tabName;
      document.querySelectorAll('.btab').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-btab') === tabName);
      });
      document.querySelectorAll('.btab-pane').forEach(function (p) {
        p.classList.toggle('active', p.id === 'pane-' + tabName);
      });
      this.el.newsFilterBar.classList.toggle('hidden', tabName !== 'news');
      this.renderBottomPanel();
    }

    showOrderFeedback(msg, isOk) {
      this.el.orderFeedback.textContent = msg;
      this.el.orderFeedback.className = 'order-feedback ' + (isOk ? 'ok' : 'err');
      clearTimeout(this._fbTimer);
      const self = this;
      this._fbTimer = setTimeout(function () {
        self.el.orderFeedback.textContent = '';
      }, 3200);
    }

    submitCurrentOrder(forceSide) {
      const side = forceSide || this.orderSide;
      const val = Number(this.el.inpAmount.value);
      const params = {
        symbol: this.selectedSymbol,
        side: side,
        orderType: this.orderType,
        limitPrice: this.orderType === 'limit' ? Number(this.el.inpLimitPrice.value) : null,
        leverage: this.leverage,
        stopLoss: this.el.inpSl.value ? Number(this.el.inpSl.value) : null,
        takeProfit: this.el.inpTp.value ? Number(this.el.inpTp.value) : null
      };
      if (this.qtyMode === 'notional') params.notional = val;
      else params.qty = val;

      const res = this.ctrl.account.placeOrder(this.ctrl.market, params);
      if (res.ok) {
        const msg = res.order
          ? '限价委托已挂单: ' + params.symbol + ' @ ' + this.fp(params.symbol, res.order.limitPrice)
          : (side === 'long' ? '买入做多' : '卖出做空') + ' 成交: ' + params.symbol + ' (' + this.leverage + 'x)';
        this.showOrderFeedback(msg, true);
        this.renderAll();
      } else {
        this.showOrderFeedback(res.error || '下单失败', false);
      }
    }

    showBreakingToast(newsItem, pausedAutomatically) {
      const self = this;
      const box = document.createElement('div');
      box.className = 'toast-banner';
      box.innerHTML =
        '<div class="toast-top">' +
        '<span class="toast-tag">⚡ 突发 · 严重度 ' + newsItem.severity + '</span>' +
        '<button type="button" class="toast-close" title="关闭">✕</button>' +
        '</div>' +
        '<div class="toast-headline">' + newsItem.headline + '</div>' +
        '<div class="toast-body">' + newsItem.body + '</div>' +
        (pausedAutomatically
          ? '<div class="toast-footer"><span class="toast-note">已自动暂停 (空格继续)</span><button type="button" class="toast-resume-btn">▶ 继续模拟</button></div>'
          : '');

      const removeFn = function () {
        if (box.parentNode) box.parentNode.removeChild(box);
      };
      box.querySelector('.toast-close').addEventListener('click', removeFn);
      const resumeBtn = box.querySelector('.toast-resume-btn');
      if (resumeBtn) {
        resumeBtn.addEventListener('click', function () {
          removeFn();
          if (self.ctrl.speed === 0) self.ctrl.togglePause();
        });
      }
      this.el.toastContainer.appendChild(box);
      while (this.el.toastContainer.children.length > 3) {
        this.el.toastContainer.removeChild(this.el.toastContainer.firstChild);
      }
      setTimeout(removeFn, pausedAutomatically ? 14000 : 7500);
    }

    showCircuitBreakerToast(ev) {
      const box = document.createElement('div');
      box.className = 'toast-banner';
      const msg =
        ev.level === 3
          ? ev.name + '(' + ev.symbol + ') 单日跌幅达 20%，触发三级熔断，当日剩余时间停牌！'
          : ev.name + '(' + ev.symbol + ') 单日跌幅达 ' + (ev.level === 2 ? '13%' : '7%') + '，触发' + (ev.level === 2 ? '二' : '一') + '级熔断，暂停交易 ' + ev.haltTicks + ' 分钟！';
      box.innerHTML =
        '<div class="toast-top">' +
        '<span class="toast-tag">🛑 熔断触发</span>' +
        '<button type="button" class="toast-close">✕</button>' +
        '</div>' +
        '<div class="toast-headline">' + msg + '</div>';
      const removeFn = function () {
        if (box.parentNode) box.parentNode.removeChild(box);
      };
      box.querySelector('.toast-close').addEventListener('click', removeFn);
      this.el.toastContainer.appendChild(box);
      setTimeout(removeFn, 8000);
    }

    showLiquidationOverlay() {
      const acc = this.ctrl.account;
      const sum = acc.getSummary(this.ctrl.market);
      const info = acc.liquidationInfo || {};

      this.el.liqBankruptBadge.classList.toggle('hidden', !acc.bankrupt);

      const stats = [
        { l: '最终权益', v: fmtMoney(sum.equity), c: sum.equity < 0 ? 'down' : '' },
        { l: '峰值权益', v: fmtMoney(sum.peakEquity), c: '' },
        { l: '最大回撤', v: (sum.maxDrawdown * 100).toFixed(2) + '%', c: 'down' },
        { l: '已存活交易日', v: sum.daysSurvived + ' 日', c: '' },
        { l: '总平仓次数 / 胜率', v: sum.tradeCount + ' 次 / ' + (sum.winRate * 100).toFixed(1) + '%', c: '' },
        { l: '累计已实现盈亏', v: fmtSign(sum.realizedPnL, 2), c: clsDir(sum.realizedPnL) }
      ];
      this.el.liqStats.innerHTML = stats
        .map(function (s) {
          return '<div class="liq-stat"><div class="liq-stat-l">' + s.l + '</div><div class="liq-stat-v ' + s.c + '">' + s.v + '</div></div>';
        })
        .join('');

      if (info.triggerNews) {
        this.el.liqNewsHeadline.textContent = '[' + info.triggerNews.dateStr + ' ' + info.triggerNews.timeStr + '] ' + info.triggerNews.headline;
        this.el.liqNewsBody.textContent = info.triggerNews.body;
      } else {
        this.el.liqNewsHeadline.textContent = '剧烈市场波动引发保证金不足';
        this.el.liqNewsBody.textContent = '在高杠杆仓位下，价格波动或隔夜跳空击穿了维持保证金红线。';
      }

      this.el.liqOverlay.classList.remove('hidden');
    }

    updateSpeedUI(speed, fastForwarding) {
      const ff = !!fastForwarding;
      const paused = speed === 0 && !ff;
      this.el.btnPause.textContent = paused ? '▶ 继续' : '⏸ 暂停';
      this.el.btnPause.classList.toggle('active', paused);
      this.el.btnPause.classList.toggle('paused-active', paused);

      document.querySelectorAll('.speed-btn[data-speed]').forEach(function (btn) {
        const s = Number(btn.getAttribute('data-speed'));
        btn.classList.toggle('active', !ff && speed === s);
      });
      this.el.btnFastEod.classList.toggle('active', ff);
      this.el.sbSpeed.textContent = ff ? '快进至收盘...' : paused ? '已暂停' : speed + 'x';
    }

    renderAll() {
      this.renderTopStripAndHeader();
      this.renderWatchlist(false);
      this.renderQuoteHeader();
      this.renderChart();
      this.renderOrderBookAndTape();
      this.renderOrderPreview();
      this.renderBottomPanel();
      this.renderStatusBar();
    }

    renderTopStripAndHeader() {
      const m = this.ctrl.market;
      const acc = this.ctrl.account;
      const clock = m.getClock();
      const sum = acc.getSummary(m);

      // Persistent index/FX/crypto ticker chips (updated in place — never loses clicks!)
      const tickerSyms = ['NQX', 'DJW', 'SPR', 'TKX', 'HSX', 'FDX', 'FDU/TKY', 'CRX', 'BTX'];
      for (let i = 0; i < tickerSyms.length; i++) {
        const sym = tickerSyms[i];
        const q = m.getQuote(sym);
        if (!q) continue;
        const dc = clsDir(q.change);
        let node = this._tickerNodes[sym];
        if (!node) {
          const chip = document.createElement('div');
          chip.className = 'ticker-chip mono';
          chip.setAttribute('data-sym', sym);
          chip.innerHTML =
            '<span class="tc-sym">' + sym + '</span>' +
            '<span class="tc-price"></span>' +
            '<span class="tc-pct"></span>' +
            '<span class="tc-halt hidden">熔断</span>';
          this.el.indexTickerList.appendChild(chip);
          node = {
            chip: chip,
            priceEl: chip.querySelector('.tc-price'),
            pctEl: chip.querySelector('.tc-pct'),
            haltEl: chip.querySelector('.tc-halt')
          };
          this._tickerNodes[sym] = node;
        }
        node.chip.classList.toggle('active', sym === this.selectedSymbol);
        node.priceEl.textContent = fmtPrice(q.price, q.decimals);
        node.priceEl.className = 'tc-price ' + dc;
        node.pctEl.textContent = fmtSign(q.changePct * 100, 2) + '%';
        node.pctEl.className = 'tc-pct ' + dc;
        node.haltEl.classList.toggle('hidden', !q.halted);
      }

      // Marquee latest news (only update when latest ID changes)
      const news = m.getNews();
      if (news.length > 0) {
        const latest = news[news.length - 1];
        if (latest.id !== this._lastMarqueeId) {
          this._lastMarqueeId = latest.id;
          this.el.marqueeText.textContent = '[' + latest.dateStr + ' ' + latest.timeStr + '] ' + latest.headline;
          const badge = this.el.newsMarquee.querySelector('.marquee-badge');
          badge.textContent = latest.isBreaking ? '突发' : '快讯';
          badge.classList.toggle('breaking', !!latest.isBreaking);
        }
      }

      // Clock & market status
      this.el.clockDatetime.textContent = clock.dateStr + ' ' + clock.timeStr;
      if (acc.liquidated) {
        this.el.marketStatusPill.textContent = '已爆仓';
        this.el.marketStatusPill.className = 'status-pill liq';
      } else if (this.ctrl.speed === 0 && !this.ctrl._fastForwardingEOD) {
        this.el.marketStatusPill.textContent = '已暂停';
        this.el.marketStatusPill.className = 'status-pill paused';
      } else {
        this.el.marketStatusPill.textContent = '开市中';
        this.el.marketStatusPill.className = 'status-pill open';
      }

      // Disable speed controls when liquidated
      document.querySelectorAll('.speed-btn').forEach(function (b) {
        b.disabled = !!acc.liquidated;
      });

      // Account metrics
      this.el.hdrEquity.textContent = fmtMoney(sum.equity);
      this.el.hdrEquity.className = 'metric-val mono ' + (sum.equity < sum.initialCash ? 'down' : sum.equity > sum.initialCash ? 'up' : '');
      this.el.hdrAvail.textContent = fmtMoney(sum.availableMargin);
      this.el.hdrUpnl.textContent = fmtSign(sum.unrealizedPnL, 2);
      this.el.hdrUpnl.className = 'metric-val mono ' + clsDir(sum.unrealizedPnL);

      // Margin level meter
      if (!Number.isFinite(sum.marginLevel)) {
        this.el.hdrMarginLvl.textContent = '∞';
        this.el.hdrMarginLvl.className = 'metric-val mono';
        this.el.hdrMarginBar.style.width = '100%';
        this.el.hdrMarginBar.className = 'margin-bar-fill';
        this.el.marginAlertBadge.classList.add('hidden');
      } else {
        const pct = sum.marginLevel * 100;
        this.el.hdrMarginLvl.textContent = pct.toFixed(1) + '%';
        const barW = Math.max(4, Math.min(100, (pct / 300) * 100));
        this.el.hdrMarginBar.style.width = barW + '%';
        if (sum.warningLevel === 'danger' || sum.warningLevel === 'liquidated') {
          this.el.hdrMarginBar.className = 'margin-bar-fill danger';
          this.el.hdrMarginLvl.className = 'metric-val mono down';
          this.el.marginAlertBadge.textContent = sum.warningLevel === 'liquidated' ? '已爆仓' : '追加保证金';
          this.el.marginAlertBadge.className = 'margin-alert-badge danger';
        } else if (sum.warningLevel === 'warn') {
          this.el.hdrMarginBar.className = 'margin-bar-fill warn';
          this.el.hdrMarginLvl.className = 'metric-val mono warn-txt';
          this.el.marginAlertBadge.textContent = '保证金偏低';
          this.el.marginAlertBadge.className = 'margin-alert-badge warn';
        } else {
          this.el.hdrMarginBar.className = 'margin-bar-fill';
          this.el.hdrMarginLvl.className = 'metric-val mono';
          this.el.marginAlertBadge.classList.add('hidden');
        }
      }

      // Fear Index FRX
      const frx = m.getFearIndex();
      this.el.hdrFrx.textContent = frx.toFixed(2);
      let frxCls = 'frx-calm';
      if (frx >= 45) frxCls = 'frx-extreme';
      else if (frx >= 30) frxCls = 'frx-high';
      else if (frx >= 21) frxCls = 'frx-elevated';
      this.el.hdrFrx.className = 'metric-val mono ' + frxCls;
    }

    _getOrCreateWatchlistNode(meta) {
      let node = this._wlNodes[meta.symbol];
      if (node) return node;
      const tr = document.createElement('tr');
      tr.setAttribute('data-sym', meta.symbol);
      if (meta.isBoardHead) tr.classList.add('wl-index-row');
      tr.innerHTML =
        '<td class="col-left"><div class="wl-sym-cell">' +
        '<span class="wl-indent hidden">└</span>' +
        '<div class="wl-sym-main">' +
        '<div class="wl-code-line"><span class="wl-code">' + meta.symbol + '</span>' +
        '<span class="halt-badge hidden">熔断</span></div>' +
        '<span class="wl-name" title="' + meta.name + '">' + meta.name + '</span>' +
        '</div>' +
        '<span class="wl-spark-wrap"></span>' +
        '</div></td>' +
        '<td class="col-right mono wl-price-td">--</td>' +
        '<td class="col-right mono wl-chg-td">--</td>' +
        '<td class="col-right mono wl-pct-td">--</td>' +
        '<td class="col-right mono wl-vol-td">--</td>';
      node = {
        tr: tr,
        indentEl: tr.querySelector('.wl-indent'),
        haltEl: tr.querySelector('.halt-badge'),
        sparkWrap: tr.querySelector('.wl-spark-wrap'),
        priceTd: tr.querySelector('.wl-price-td'),
        chgTd: tr.querySelector('.wl-chg-td'),
        pctTd: tr.querySelector('.wl-pct-td'),
        volTd: tr.querySelector('.wl-vol-td')
      };
      this._wlNodes[meta.symbol] = node;
      return node;
    }

    _getOrCreateBoardRow(key, label) {
      let tr = this._wlBoardRows[key];
      if (tr) return tr;
      tr = document.createElement('tr');
      tr.className = 'wl-board-row';
      tr.innerHTML = '<td colspan="5">' + label + '</td>';
      this._wlBoardRows[key] = tr;
      return tr;
    }

    renderWatchlist(forceLayout) {
      const m = this.ctrl.market;
      let items = m.instruments.map(function (meta) {
        return { meta: meta, q: m.getQuote(meta.symbol) };
      });

      if (this.wlFilter === 'index') {
        items = items.filter(function (x) { return x.meta.type === 'index'; });
      } else if (this.wlFilter === 'stock') {
        items = items.filter(function (x) { return x.meta.type === 'stock'; });
      } else if (this.wlFilter === 'fx') {
        items = items.filter(function (x) { return x.meta.type === 'fx'; });
      } else if (this.wlFilter === 'crypto') {
        items = items.filter(function (x) { return x.meta.type === 'crypto'; });
      }

      const showGrouped = this.wlGrouped && (this.wlFilter === 'all' || this.wlFilter === 'fx' || this.wlFilter === 'crypto');
      const rowsPlan = []; // { kind: 'board', key, label } | { kind: 'item', item, indent }

      if (showGrouped) {
        const appendBoardGroup = function (boardKey, boardLabel, boardItems) {
          if (boardItems.length === 0) return;
          if (boardLabel) rowsPlan.push({ kind: 'board', key: boardKey, label: boardLabel });
          const heads = boardItems.filter(function (x) { return x.meta.isBoardHead; });
          const used = Object.create(null);
          for (let h = 0; h < heads.length; h++) {
            const head = heads[h];
            used[head.meta.symbol] = true;
            rowsPlan.push({ kind: 'item', item: head, indent: false });
            for (let c = 0; c < boardItems.length; c++) {
              const child = boardItems[c];
              if (!used[child.meta.symbol] && child.meta.parentIndex === head.meta.symbol) {
                used[child.meta.symbol] = true;
                rowsPlan.push({ kind: 'item', item: child, indent: true });
              }
            }
          }
          for (let r = 0; r < boardItems.length; r++) {
            if (!used[boardItems[r].meta.symbol]) {
              rowsPlan.push({ kind: 'item', item: boardItems[r], indent: false });
            }
          }
        };

        if (this.wlFilter === 'all') {
          appendBoardGroup('equity', '股票指数与成分股', items.filter(function (x) { return x.meta.board === 'equity'; }));
          appendBoardGroup('fx', '外汇大盘 · 24h 低波动', items.filter(function (x) { return x.meta.board === 'fx'; }));
          appendBoardGroup('crypto', '加密货币 · 7×24 高波动', items.filter(function (x) { return x.meta.board === 'crypto'; }));
        } else {
          appendBoardGroup(this.wlFilter, null, items);
        }
      } else {
        if (this.wlSortKey) {
          const key = this.wlSortKey;
          const dir = this.wlSortDir;
          items.sort(function (a, b) {
            if (key === 'symbol') return a.meta.symbol.localeCompare(b.meta.symbol) * dir;
            return (a.q[key] - b.q[key]) * dir;
          });
        }
        for (let i = 0; i < items.length; i++) {
          rowsPlan.push({ kind: 'item', item: items[i], indent: false });
        }
      }

      // Only reorder/replace DOM rows if needed AND not hovering during live sort
      const orderKey = rowsPlan.map(function (r) { return r.kind === 'board' ? '#' + r.key : r.item.meta.symbol + (r.indent ? '1' : '0'); }).join(',');
      const allowReorder = forceLayout || !this._wlHovering || !this.wlSortKey;
      if (orderKey !== this._wlOrderKey && allowReorder) {
        this._wlOrderKey = orderKey;
        const frag = document.createDocumentFragment();
        for (let i = 0; i < rowsPlan.length; i++) {
          const entry = rowsPlan[i];
          if (entry.kind === 'board') {
            frag.appendChild(this._getOrCreateBoardRow(entry.key, entry.label));
          } else {
            const node = this._getOrCreateWatchlistNode(entry.item.meta);
            node.indentEl.classList.toggle('hidden', !entry.indent);
            frag.appendChild(node.tr);
          }
        }
        this.el.watchlistBody.innerHTML = '';
        this.el.watchlistBody.appendChild(frag);
      }

      const now = Date.now();
      const refreshSparks = forceLayout || m.dayIndex !== this._lastSparkDay || now - this._lastSparkTime > 1500;
      if (refreshSparks) {
        this._lastSparkDay = m.dayIndex;
        this._lastSparkTime = now;
      }

      // Patch cell contents in place (never destroys rows!)
      for (let i = 0; i < items.length; i++) {
        const meta = items[i].meta;
        const q = items[i].q;
        const node = this._getOrCreateWatchlistNode(meta);
        const dc = clsDir(q.change);
        const dec = meta.decimals;

        node.tr.classList.toggle('selected', meta.symbol === this.selectedSymbol);
        node.haltEl.classList.toggle('hidden', !q.halted);

        const prevP = this._prevPrices[meta.symbol];
        let flashCls = '';
        if (prevP !== undefined && Math.abs(q.price - prevP) > 1e-10) {
          const lastFlash = this._flashTimes[meta.symbol] || 0;
          if (now - lastFlash > 360) {
            flashCls = q.price > prevP ? ' flash-up' : ' flash-down';
            this._flashTimes[meta.symbol] = now;
          }
        }
        this._prevPrices[meta.symbol] = q.price;

        node.priceTd.textContent = fmtPrice(q.price, dec);
        if (flashCls) {
          node.priceTd.className = 'col-right mono wl-price-td ' + dc;
          void node.priceTd.offsetWidth;
          node.priceTd.className = 'col-right mono wl-price-td ' + dc + flashCls;
        } else {
          node.priceTd.classList.remove('up', 'down', 'flat');
          node.priceTd.classList.add(dc);
        }

        node.chgTd.textContent = fmtSign(q.change, dec);
        node.chgTd.className = 'col-right mono wl-chg-td ' + dc;

        node.pctTd.textContent = fmtSign(q.changePct * 100, 2) + '%';
        node.pctTd.className = 'col-right mono wl-pct-td ' + dc;

        node.volTd.textContent = fmtVol(q.dayVolume);

        if (refreshSparks) {
          const hist = m.history(meta.symbol, '1d');
          node.sparkWrap.innerHTML = buildSparklineSVG(hist, dc);
        }
      }
    }

    renderQuoteHeader() {
      const m = this.ctrl.market;
      const q = m.getQuote(this.selectedSymbol);
      const meta = m.instrumentMap[this.selectedSymbol];
      if (!q || !meta) return;
      const dc = clsDir(q.change);
      const dec = meta.decimals;

      this.el.qSymbol.textContent = q.symbol;
      this.el.qName.textContent = q.name;
      if (meta.type === 'index') {
        this.el.qTag.textContent = '指数 · ' + meta.region;
      } else if (meta.type === 'stock') {
        this.el.qTag.textContent = '个股 · 所属 ' + meta.parentIndex;
      } else if (meta.type === 'fx') {
        this.el.qTag.textContent = '外汇 · 24h 低波动';
      } else {
        this.el.qTag.textContent = '加密 · 7×24 高波动';
      }
      this.el.qTag.title = meta.traits || '';
      if (this.el.qTraits) {
        this.el.qTraits.textContent = meta.traits || '';
        this.el.qTraits.title = meta.traits || '';
      }

      this.el.qHaltBadge.classList.toggle('hidden', !q.halted);
      if (q.halted) {
        this.el.qHaltBadge.textContent = '熔断停牌 (剩余 ' + q.haltTicksRemaining + 'm)';
      }

      this.el.qPrice.textContent = fmtPrice(q.price, dec);
      this.el.qPrice.className = 'q-price mono ' + dc;
      this.el.qChange.textContent = fmtSign(q.change, dec);
      this.el.qChange.className = 'q-change mono ' + dc;
      this.el.qChangepct.textContent = '(' + fmtSign(q.changePct * 100, 2) + '%)';
      this.el.qChangepct.className = 'q-changepct mono ' + dc;

      this.el.qOpen.textContent = fmtPrice(q.open, dec);
      this.el.qHigh.textContent = fmtPrice(q.high, dec);
      this.el.qLow.textContent = fmtPrice(q.low, dec);
      this.el.qPrev.textContent = fmtPrice(q.prevClose, dec);
      this.el.qVol.textContent = fmtVol(q.dayVolume);
      this.el.qBidask.textContent = fmtPrice(q.bid, dec) + ' / ' + fmtPrice(q.ask, dec);
    }

    renderChart() {
      const m = this.ctrl.market;
      const acc = this.ctrl.account;
      const sym = this.selectedSymbol;
      const q = m.getQuote(sym);
      const bars = m.history(sym, this.timeframe);
      const posForSym = acc.positions.filter(function (p) { return p.symbol === sym; });

      this.chart.setData({
        symbol: sym,
        symbolMeta: m.instrumentMap[sym],
        bars: bars,
        prevClose: q ? q.prevClose : null,
        positions: posForSym,
        newsItems: m.getNews()
      });
      this.chart.render();
    }

    renderOrderBookAndTape() {
      const m = this.ctrl.market;
      const sym = this.selectedSymbol;
      const ob = m.getOrderBook(sym);
      const q = m.getQuote(sym);

      // Update persistent 5-level ask & bid DOM nodes in place
      const dec = this.getDecimals(sym);
      if (ob && q) {
        for (let idx = 0; idx < 5; idx++) {
          const askData = ob.asks[4 - idx];
          const askNode = this._obAskNodes[idx];
          const askPct = Math.min(100, Math.round((askData.size / ob.maxSize) * 100));
          askNode.row.setAttribute('data-p', fmtPrice(askData.price, dec));
          askNode.bar.style.width = askPct + '%';
          askNode.price.textContent = fmtPrice(askData.price, dec);
          askNode.size.textContent = fmtVol(askData.size);

          const bidData = ob.bids[idx];
          const bidNode = this._obBidNodes[idx];
          const bidPct = Math.min(100, Math.round((bidData.size / ob.maxSize) * 100));
          bidNode.row.setAttribute('data-p', fmtPrice(bidData.price, dec));
          bidNode.bar.style.width = bidPct + '%';
          bidNode.price.textContent = fmtPrice(bidData.price, dec);
          bidNode.size.textContent = fmtVol(bidData.size);
        }

        this.el.obMid.textContent = q.halted ? '熔断停牌' : fmtPrice(q.price, dec);
        this.el.obMid.className = 'ob-mid mono ' + (q.halted ? 'warn-txt' : clsDir(q.change));
      }

      // Update persistent Time & Sales tape pool in place
      const tape = m.getTimeAndSales(sym);
      const len = tape.length;
      this._tapeEmptyEl.classList.toggle('hidden', len > 0);
      for (let slot = 0; slot < this._tapeNodes.length; slot++) {
        const node = this._tapeNodes[slot];
        if (slot < len) {
          const t = tape[len - 1 - slot];
          node.row.classList.remove('hidden');
          node.time.textContent = t.time;
          node.price.textContent = fmtPrice(t.price, dec);
          node.price.className = 'tape-price ' + (t.dir >= 0 ? 'up' : 'down');
          node.vol.textContent = fmtVol(t.volume);
        } else {
          node.row.classList.add('hidden');
        }
      }
    }

    renderOrderPreview() {
      const m = this.ctrl.market;
      const acc = this.ctrl.account;
      const q = m.getQuote(this.selectedSymbol);
      const dec = this.getDecimals(this.selectedSymbol);
      const maxLev = this.getCurrentMaxLeverage();
      const val = Number(this.el.inpAmount.value) || 0;
      const params = {
        symbol: this.selectedSymbol,
        side: this.orderSide,
        orderType: this.orderType,
        limitPrice: this.orderType === 'limit' ? Number(this.el.inpLimitPrice.value) : null,
        leverage: this.leverage
      };
      if (this.qtyMode === 'notional') params.notional = val;
      else params.qty = val;

      const prev = acc.previewOrder(m, params);
      this.el.prevPrice.textContent = prev.execPrice ? fmtPrice(prev.execPrice, dec) : '--';
      this.el.prevNotional.textContent = prev.notional ? fmtMoney(prev.notional) : '--';
      this.el.prevMargin.textContent = prev.initialMargin ? fmtMoney(prev.initialMargin) : '--';
      this.el.prevFee.textContent = prev.fee ? fmtMoney(prev.fee) : '--';
      if (prev.estLiqPrice === undefined || !Number.isFinite(prev.estLiqPrice)) {
        this.el.prevLiq.textContent = '--';
      } else if (prev.estLiqPrice <= 0) {
        this.el.prevLiq.textContent = '无强平';
      } else {
        this.el.prevLiq.textContent = fmtPrice(prev.estLiqPrice, dec);
      }

      const isLiq = !!acc.liquidated;
      const disabled = isLiq || (q && q.halted);
      this.el.btnSubmitOrder.disabled = !!disabled;
      this.el.btnCloseAll.disabled = isLiq || acc.positions.length === 0;
      [this.el.inpAmount, this.el.inpLimitPrice, this.el.inpSl, this.el.inpTp, this.el.inpLevSlider].forEach(function (inp) {
        inp.disabled = isLiq;
      });
      document.querySelectorAll('.side-tab, [data-otype], [data-qmode], .pct-btn').forEach(function (btn) {
        btn.disabled = isLiq;
      });
      document.querySelectorAll('.lev-btn').forEach(function (btn) {
        const lv = Number(btn.getAttribute('data-lev'));
        btn.disabled = isLiq || lv > maxLev;
      });

      if (isLiq) {
        this.el.btnSubmitOrder.textContent = '账户已爆仓 · 交易已锁定';
      } else if (q && q.halted) {
        this.el.btnSubmitOrder.textContent = this.selectedSymbol + ' 熔断停牌中';
      } else {
        const label = this.orderSide === 'long' ? '买入做多 ' + this.selectedSymbol + ' (B)' : '卖出做空 ' + this.selectedSymbol + ' (S)';
        this.el.btnSubmitOrder.textContent = label;
      }
    }

    renderBottomPanel() {
      const acc = this.ctrl.account;
      const m = this.ctrl.market;
      this.el.cntPos.textContent = String(acc.positions.length);
      this.el.cntOrd.textContent = String(acc.orders.length);
      this.el.cntNews.textContent = String(m.getNews().length);

      if (this.activeBottomTab === 'positions') this.renderPositionsTab();
      else if (this.activeBottomTab === 'orders') this.renderOrdersTab();
      else if (this.activeBottomTab === 'trades') this.renderTradesTab();
      else if (this.activeBottomTab === 'funds') this.renderFundsTab();
      else if (this.activeBottomTab === 'news') this.renderNewsTab();
      else if (this.activeBottomTab === 'calendar') this.renderCalendarTab();
    }

    renderPositionsTab() {
      const m = this.ctrl.market;
      const acc = this.ctrl.account;

      if (acc.positions.length === 0) {
        if (this._posNodes.size > 0) {
          this._posNodes.clear();
          this.el.positionsBody.innerHTML = '';
        }
        if (this._posEmptyRow.parentNode !== this.el.positionsBody) {
          this.el.positionsBody.appendChild(this._posEmptyRow);
        }
        return;
      }

      if (this._posEmptyRow.parentNode === this.el.positionsBody) {
        this.el.positionsBody.removeChild(this._posEmptyRow);
      }

      const activeIds = new Set();
      for (let i = 0; i < acc.positions.length; i++) {
        const p = acc.positions[i];
        activeIds.add(p.id);
        const q = m.getQuote(p.symbol);
        const pDec = this.getDecimals(p.symbol);
        const mark = p.side === 'long' ? q.bid : q.ask;
        const pnl = acc.getPositionPnL(p, m);
        const roi = p.initialMargin > 0 ? (pnl / p.initialMargin) * 100 : 0;
        const liqP = acc.estimatePositionLiquidationPrice(p, m);
        const dc = clsDir(pnl);
        const sltp = (p.stopLoss ? fmtPrice(p.stopLoss, pDec) : '-') + ' / ' + (p.takeProfit ? fmtPrice(p.takeProfit, pDec) : '-');

        let node = this._posNodes.get(p.id);
        if (!node) {
          const tr = document.createElement('tr');
          tr.innerHTML =
            '<td class="col-left mono"><span class="sym-link" data-jump-sym="' + p.symbol + '" title="点击切换图表"><strong>' + p.symbol + '</strong> ' + p.name + '</span> <span class="halt-badge hidden">熔断</span></td>' +
            '<td class="col-center"><span class="side-pill ' + p.side + '">' + (p.side === 'long' ? '多' : '空') + '</span></td>' +
            '<td class="col-right mono">' + p.leverage + 'x</td>' +
            '<td class="col-right mono">' + (p.qty >= 1000 ? p.qty.toFixed(1) : p.qty.toFixed(3)) + '</td>' +
            '<td class="col-right mono">' + fmtPrice(p.entryPrice, pDec) + '</td>' +
            '<td class="col-right mono pos-mark"></td>' +
            '<td class="col-right mono">' + fmtMoney(p.initialMargin) + '</td>' +
            '<td class="col-right mono pos-pnl"></td>' +
            '<td class="col-right mono pos-roi"></td>' +
            '<td class="col-right mono warn-txt pos-liq"></td>' +
            '<td class="col-right mono pos-sltp"></td>' +
            '<td class="col-center"><button type="button" class="table-btn btn-close-pos" data-pos-id="' + p.id + '">平仓</button></td>';
          this.el.positionsBody.appendChild(tr);
          node = {
            tr: tr,
            haltEl: tr.querySelector('.halt-badge'),
            markTd: tr.querySelector('.pos-mark'),
            pnlTd: tr.querySelector('.pos-pnl'),
            roiTd: tr.querySelector('.pos-roi'),
            liqTd: tr.querySelector('.pos-liq'),
            sltpTd: tr.querySelector('.pos-sltp'),
            closeBtn: tr.querySelector('.btn-close-pos')
          };
          this._posNodes.set(p.id, node);
        }

        node.haltEl.classList.toggle('hidden', !q.halted);
        node.markTd.textContent = fmtPrice(mark, pDec);
        node.pnlTd.textContent = fmtSign(pnl, 2);
        node.pnlTd.className = 'col-right mono pos-pnl ' + dc;
        node.roiTd.textContent = fmtSign(roi, 2) + '%';
        node.roiTd.className = 'col-right mono pos-roi ' + dc;
        node.liqTd.textContent = liqP === null || !Number.isFinite(liqP) ? '--' : liqP <= 0 ? '无强平' : fmtPrice(liqP, pDec);
        node.sltpTd.textContent = sltp;
        node.closeBtn.disabled = !!(q.halted || acc.liquidated);
      }

      // Remove rows of closed positions
      this._posNodes.forEach(function (node, id) {
        if (!activeIds.has(id)) {
          if (node.tr.parentNode) node.tr.parentNode.removeChild(node.tr);
        }
      });
      Array.from(this._posNodes.keys()).forEach((id) => {
        if (!activeIds.has(id)) this._posNodes.delete(id);
      });
    }

    renderOrdersTab() {
      const acc = this.ctrl.account;
      const sig = acc.orders.map(function (o) { return o.id; }).join(',');
      if (sig === this._lastOrdersSig) return;
      this._lastOrdersSig = sig;

      if (acc.orders.length === 0) {
        this.el.ordersBody.innerHTML = '<tr class="empty-row"><td colspan="8">当前无活动限价委托</td></tr>';
        return;
      }
      let html = '';
      for (let i = 0; i < acc.orders.length; i++) {
        const o = acc.orders[i];
        const oDec = this.getDecimals(o.symbol);
        const sltp = (o.stopLoss ? fmtPrice(o.stopLoss, oDec) : '-') + ' / ' + (o.takeProfit ? fmtPrice(o.takeProfit, oDec) : '-');
        html +=
          '<tr>' +
          '<td class="col-left mono">' + o.createdAt + '</td>' +
          '<td class="col-left mono"><span class="sym-link" data-jump-sym="' + o.symbol + '"><strong>' + o.symbol + '</strong> ' + o.name + '</span></td>' +
          '<td class="col-center"><span class="side-pill ' + o.side + '">' + (o.side === 'long' ? '买多' : '卖空') + '</span></td>' +
          '<td class="col-right mono">' + o.leverage + 'x</td>' +
          '<td class="col-right mono">' + fmtPrice(o.limitPrice, oDec) + '</td>' +
          '<td class="col-right mono">' + (o.qty >= 1000 ? o.qty.toFixed(1) : o.qty.toFixed(3)) + '</td>' +
          '<td class="col-right mono">' + sltp + '</td>' +
          '<td class="col-center"><button type="button" class="table-btn btn-cancel-ord" data-ord-id="' + o.id + '">撤单</button></td>' +
          '</tr>';
      }
      this.el.ordersBody.innerHTML = html;
    }

    renderTradesTab() {
      const trades = this.ctrl.account.trades;
      const sig = trades.length + ':' + (trades[0] ? trades[0].id : 0);
      if (sig === this._lastTradesSig) return;
      this._lastTradesSig = sig;

      if (trades.length === 0) {
        this.el.tradesBody.innerHTML = '<tr class="empty-row"><td colspan="8">暂无成交记录</td></tr>';
        return;
      }
      let html = '';
      for (let i = 0; i < Math.min(trades.length, 100); i++) {
        const t = trades[i];
        const tDec = this.getDecimals(t.symbol);
        const pnlCell =
          t.realizedPnL === null
            ? '<td class="col-right mono flat">--</td>'
            : '<td class="col-right mono ' + clsDir(t.realizedPnL) + '">' + fmtSign(t.realizedPnL, 2) + '</td>';
        html +=
          '<tr>' +
          '<td class="col-left mono">' + t.time + '</td>' +
          '<td class="col-left mono"><span class="sym-link" data-jump-sym="' + t.symbol + '"><strong>' + t.symbol + '</strong> ' + t.name + '</span></td>' +
          '<td class="col-center">' + t.action + '</td>' +
          '<td class="col-right mono">' + t.leverage + 'x</td>' +
          '<td class="col-right mono">' + fmtPrice(t.price, tDec) + '</td>' +
          '<td class="col-right mono">' + (t.qty >= 1000 ? t.qty.toFixed(1) : t.qty.toFixed(3)) + '</td>' +
          '<td class="col-right mono">' + fmtMoney(t.fee) + '</td>' +
          pnlCell +
          '</tr>';
      }
      this.el.tradesBody.innerHTML = html;
    }

    renderFundsTab() {
      const sum = this.ctrl.account.getSummary(this.ctrl.market);
      const vals = [
        { v: fmtMoney(sum.initialCash), c: '' },
        { v: fmtMoney(sum.equity), c: clsDir(sum.equity - sum.initialCash) },
        { v: fmtMoney(sum.cash), c: '' },
        { v: fmtSign(sum.unrealizedPnL, 2), c: clsDir(sum.unrealizedPnL) },
        { v: fmtMoney(sum.usedMargin), c: '' },
        { v: fmtMoney(sum.maintenanceMargin), c: 'warn-txt' },
        { v: fmtMoney(sum.availableMargin), c: '' },
        { v: fmtMoney(sum.peakEquity) + ' / ' + (sum.maxDrawdown * 100).toFixed(2) + '%', c: '' },
        { v: fmtSign(sum.realizedPnL, 2), c: clsDir(sum.realizedPnL) },
        { v: sum.tradeCount + ' 次 / ' + (sum.winRate * 100).toFixed(1) + '%', c: '' },
        { v: fmtMoney(sum.totalFees), c: '' },
        { v: fmtMoney(sum.totalFinancing), c: '' }
      ];
      for (let i = 0; i < vals.length; i++) {
        const el = this._fundValueNodes[i];
        if (!el) continue;
        el.textContent = vals[i].v;
        el.className = 'fund-card-v ' + vals[i].c;
      }
    }

    renderNewsTab() {
      const m = this.ctrl.market;
      const allNews = m.getNews();
      const latestId = allNews.length > 0 ? allNews[allNews.length - 1].id : 0;
      const sig = allNews.length + ':' + latestId + ':' + this.newsFilter + ':' + (this.newsFilter === 'symbol' ? this.selectedSymbol : '');
      if (sig === this._lastNewsSig) return;
      this._lastNewsSig = sig;

      const sym = this.selectedSymbol;
      const meta = m.instrumentMap[sym];
      const filtered = [];
      for (let i = allNews.length - 1; i >= 0 && filtered.length < 80; i--) {
        const n = allNews[i];
        if (this.newsFilter === 'breaking' && !n.isBreaking) continue;
        if (this.newsFilter === 'symbol') {
          const hit =
            n.targetSymbol === sym ||
            (n.impacts && (
              n.impacts[sym] !== undefined ||
              (meta && meta.parentIndex && n.impacts[meta.parentIndex] !== undefined) ||
              (meta && meta.sector && n.impacts[meta.sector] !== undefined) ||
              (meta && meta.board === 'fx' && n.impacts.FX_USD !== undefined) ||
              (meta && meta.board === 'crypto' && n.impacts.CRYPTO !== undefined)
            ));
          if (!hit) continue;
        }
        filtered.push(n);
      }

      if (filtered.length === 0) {
        this.el.newsList.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-2)">暂无符合筛选条件的新闻</div>';
        return;
      }

      let html = '';
      for (let i = 0; i < filtered.length; i++) {
        const n = filtered[i];
        const cls = n.isBreaking ? 'breaking' : n.sentiment > 0 ? 'positive' : n.sentiment < 0 ? 'negative' : '';
        let badges = '';
        if (n.isBreaking) badges += '<span class="news-badge breaking">突发 · S' + n.severity + '</span>';
        if (n.isRumor) badges += '<span class="news-badge rumor">传闻</span>';
        if (n.tags) {
          for (let t = 0; t < Math.min(n.tags.length, 4); t++) {
            badges += '<span class="news-badge tag">' + n.tags[t] + '</span>';
          }
        }
        // Pick primary clickable symbol if news targets a known instrument
        let jumpSym = '';
        if (n.targetSymbol && m.instrumentMap[n.targetSymbol]) {
          jumpSym = n.targetSymbol;
        } else if (n.impacts) {
          const keys = Object.keys(n.impacts);
          for (let k = 0; k < keys.length; k++) {
            if (m.instrumentMap[keys[k]]) {
              jumpSym = keys[k];
              break;
            }
          }
        }
        const jumpAttr = jumpSym ? ' data-jump-sym="' + jumpSym + '" title="点击切换至 ' + jumpSym + ' 图表"' : '';
        html +=
          '<div class="news-card ' + cls + (jumpSym ? ' clickable' : '') + '"' + jumpAttr + '>' +
          '<div class="news-meta"><span class="mono">' + n.dateStr + ' ' + n.timeStr + '</span>' + badges + '</div>' +
          '<div class="news-headline">' + n.headline + '</div>' +
          '<div class="news-body">' + n.body + '</div>' +
          '</div>';
      }
      this.el.newsList.innerHTML = html;
    }

    renderCalendarTab() {
      const m = this.ctrl.market;
      const cal = m.getCalendar();
      const sig = cal.map(function (e) { return e.id + ':' + e.status; }).join(',');
      if (sig === this._lastCalSig) return;
      this._lastCalSig = sig;

      if (cal.length === 0) {
        this.el.calendarBody.innerHTML = '<tr class="empty-row"><td colspan="5">暂无日程事件</td></tr>';
        return;
      }
      let html = '';
      for (let i = 0; i < cal.length; i++) {
        const ev = cal[i];
        const stars = '★'.repeat(ev.importance);
        const statusCls = ev.status === 'pending' ? 'warn-txt' : 'flat';
        html +=
          '<tr>' +
          '<td class="col-left mono">' + ev.dateStr + '</td>' +
          '<td class="col-left mono">' + ev.timeStr + '</td>' +
          '<td class="col-left"><strong>' + ev.title + '</strong></td>' +
          '<td class="col-center warn-txt">' + stars + '</td>' +
          '<td class="col-left ' + statusCls + '">' + ev.outcomeLabel + '</td>' +
          '</tr>';
      }
      this.el.calendarBody.innerHTML = html;
    }

    renderStatusBar() {
      const clock = this.ctrl.market.getClock();
      const acc = this.ctrl.account;
      this.el.sbClock.textContent = clock.dateStr + ' ' + clock.timeStr;
      this.el.sbDay.textContent = '存活交易日: ' + acc.daysSurvived;
      this.el.sbSeed.textContent = String(this.ctrl.seed);
      this.el.sbConnDot.classList.toggle('stopped', acc.liquidated);
      this.el.sbConnText.textContent = acc.liquidated ? '账户已爆仓 (模拟永久停止)' : '模拟引擎已连接 (本地运行)';
    }
  }

  SIM.TerminalUI = TerminalUI;
})(typeof window !== 'undefined' ? window : globalThis);
