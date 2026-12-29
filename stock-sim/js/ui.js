(function (root) {
  'use strict';
  const SIM = (root.SIM = root.SIM || {});

  function fmtMoney(v) {
    if (!Number.isFinite(v)) return '--';
    return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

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

  function formatHistBtnLabel(years) {
    return years === 'all' ? '生成全部历史并开盘' : '生成' + years + '年历史并开盘';
  }

  function formatRegionLabel(region) {
    if (region === 'VIRTUAL') return '幻界';
    return region || '';
  }

  function fmtVol(v) {
    if (!Number.isFinite(v)) return '--';
    if (v >= 1e8) return (v / 1e8).toFixed(2) + '亿';
    if (v >= 1e4) return (v / 1e4).toFixed(1) + '万';
    return String(Math.round(v));
  }

  function fmtMarketCap(capB) {
    if (capB === null || capB === undefined || !Number.isFinite(capB) || capB <= 0) return '--';
    if (capB >= 1000) return (capB / 1000).toFixed(2) + 'T';
    if (capB >= 1) return capB.toFixed(1) + 'B';
    return (capB * 1000).toFixed(0) + 'M';
  }

  function valRank(valCode) {
    if (valCode === 'under') return 1;
    if (valCode === 'fair') return 2;
    if (valCode === 'high') return 3;
    if (valCode === 'bubble') return 4;
    return 99;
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
    const W = 56;
    const H = 18;
    const padX = 2;
    const padY = 2;
    const innerW = W - padX * 2 - 2;
    const innerH = H - padY * 2;
    const coords = [];
    let lastX = padX;
    let lastY = H / 2;
    let baseY = H / 2;
    for (let i = 0; i < pts.length; i++) {
      const x = padX + (i / (pts.length - 1)) * innerW;
      const y = padY + innerH - ((pts[i].close - min) / span) * innerH;
      if (i === 0) baseY = y;
      lastX = x;
      lastY = y;
      coords.push(x.toFixed(1) + ',' + y.toFixed(1));
    }
    const stroke = colorClass === 'up' ? 'var(--up)' : colorClass === 'down' ? 'var(--down)' : 'var(--text-2)';
    const areaPts = padX.toFixed(1) + ',' + (H - 1) + ' ' + coords.join(' ') + ' ' + lastX.toFixed(1) + ',' + (H - 1);
    return (
      '<svg class="wl-spark" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' +
      '<line x1="1" y1="' + baseY.toFixed(1) + '" x2="' + (W - 2) + '" y2="' + baseY.toFixed(1) + '" stroke="rgba(148,163,184,0.28)" stroke-width="0.8" stroke-dasharray="2,2" />' +
      '<polygon fill="' + stroke + '" fill-opacity="0.20" points="' + areaPts + '" />' +
      '<polyline fill="none" stroke="' + stroke + '" stroke-width="1.35" stroke-linejoin="round" points="' + coords.join(' ') + '" />' +
      '<circle cx="' + lastX.toFixed(1) + '" cy="' + lastY.toFixed(1) + '" r="1.7" fill="' + stroke + '" />' +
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

      // Watchlist state (Compact Symbol+Sparkline Rail -> Click button to expand Half-Screen)
      this.wlFilter = 'all';
      this.wlSearch = '';
      this.wlGrouped = true;
      this.wlSortKey = null;
      this.wlSortDir = -1;
      this._wlHovering = false;
      this._wlExpanded = false;
      this._collapsedGroups = new Set();
      this._helpSearch = '';

      // Bottom panel state
      this.activeBottomTab = 'positions';
      this.newsFilter = 'all';

      // Settings
      this.colorScheme = 'western'; // 'cn' (红涨绿跌) | 'western' (绿涨红跌)
      this.autoPauseBreaking = false;
      this._selectedCapital = 100000;
      this._selectedHistoryYears = 'all';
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
      this._updateWatchlistFilterCounts();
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
        btnSpeedDown: $('btn-speed-down'),
        btnSpeedPicker: $('btn-speed-picker'),
        speedPickerLabel: $('speed-picker-label'),
        btnSpeedUp: $('btn-speed-up'),
        speedControlWrap: $('speed-control-wrap'),
        speedPopover: $('speed-popover'),
        btnFastEod: $('btn-fast-eod'),
        hdrEquity: $('hdr-equity'),
        hdrAvail: $('hdr-avail'),
        hdrUpnl: $('hdr-upnl'),
        hdrMarginLvl: $('hdr-margin-lvl'),
        hdrMarginBar: $('hdr-margin-bar'),
        marginAlertBadge: $('margin-alert-badge'),
        hdrFrx: $('hdr-frx'),
        hdrRegime: $('hdr-regime'),
        btnMarketBoard: $('btn-market-board'),
        btnQuoteSwitch: $('btn-quote-switch'),
        watchlistPane: $('watchlist-pane'),
        btnWlExpand: $('btn-wl-expand'),
        btnWlFoldAll: $('btn-wl-fold-all'),
        wlSearch: $('wl-search'),
        btnWlSearchClear: $('btn-wl-search-clear'),
        watchlistBody: $('watchlist-body'),
        btnWlGroup: $('btn-wl-group'),

        qSymbol: $('q-symbol'),
        qName: $('q-name'),
        qTag: $('q-tag'),
        qListedTag: $('q-listed-tag'),
        qCounterpartTag: $('q-counterpart-tag'),
        qLimitTag: $('q-limit-tag'),
        qSecularBadge: $('q-secular-badge'),
        qValBadge: $('q-val-badge'),
        qValSummary: $('q-val-summary'),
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
        helpMarketsSearch: $('help-markets-search'),
        helpMarketsCount: $('help-markets-count'),
        helpMarketsBody: $('help-markets-body'),
        settingsModal: $('settings-modal'),
        newgameModal: $('newgame-modal'),
        ngSeed: $('ng-seed'),
        btnStartNewgame: $('btn-start-newgame'),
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
      const tfLabels = {
        intraday: '分时',
        '1m': '1分K',
        '5m': '5分K',
        '15m': '15分K',
        '60m': '1时K',
        '1d': '日K',
        '1w': '周K',
        '1M': '月K',
        '1Y': '年K',
        all: '全部历史'
      };
      this.chart = new SIM.TerminalChart(this.el.chartCanvas, this.el.chartNewsTooltip, {
        onToggleLog: function (isLog) {
          const btnLog = document.getElementById('ind-log');
          if (btnLog) {
            btnLog.classList.toggle('active', !!isLog);
            if (isLog) btnLog.classList.remove('log-recommended');
          }
        },
        onLogRecommended: function (isRec) {
          const btnLog = document.getElementById('ind-log');
          if (btnLog) btnLog.classList.toggle('log-recommended', !!isRec);
        },
        onHoverBar: function (bar, ma5, ma20, info) {
          if (!bar) {
            self.el.chartOhlcReadout.innerHTML = '';
            return;
          }
          const dec = self.getDecimals(self.selectedSymbol);
          const meta = self.ctrl && self.ctrl.market && self.ctrl.market.instrumentMap ? self.ctrl.market.instrumentMap[self.selectedSymbol] : null;
          const chg = bar.open > 0 ? ((bar.close - bar.open) / bar.open) * 100 : 0;
          const dc = clsDir(bar.close - bar.open);
          const tfTag = info && info.timeframe ? (tfLabels[info.timeframe] || info.timeframe) : '';
          let spanPrefix = '';
          if (info && info.timeframe === 'all' && info.firstBar && info.lastBar && info.firstBar.open > 0) {
            const totalPct = ((info.lastBar.close - info.firstBar.open) / info.firstBar.open) * 100;
            const tdc = clsDir(totalPct);
            const listedPrefix = meta && meta.listedDate ? ((meta.type === 'stock' ? '上市:' : '基准:') + meta.listedDate + ' · ') : '';
            spanPrefix =
              '<span style="color:#93c5fd">' + listedPrefix + tfTag + ' ' + info.firstBar.label + '~' + info.lastBar.label +
              '</span> (<b class="' + tdc + '">' + fmtSign(totalPct, 1) + '%</b>) · ';
          } else if (tfTag) {
            spanPrefix = '<span style="color:#93c5fd">' + tfTag + '</span> ';
          }
          let html =
            spanPrefix +
            '<span>' + (bar.label || '') + '</span> ' +
            '开:<b class="' + dc + '">' + fmtPrice(bar.open, dec) + '</b> ' +
            '高:<b class="' + dc + '">' + fmtPrice(bar.high, dec) + '</b> ' +
            '低:<b class="' + dc + '">' + fmtPrice(bar.low, dec) + '</b> ' +
            '收:<b class="' + dc + '">' + fmtPrice(bar.close, dec) + '</b> ' +
            '(' + fmtSign(chg, 2) + '%) 量:' + fmtVol(bar.volume);
          if (ma5 !== null && ma5 !== undefined) html += ' <span style="color:#f59e0b">MA5:' + fmtPrice(ma5, dec) + '</span>';
          if (ma20 !== null && ma20 !== undefined) html += ' <span style="color:#06b6d4">MA20:' + fmtPrice(ma20, dec) + '</span>';
          if (self.chart.logScale) html += ' <span style="color:#c084fc">[LOG]</span>';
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

      // Speed controls: Pause, -, Speed Picker Popover (15 presets), +, Fast EOD
      this.el.btnPause.addEventListener('click', function () {
        self.ctrl.togglePause();
      });
      this.el.btnSpeedDown.addEventListener('click', function () {
        self.ctrl.stepSpeed(-1);
      });
      this.el.btnSpeedUp.addEventListener('click', function () {
        self.ctrl.stepSpeed(1);
      });
      this.el.btnSpeedPicker.addEventListener('click', function (e) {
        e.stopPropagation();
        self.el.speedPopover.classList.toggle('hidden');
      });
      this.el.btnSpeedPicker.addEventListener(
        'wheel',
        function (e) {
          e.preventDefault();
          self.ctrl.stepSpeed(e.deltaY < 0 ? 1 : -1);
        },
        { passive: false }
      );
      this.el.speedPopover.addEventListener('click', function (e) {
        const opt = e.target.closest('.sp-opt[data-speed-id]');
        if (!opt || opt.disabled) return;
        const sid = opt.getAttribute('data-speed-id');
        self.ctrl.setSpeed(sid);
        self.el.speedPopover.classList.add('hidden');
      });
      document.addEventListener('click', function (e) {
        if (!self.el.speedPopover.classList.contains('hidden') && !self.el.speedControlWrap.contains(e.target)) {
          self.el.speedPopover.classList.add('hidden');
        }
      });
      this.el.btnFastEod.addEventListener('click', function () {
        self.el.speedPopover.classList.add('hidden');
        self.ctrl.fastForwardToClose();
      });

      // Delegated click + horizontal mouse-wheel scroll for top index ticker strip (never destroyed on tick!)
      this.el.indexTickerList.addEventListener('click', function (e) {
        const chip = e.target.closest('.ticker-chip');
        if (!chip) return;
        const sym = chip.getAttribute('data-sym');
        if (sym) self.selectSymbol(sym);
      });
      this.el.indexTickerList.addEventListener(
        'wheel',
        function (e) {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            self.el.indexTickerList.scrollLeft += e.deltaY;
            e.preventDefault();
          }
        },
        { passive: false }
      );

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

      // Half-Screen Watchlist expand/collapse toggle & search
      if (this.el.btnMarketBoard) {
        this.el.btnMarketBoard.addEventListener('click', function () {
          self.toggleWatchlistExpanded();
        });
      }
      if (this.el.btnQuoteSwitch) {
        this.el.btnQuoteSwitch.addEventListener('click', function () {
          self.toggleWatchlistExpanded();
        });
      }
      if (this.el.btnWlExpand) {
        this.el.btnWlExpand.addEventListener('click', function () {
          self.toggleWatchlistExpanded();
        });
      }
      if (this.el.wlSearch) {
        this.el.wlSearch.addEventListener('input', function () {
          self.wlSearch = self.el.wlSearch.value.trim().toLowerCase();
          if (self.el.btnWlSearchClear) {
            self.el.btnWlSearchClear.classList.toggle('hidden', !self.wlSearch);
          }
          self._wlOrderKey = '';
          self.renderWatchlist(true);
        });
        this.el.wlSearch.addEventListener('keydown', function (e) {
          if (e.key === 'Escape' && self.wlSearch) {
            e.stopPropagation();
            self.wlSearch = '';
            self.el.wlSearch.value = '';
            if (self.el.btnWlSearchClear) self.el.btnWlSearchClear.classList.add('hidden');
            self._wlOrderKey = '';
            self.renderWatchlist(true);
          }
        });
      }
      if (this.el.btnWlSearchClear) {
        this.el.btnWlSearchClear.addEventListener('click', function () {
          self.wlSearch = '';
          if (self.el.wlSearch) {
            self.el.wlSearch.value = '';
            self.el.wlSearch.focus();
          }
          self.el.btnWlSearchClear.classList.add('hidden');
          self._wlOrderKey = '';
          self.renderWatchlist(true);
        });
      }
      if (this.el.btnWlFoldAll) {
        this.el.btnWlFoldAll.addEventListener('click', function () {
          self.toggleFoldAllGroups();
        });
      }

      // Delegated click for watchlist rows (fold caret toggles index group; row selects symbol)
      this.el.watchlistBody.addEventListener('click', function (e) {
        const foldBtn = e.target.closest('.wl-fold-btn[data-fold-sym]');
        if (foldBtn) {
          e.stopPropagation();
          const fSym = foldBtn.getAttribute('data-fold-sym');
          if (self._collapsedGroups.has(fSym)) self._collapsedGroups.delete(fSym);
          else self._collapsedGroups.add(fSym);
          self._syncFoldAllButton();
          self._wlOrderKey = '';
          self.renderWatchlist(true);
          return;
        }
        const tr = e.target.closest('tr[data-sym]');
        if (!tr) return;
        const sym = tr.getAttribute('data-sym');
        if (sym) {
          self.selectSymbol(sym);
        }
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
            self.wlSortDir = (key === 'symbol' || key === 'name') ? 1 : -1;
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
      const btnLog = document.getElementById('ind-log');
      if (btnLog) {
        btnLog.addEventListener('click', function (e) {
          self.chart.logScale = !self.chart.logScale;
          e.currentTarget.classList.toggle('active', self.chart.logScale);
          self.chart.render();
        });
      }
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
            ? '已平仓 ' + res.closedCount + ' 笔（其余标的处于闭市或熔断停牌）'
            : '已平仓全部 ' + res.closedCount + ' 笔持仓';
          self.showOrderFeedback(msg, true);
          self.renderAll();
        } else {
          self.showOrderFeedback('当前持仓标的处于闭市或熔断停牌，暂无法平仓', false);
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
      if (this.el.helpMarketsSearch) {
        this.el.helpMarketsSearch.addEventListener('input', function () {
          self._helpSearch = self.el.helpMarketsSearch.value.trim().toLowerCase();
          self.renderHelpMarketsTable(true);
        });
      }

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
        const curYears = self.ctrl.historyYears !== undefined ? self.ctrl.historyYears : 'all';
        self._selectedHistoryYears = curYears === 'all' ? 'all' : (Number(curYears) || 'all');
        document.querySelectorAll('.hist-btn').forEach(function (b) {
          const raw = b.getAttribute('data-years');
          const val = raw === 'all' ? 'all' : Number(raw);
          b.classList.toggle('active', val === self._selectedHistoryYears);
        });
        if (self.el.btnStartNewgame) {
          self.el.btnStartNewgame.textContent = formatHistBtnLabel(self._selectedHistoryYears);
        }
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
      document.querySelectorAll('.hist-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          document.querySelectorAll('.hist-btn').forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          const raw = btn.getAttribute('data-years');
          self._selectedHistoryYears = raw === 'all' ? 'all' : (Number(raw) || 'all');
          if (self.el.btnStartNewgame) {
            self.el.btnStartNewgame.textContent = formatHistBtnLabel(self._selectedHistoryYears);
          }
        });
      });
      document.getElementById('btn-start-newgame').addEventListener('click', function () {
        const rawSeed = self.el.ngSeed.value.trim();
        const seed = rawSeed === '' ? Math.floor(100000 + Math.random() * 89999999) : rawSeed;
        self.el.newgameModal.classList.add('hidden');
        self.ctrl.startNewGame(seed, self._selectedCapital, self._selectedHistoryYears);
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
        self.ctrl.startNewGame(newSeed, self.ctrl.initialCash, self.ctrl.historyYears);
      });
      document.getElementById('btn-liq-sameseed').addEventListener('click', function () {
        self.el.liqOverlay.classList.add('hidden');
        self.ctrl.startNewGame(self.ctrl.seed, self.ctrl.initialCash, self.ctrl.historyYears);
      });

      // Keyboard shortcuts: M toggle half-screen watchlist, Space pause, [ ] speed, B quick buy, S quick sell
      window.addEventListener('keydown', function (e) {
        const tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
          if (e.key === 'Escape' && self._wlExpanded) {
            self.setWatchlistExpanded(false);
            e.target.blur();
          }
          return;
        }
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
        if (e.key === 'm' || e.key === 'M') {
          e.preventDefault();
          self.toggleWatchlistExpanded();
        } else if (e.key === 'Escape' && self._wlExpanded) {
          self.setWatchlistExpanded(false);
        } else if (e.code === 'Space') {
          e.preventDefault();
          self.ctrl.togglePause();
        } else if (e.key === '[' || e.key === '【') {
          e.preventDefault();
          self.ctrl.stepSpeed(-1);
        } else if (e.key === ']' || e.key === '】') {
          e.preventDefault();
          self.ctrl.stepSpeed(1);
        } else if (e.key === 'Escape' && !self.el.speedPopover.classList.contains('hidden')) {
          self.el.speedPopover.classList.add('hidden');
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

    renderHelpMarketsTable(forceRebuild) {
      if ((this._helpMarketsBuilt && !forceRebuild) || !this.ctrl || !this.ctrl.market) return;
      this._helpMarketsBuilt = true;
      const list = this.ctrl.market.instruments;
      const kw = this._helpSearch || '';
      const boardLabel = function (meta) {
        if (meta.type === 'index') return '股指';
        if (meta.type === 'stock') return '个股';
        if (meta.type === 'fx') return '外汇';
        return '加密';
      };
      let html = '';
      let matchCount = 0;
      for (let i = 0; i < list.length; i++) {
        const ins = list[i];
        if (kw) {
          const hay = (
            (ins.symbol || '') + ' ' +
            (ins.name || '') + ' ' +
            (ins.realCounterpart || '') + ' ' +
            (ins.isFictional ? '虚构 完全虚构 fictional ' : '') +
            (ins.region === 'VIRTUAL' ? '幻界 虚构市场 virtual ' : '') +
            (ins.listedDate || '') + ' ' +
            (ins.parentIndex || '') + ' ' +
            (ins.traits || '')
          ).toLowerCase();
          if (!hay.includes(kw)) continue;
        }
        matchCount++;
        const protoCell = ins.isFictional
          ? '<span class="fict-pill">完全虚构</span>'
          : (ins.realCounterpart || '--');
        html +=
          '<tr>' +
          '<td class="col-left mono"><strong>' + ins.symbol + '</strong></td>' +
          '<td class="col-left">' + ins.name + '</td>' +
          '<td class="col-left help-proto-cell">' + protoCell + '</td>' +
          '<td class="col-center mono">' + (ins.listedDate || '--') + '</td>' +
          '<td class="col-center"><span class="board-pill ' + ins.board + '">' + boardLabel(ins) + '</span></td>' +
          '<td class="col-right mono">~' + Math.round((ins.targetVol || 0) * 100) + '%</td>' +
          '<td class="col-right mono">' + ((ins.spread || 0) * 100).toFixed(3) + '%</td>' +
          '<td class="col-right mono">' + ((ins.feeRate || 0) * 100).toFixed(2) + '%</td>' +
          '<td class="col-right mono">' + (ins.maxLeverage || 100) + 'x</td>' +
          '<td class="col-left help-trait-cell">' + (ins.traits || '') + '</td>' +
          '</tr>';
      }
      if (matchCount === 0) {
        html = '<tr class="empty-row"><td colspan="10">未找到匹配的交易品种</td></tr>';
      }
      this.el.helpMarketsBody.innerHTML = html;
      if (this.el.helpMarketsCount) {
        this.el.helpMarketsCount.textContent = kw
          ? '匹配 ' + matchCount + ' / ' + list.length + ' 品种'
          : '共 ' + list.length + ' 品种';
      }
    }

    _updateWatchlistFilterCounts() {
      const m = this.ctrl && this.ctrl.market;
      if (!m || !m.instruments) return;
      let idxCnt = 0, stkCnt = 0, fxCnt = 0, crCnt = 0, fictCnt = 0;
      for (let i = 0; i < m.instruments.length; i++) {
        const ins = m.instruments[i];
        const t = ins.type;
        if (t === 'index') idxCnt++;
        else if (t === 'stock') stkCnt++;
        else if (t === 'fx') fxCnt++;
        else if (t === 'crypto') crCnt++;
        if (ins.isFictional) fictCnt++;
      }
      const total = m.instruments.length;
      const map = {
        all: '全部 (' + total + ')',
        index: '指数 (' + idxCnt + ')',
        stock: '个股 (' + stkCnt + ')',
        fx: '外汇 (' + fxCnt + ')',
        crypto: '加密 (' + crCnt + ')',
        fictional: '虚构 (' + fictCnt + ')'
      };
      document.querySelectorAll('[data-wl-filter]').forEach(function (btn) {
        const k = btn.getAttribute('data-wl-filter');
        if (map[k]) btn.textContent = map[k];
      });
    }

    _getFoldableHeadSymbols() {
      const m = this.ctrl && this.ctrl.market;
      if (!m || !m.instruments) return [];
      const syms = [];
      for (let i = 0; i < m.instruments.length; i++) {
        const ins = m.instruments[i];
        if (ins.type === 'index') syms.push(ins.symbol);
      }
      return syms;
    }

    _syncFoldAllButton() {
      if (!this.el.btnWlFoldAll) return;
      const heads = this._getFoldableHeadSymbols();
      const allCollapsed = heads.length > 0 && heads.every((s) => this._collapsedGroups.has(s));
      this.el.btnWlFoldAll.textContent = allCollapsed ? '展开股' : '收起股';
      this.el.btnWlFoldAll.classList.toggle('active', allCollapsed);
    }

    toggleFoldAllGroups() {
      const heads = this._getFoldableHeadSymbols();
      if (heads.length === 0) return;
      const allCollapsed = heads.every((s) => this._collapsedGroups.has(s));
      if (allCollapsed) {
        this._collapsedGroups.clear();
      } else {
        for (let i = 0; i < heads.length; i++) this._collapsedGroups.add(heads[i]);
      }
      this._syncFoldAllButton();
      this._wlOrderKey = '';
      this.renderWatchlist(true);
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
      this.chart._userZoomedAll = false;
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
          if (self.ctrl.paused) self.ctrl.togglePause();
        });
      }
      const isFastDay = !!(this.ctrl && this.ctrl.getSpeedPreset && this.ctrl.getSpeedPreset().mode === 'fastDay');
      const maxToasts = isFastDay && !pausedAutomatically ? 1 : 2;
      this.el.toastContainer.appendChild(box);
      while (this.el.toastContainer.children.length > maxToasts) {
        this.el.toastContainer.removeChild(this.el.toastContainer.firstChild);
      }
      setTimeout(removeFn, pausedAutomatically ? 14000 : isFastDay ? 3200 : 6000);
    }

    showCircuitBreakerToast(ev) {
      const box = document.createElement('div');
      const isUp = ev.direction === 'up';
      box.className = 'toast-banner' + (isUp ? ' cb-up' : '');
      const pctText = (ev.changePct >= 0 ? '+' : '') + (ev.changePct * 100).toFixed(2) + '%';
      const ctxTag = ev.regimeLabel ? ' [' + ev.regimeLabel + ']' : '';
      let msg;
      if (isUp) {
        msg =
          ev.name + '(' + ev.symbol + ') 暴力拉升达 ' + pctText + '（≥+' + (ev.level === 2 ? '15%' : '8%') + '），触发' +
          (ev.level === 2 ? '二' : '一') + '级向上暴涨熔断，暂停交易 ' + ev.haltTicks + ' 分钟！';
      } else {
        msg =
          ev.level === 3
            ? ev.name + '(' + ev.symbol + ') 单日暴跌 ' + pctText + '（≤-20%），触发三级下跌熔断，当日剩余时间停牌！'
            : ev.name + '(' + ev.symbol + ') 单日跌幅达 ' + pctText + '（≤-' + (ev.level === 2 ? '13%' : '7%') + '），触发' +
              (ev.level === 2 ? '二' : '一') + '级下跌熔断，暂停交易 ' + ev.haltTicks + ' 分钟！';
      }
      box.innerHTML =
        '<div class="toast-top">' +
        '<span class="toast-tag">' + (isUp ? '🚀 暴涨熔断' : '🛑 下跌熔断') + ctxTag + '</span>' +
        '<button type="button" class="toast-close">✕</button>' +
        '</div>' +
        '<div class="toast-headline">' + msg + '</div>';
      const removeFn = function () {
        if (box.parentNode) box.parentNode.removeChild(box);
      };
      box.querySelector('.toast-close').addEventListener('click', removeFn);
      const isFastDay = !!(this.ctrl && this.ctrl.getSpeedPreset && this.ctrl.getSpeedPreset().mode === 'fastDay');
      const maxToasts = isFastDay ? 1 : 2;
      this.el.toastContainer.appendChild(box);
      while (this.el.toastContainer.children.length > maxToasts) {
        this.el.toastContainer.removeChild(this.el.toastContainer.firstChild);
      }
      setTimeout(removeFn, isFastDay ? 3500 : 6500);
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

    setWatchlistExpanded(expanded) {
      this._wlExpanded = !!expanded;
      if (this.el.watchlistPane) {
        this.el.watchlistPane.classList.toggle('expanded', this._wlExpanded);
        this.el.watchlistPane.classList.toggle('wl-compact', !this._wlExpanded);
      }
      if (this.el.btnWlExpand) {
        this.el.btnWlExpand.textContent = this._wlExpanded ? '« 收起' : '展开 »';
      }
      if (this.el.btnMarketBoard) {
        this.el.btnMarketBoard.textContent = this._wlExpanded ? '📊 收起行情' : '📊 展开行情';
        this.el.btnMarketBoard.classList.toggle('active', this._wlExpanded);
      }
      this._lastSparkDay = -1;
      this.renderWatchlist(true);
      const self = this;
      setTimeout(function () {
        if (self.chart) {
          self.chart.resize();
          self.chart.render();
        }
      }, 220);
    }

    toggleWatchlistExpanded() {
      this.setWatchlistExpanded(!this._wlExpanded);
    }

    updateSpeedUI(speedId, paused, fastForwarding) {
      const ff = !!fastForwarding;
      const isPaused = !!paused && !ff;
      const sid = speedId || this.ctrl.speedId || '10m';
      const isLiq = !!(this.ctrl && this.ctrl.account && this.ctrl.account.liquidated);

      this.el.btnPause.textContent = isPaused ? '▶ 继续' : '⏸ 暂停';
      this.el.btnPause.classList.toggle('active', isPaused);
      this.el.btnPause.classList.toggle('paused-active', isPaused);
      this.el.btnPause.disabled = isLiq;

      if (this.el.speedPickerLabel) {
        this.el.speedPickerLabel.textContent = sid;
      }
      if (this.el.btnSpeedPicker) {
        this.el.btnSpeedPicker.classList.toggle('active', !ff && !isPaused);
        this.el.btnSpeedPicker.disabled = isLiq;
      }

      const presets = SIM.SimController ? SIM.SimController.SPEED_PRESETS : [];
      const idx = presets.findIndex(function (p) { return p.id === sid; });
      if (this.el.btnSpeedDown) this.el.btnSpeedDown.disabled = isLiq || idx === 0;
      if (this.el.btnSpeedUp) this.el.btnSpeedUp.disabled = isLiq || (idx >= 0 && idx === presets.length - 1);

      document.querySelectorAll('.sp-opt[data-speed-id]').forEach(function (btn) {
        const match = btn.getAttribute('data-speed-id') === sid;
        btn.classList.toggle('active', match);
        btn.disabled = isLiq;
      });
      this.el.btnFastEod.classList.toggle('active', ff);
      this.el.btnFastEod.disabled = isLiq;
      const eqOpen = !!(this.ctrl && this.ctrl.market && this.ctrl.market.isEquityOpen());
      this.el.btnFastEod.textContent = eqOpen ? '⏭ 闭市' : '⏭ 开盘';
      this.el.btnFastEod.title = eqOpen ? '快进至股市闭市 (16:30)' : '快进至股市开盘 (09:30)';
      this.el.sbSpeed.textContent = ff
        ? this.ctrl._fastForwardTarget === 'open'
          ? '快进至股市开盘...'
          : '快进至股市闭市...'
        : isPaused
        ? '已暂停 (' + sid + '/s)'
        : sid + '/s';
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

      // Persistent index/FX/crypto ticker chips (all 11 indices incl. VNX + key FX/crypto, updated in place)
      const tickerSyms = ['NQX', 'DJW', 'SPR', 'VNX', 'FTS', 'DXG', 'PRX', 'TKX', 'KSX', 'HSX', 'SHX', 'FDX', 'FDU/TKY', 'FDU/HNW', 'CRX', 'BTX'];
      for (let i = 0; i < tickerSyms.length; i++) {
        const sym = tickerSyms[i];
        const q = m.getQuote(sym);
        if (!q) continue;
        const meta = m.instrumentMap ? m.instrumentMap[sym] : null;
        const dc = clsDir(q.change);
        let node = this._tickerNodes[sym];
        if (!node) {
          const chip = document.createElement('div');
          chip.className = 'ticker-chip mono' + (meta && meta.isFictional ? ' fict-chip' : '');
          chip.setAttribute('data-sym', sym);
          if (meta) chip.title = meta.symbol + ' · ' + meta.name + (meta.isFictional ? ' (完全虚构)' : '');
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
        const showChipBadge = q.halted || q.marketClosed;
        node.haltEl.classList.toggle('hidden', !showChipBadge);
        node.haltEl.classList.remove('up-halt', 'closed-badge');
        if (q.halted) {
          node.haltEl.textContent = q.cbDir > 0 ? '涨熔' : '跌熔';
          node.haltEl.classList.toggle('up-halt', q.cbDir > 0);
        } else if (q.marketClosed) {
          node.haltEl.textContent = '闭市';
          node.haltEl.classList.add('closed-badge');
        }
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
      const showSecs = (this.ctrl.isSubMinuteSpeed && this.ctrl.isSubMinuteSpeed()) || clock.subSeconds > 0;
      const clockText = clock.dateStr + ' ' + (showSecs && clock.timeStrFull ? clock.timeStrFull : clock.timeStr);
      this.el.clockDatetime.textContent = clockText;
      if (acc.liquidated) {
        this.el.marketStatusPill.textContent = '已爆仓';
        this.el.marketStatusPill.className = 'status-pill liq';
        this.el.marketStatusPill.title = '账户已爆仓，模拟永久停止';
      } else if (this.ctrl.paused && !this.ctrl._fastForwardingEOD) {
        this.el.marketStatusPill.textContent = clock.equityOpen ? '已暂停' : '暂停·闭市';
        this.el.marketStatusPill.className = 'status-pill paused';
        this.el.marketStatusPill.title = clock.equityOpen ? '模拟时钟已暂停' : '模拟时钟已暂停（股市当前处于闭市时段，外汇/加密可 24h 交易）';
      } else if (clock.equityOpen) {
        this.el.marketStatusPill.textContent = '股市开盘';
        this.el.marketStatusPill.className = 'status-pill open';
        this.el.marketStatusPill.title = '指数与个股开盘时段（每日 09:30–16:30）；外汇与加密货币全日开放';
      } else {
        this.el.marketStatusPill.textContent = '股市闭市';
        this.el.marketStatusPill.className = 'status-pill closed';
        this.el.marketStatusPill.title = '股市已闭市（每日 09:30–16:30 开盘），指数与个股暂无法交易；外汇与加密货币可照常 24h 交易';
      }
      if (this.el.btnFastEod) {
        this.el.btnFastEod.textContent = clock.equityOpen ? '⏭ 闭市' : '⏭ 开盘';
        this.el.btnFastEod.title = clock.equityOpen ? '快进至股市闭市 (16:30)' : '快进至股市开盘 (09:30)';
      }

      // Sync speed controls disabled state cleanly (re-enables after New Game / Restart!)
      const isLiq = !!acc.liquidated;
      const presets = SIM.SimController ? SIM.SimController.SPEED_PRESETS : [];
      const curIdx = presets.findIndex((p) => p.id === this.ctrl.speedId);
      if (this.el.btnPause) this.el.btnPause.disabled = isLiq;
      if (this.el.btnSpeedPicker) this.el.btnSpeedPicker.disabled = isLiq;
      if (this.el.btnFastEod) this.el.btnFastEod.disabled = isLiq;
      if (this.el.btnSpeedDown) this.el.btnSpeedDown.disabled = isLiq || curIdx === 0;
      if (this.el.btnSpeedUp) this.el.btnSpeedUp.disabled = isLiq || (curIdx >= 0 && curIdx === presets.length - 1);
      document.querySelectorAll('.sp-opt').forEach(function (b) {
        b.disabled = isLiq;
      });
      if (isLiq && this.el.speedPopover) {
        this.el.speedPopover.classList.add('hidden');
      }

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

      // Fear Index FRX & Macro Regime Pill
      const frx = m.getFearIndex();
      this.el.hdrFrx.textContent = frx.toFixed(2);
      let frxCls = 'frx-calm';
      if (frx >= 45) frxCls = 'frx-extreme';
      else if (frx >= 30) frxCls = 'frx-high';
      else if (frx >= 21) frxCls = 'frx-elevated';
      this.el.hdrFrx.className = 'metric-val mono ' + frxCls;
      if (this.el.hdrRegime && m.getRegimeInfo) {
        const reg = m.getRegimeInfo();
        this.el.hdrRegime.textContent = reg.label;
        this.el.hdrRegime.className = 'regime-pill ' + reg.name.toLowerCase();
      }
    }

    _getOrCreateWatchlistNode(meta) {
      let node = this._wlNodes[meta.symbol];
      if (node) return node;
      const tr = document.createElement('tr');
      tr.setAttribute('data-sym', meta.symbol);
      const tipParts = [meta.symbol, meta.name];
      if (meta.isFictional) tipParts.push('完全虚构 · 随机种子生成历史');
      else if (meta.realCounterpart) tipParts.push('原型: ' + meta.realCounterpart);
      if (meta.listedDate) tipParts.push((meta.type === 'stock' ? '上市: ' : '基准: ') + meta.listedDate);
      tr.title = tipParts.join(' · ');
      if (meta.isBoardHead) tr.classList.add('wl-index-row');
      if (meta.isFictional) tr.classList.add('wl-fictional-row');
      const fictBadgeHtml = meta.isFictional ? '<span class="fict-badge" title="完全虚构·随机生成历史">虚构</span>' : '';
      const protoHtml = !meta.isFictional && meta.realCounterpart ? ' <span class="wl-proto">' + meta.realCounterpart + '</span>' : '';
      const foldHtml = meta.type === 'index'
        ? '<button type="button" class="wl-fold-btn" data-fold-sym="' + meta.symbol + '" title="折叠/展开成分股">▾</button>'
        : '';
      const countHtml = meta.type === 'index' ? '<span class="wl-count"></span>' : '';
      tr.innerHTML =
        '<td class="col-left"><div class="wl-sym-cell">' +
        '<span class="wl-indent hidden">└</span>' +
        foldHtml +
        '<div class="wl-code-line"><span class="wl-code">' + meta.symbol + '</span>' +
        countHtml +
        fictBadgeHtml +
        '<span class="halt-badge hidden">熔断</span></div>' +
        '</div></td>' +
        '<td class="col-left wl-fullname-td wl-exp-only" title="' + tr.title + '">' + meta.name + protoHtml + '</td>' +
        '<td class="col-center wl-spark-td"><span class="wl-spark-wrap"></span></td>' +
        '<td class="col-right mono wl-price-td wl-exp-only">--</td>' +
        '<td class="col-right mono wl-chg-td wl-exp-only">--</td>' +
        '<td class="col-right mono wl-pct-td wl-exp-only">--</td>' +
        '<td class="col-right mono wl-vol-td wl-exp-only">--</td>' +
        '<td class="col-right mono wl-mcap-td wl-exp-only">--</td>' +
        '<td class="col-right mono wl-pe-td wl-exp-only">--</td>' +
        '<td class="col-center wl-val-td wl-exp-only">--</td>';
      node = {
        tr: tr,
        indentEl: tr.querySelector('.wl-indent'),
        foldBtn: tr.querySelector('.wl-fold-btn'),
        countEl: tr.querySelector('.wl-count'),
        haltEl: tr.querySelector('.halt-badge'),
        sparkWrap: tr.querySelector('.wl-spark-wrap'),
        priceTd: tr.querySelector('.wl-price-td'),
        chgTd: tr.querySelector('.wl-chg-td'),
        pctTd: tr.querySelector('.wl-pct-td'),
        volTd: tr.querySelector('.wl-vol-td'),
        mcapTd: tr.querySelector('.wl-mcap-td'),
        peTd: tr.querySelector('.wl-pe-td'),
        valTd: tr.querySelector('.wl-val-td'),
        _lastValCode: null,
        _lastBadgeKey: ''
      };
      this._wlNodes[meta.symbol] = node;
      return node;
    }

    _getOrCreateBoardRow(key, label) {
      let tr = this._wlBoardRows[key];
      if (tr) {
        if (tr.firstChild && tr.firstChild.textContent !== label) {
          tr.firstChild.textContent = label;
        }
        return tr;
      }
      tr = document.createElement('tr');
      tr.className = 'wl-board-row';
      tr.innerHTML = '<td colspan="10">' + label + '</td>';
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
      } else if (this.wlFilter === 'fictional') {
        items = items.filter(function (x) { return !!x.meta.isFictional; });
      }

      if (this.wlSearch) {
        const kw = this.wlSearch;
        items = items.filter(function (x) {
          return (
            x.meta.symbol.toLowerCase().includes(kw) ||
            x.meta.name.toLowerCase().includes(kw) ||
            (x.meta.realCounterpart && x.meta.realCounterpart.toLowerCase().includes(kw)) ||
            (x.meta.isFictional && ('虚构 完全虚构 fictional'.includes(kw))) ||
            (x.meta.region === 'VIRTUAL' && ('幻界 虚构市场 virtual'.includes(kw))) ||
            (x.meta.parentIndex && x.meta.parentIndex.toLowerCase().includes(kw))
          );
        });
      }

      const showGrouped = this.wlGrouped && !this.wlSearch && (this.wlFilter === 'all' || this.wlFilter === 'fx' || this.wlFilter === 'crypto' || this.wlFilter === 'fictional');
      const rowsPlan = []; // { kind: 'board', key, label } | { kind: 'item', item, indent, childCount, folded }
      const collapsedGroups = this._collapsedGroups;
      const visibleSyms = Object.create(null);

      if (showGrouped) {
        const appendBoardGroup = function (boardKey, boardLabel, boardItems) {
          if (boardItems.length === 0) return;
          if (boardLabel) rowsPlan.push({ kind: 'board', key: boardKey, label: boardLabel });
          const heads = boardItems.filter(function (x) { return x.meta.isBoardHead; });
          const used = Object.create(null);
          for (let h = 0; h < heads.length; h++) {
            const head = heads[h];
            used[head.meta.symbol] = true;
            const children = [];
            for (let c = 0; c < boardItems.length; c++) {
              const child = boardItems[c];
              if (!used[child.meta.symbol] && child.meta.parentIndex === head.meta.symbol) {
                used[child.meta.symbol] = true;
                children.push(child);
              }
            }
            const isFolded = head.meta.type === 'index' && collapsedGroups.has(head.meta.symbol);
            rowsPlan.push({ kind: 'item', item: head, indent: false, childCount: children.length, folded: isFolded });
            visibleSyms[head.meta.symbol] = true;
            if (!isFolded) {
              for (let c = 0; c < children.length; c++) {
                rowsPlan.push({ kind: 'item', item: children[c], indent: true, childCount: 0, folded: false });
                visibleSyms[children[c].meta.symbol] = true;
              }
            }
          }
          for (let r = 0; r < boardItems.length; r++) {
            if (!used[boardItems[r].meta.symbol]) {
              rowsPlan.push({ kind: 'item', item: boardItems[r], indent: false, childCount: 0, folded: false });
              visibleSyms[boardItems[r].meta.symbol] = true;
            }
          }
        };

        if (this.wlFilter === 'all') {
          const eqLabel = m.isEquityOpen() ? '股票指数与成分股 · 09:30-16:30 开盘' : '股票指数与成分股 · 09:30-16:30 闭市';
          appendBoardGroup('equity', eqLabel, items.filter(function (x) { return x.meta.board === 'equity'; }));
          appendBoardGroup('fx', '外汇大盘 · 24h 全日开放', items.filter(function (x) { return x.meta.board === 'fx'; }));
          appendBoardGroup('crypto', '加密货币 · 7×24 全日开放', items.filter(function (x) { return x.meta.board === 'crypto'; }));
        } else if (this.wlFilter === 'fictional') {
          const eqFictLabel = m.isEquityOpen() ? '完全虚构 · 幻界指数与原创个股 · 开盘' : '完全虚构 · 幻界指数与原创个股 · 闭市';
          appendBoardGroup('fict_equity', eqFictLabel, items.filter(function (x) { return x.meta.board === 'equity'; }));
          appendBoardGroup('fict_fx', '完全虚构 · 虚构外汇 · 24h', items.filter(function (x) { return x.meta.board === 'fx'; }));
          appendBoardGroup('fict_crypto', '完全虚构 · 虚构加密 · 7×24', items.filter(function (x) { return x.meta.board === 'crypto'; }));
        } else {
          appendBoardGroup(this.wlFilter, null, items);
        }
      } else {
        if (this.wlSortKey) {
          const key = this.wlSortKey;
          const dir = this.wlSortDir;
          items.sort(function (a, b) {
            if (key === 'symbol') return a.meta.symbol.localeCompare(b.meta.symbol) * dir;
            if (key === 'name') return a.meta.name.localeCompare(b.meta.name, 'zh-CN') * dir;
            if (key === 'marketCapB') {
              const av = a.q.marketCapB !== null ? a.q.marketCapB : -1;
              const bv = b.q.marketCapB !== null ? b.q.marketCapB : -1;
              return (av - bv) * dir;
            }
            if (key === 'pe') {
              const av = a.q.pe !== null ? a.q.pe : -1;
              const bv = b.q.pe !== null ? b.q.pe : -1;
              return (av - bv) * dir;
            }
            if (key === 'valRank') {
              return (valRank(a.q.valCode) - valRank(b.q.valCode)) * dir;
            }
            return (a.q[key] - b.q[key]) * dir;
          });
        }
        for (let i = 0; i < items.length; i++) {
          rowsPlan.push({ kind: 'item', item: items[i], indent: false, childCount: 0, folded: false });
          visibleSyms[items[i].meta.symbol] = true;
        }
      }

      // Only reorder/replace DOM rows if needed AND not hovering during live sort
      const orderKey = rowsPlan.map(function (r) {
        return r.kind === 'board'
          ? '#' + r.key
          : r.item.meta.symbol + (r.indent ? '1' : '0') + (r.folded ? 'f' : '') + (r.childCount > 0 ? ':' + r.childCount : '');
      }).join(',');
      const allowReorder = forceLayout || !this._wlHovering || !this.wlSortKey;
      if (orderKey !== this._wlOrderKey && allowReorder) {
        this._wlOrderKey = orderKey;
        const frag = document.createDocumentFragment();
        if (rowsPlan.length === 0) {
          const emptyTr = document.createElement('tr');
          emptyTr.className = 'empty-row';
          emptyTr.innerHTML = '<td colspan="10">未找到匹配标的</td>';
          frag.appendChild(emptyTr);
        } else {
          for (let i = 0; i < rowsPlan.length; i++) {
            const entry = rowsPlan[i];
            if (entry.kind === 'board') {
              frag.appendChild(this._getOrCreateBoardRow(entry.key, entry.label));
            } else {
              const node = this._getOrCreateWatchlistNode(entry.item.meta);
              node.indentEl.classList.toggle('hidden', !entry.indent);
              if (node.foldBtn) {
                const showFold = showGrouped && entry.childCount > 0;
                node.foldBtn.classList.toggle('hidden', !showFold);
                node.foldBtn.textContent = entry.folded ? '▸' : '▾';
                node.foldBtn.setAttribute('aria-expanded', entry.folded ? 'false' : 'true');
              }
              if (node.countEl) {
                const showCnt = showGrouped && entry.childCount > 0;
                node.countEl.classList.toggle('hidden', !showCnt);
                if (showCnt) node.countEl.textContent = '(' + entry.childCount + ')';
              }
              frag.appendChild(node.tr);
            }
          }
        }
        this.el.watchlistBody.innerHTML = '';
        this.el.watchlistBody.appendChild(frag);
      }

      const now = Date.now();
      const refreshSparks = forceLayout || (now - this._lastSparkTime > 220 && (m.dayIndex !== this._lastSparkDay || now - this._lastSparkTime > 1500));
      if (refreshSparks) {
        this._lastSparkDay = m.dayIndex;
        this._lastSparkTime = now;
      }

      // Keep board header labels up to date even when row order didn't change
      if (this._wlBoardRows.equity && this._wlBoardRows.equity.firstChild) {
        const eqLabel = m.isEquityOpen() ? '股票指数与成分股 · 09:30-16:30 开盘' : '股票指数与成分股 · 09:30-16:30 闭市';
        if (this._wlBoardRows.equity.firstChild.textContent !== eqLabel) {
          this._wlBoardRows.equity.firstChild.textContent = eqLabel;
        }
      }
      if (this._wlBoardRows.fict_equity && this._wlBoardRows.fict_equity.firstChild) {
        const eqFictLabel = m.isEquityOpen() ? '完全虚构 · 幻界指数与原创个股 · 开盘' : '完全虚构 · 幻界指数与原创个股 · 闭市';
        if (this._wlBoardRows.fict_equity.firstChild.textContent !== eqFictLabel) {
          this._wlBoardRows.fict_equity.firstChild.textContent = eqFictLabel;
        }
      }

      // Patch cell contents in place ONLY for visible rows (skipping collapsed/filtered items keeps 116-asset UI ultra-fast)
      for (let i = 0; i < items.length; i++) {
        const meta = items[i].meta;
        if (!visibleSyms[meta.symbol]) continue;
        const q = items[i].q;
        const node = this._getOrCreateWatchlistNode(meta);
        const dc = clsDir(q.change);
        const dec = meta.decimals;

        node.tr.classList.toggle('selected', meta.symbol === this.selectedSymbol);
        node.tr.classList.toggle('wl-closed', !!q.marketClosed);
        const badgeKey = q.halted ? (q.cbDir > 0 ? 'uh' : 'dh') : q.marketClosed ? 'cl' : (q.limitState || '');
        if (badgeKey !== node._lastBadgeKey) {
          node._lastBadgeKey = badgeKey;
          node.haltEl.classList.toggle('hidden', !badgeKey);
          node.haltEl.classList.remove('up-halt', 'lim-up', 'lim-down', 'closed-badge');
          if (badgeKey === 'uh') {
            node.haltEl.textContent = '涨熔';
            node.haltEl.classList.add('up-halt');
          } else if (badgeKey === 'dh') {
            node.haltEl.textContent = '熔断';
          } else if (badgeKey === 'cl') {
            node.haltEl.textContent = '闭市';
            node.haltEl.classList.add('closed-badge');
          } else if (badgeKey === 'up') {
            node.haltEl.textContent = '涨停';
            node.haltEl.classList.add('lim-up');
          } else if (badgeKey === 'down') {
            node.haltEl.textContent = '跌停';
            node.haltEl.classList.add('lim-down');
          }
        }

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

        if (this._wlExpanded || forceLayout) {
          node.priceTd.textContent = fmtPrice(q.price, dec);
          if (flashCls) {
            node.priceTd.className = 'col-right mono wl-price-td wl-exp-only ' + dc;
            void node.priceTd.offsetWidth;
            node.priceTd.className = 'col-right mono wl-price-td wl-exp-only ' + dc + flashCls;
          } else {
            node.priceTd.classList.remove('up', 'down', 'flat');
            node.priceTd.classList.add(dc);
          }

          node.chgTd.textContent = fmtSign(q.change, dec);
          node.chgTd.className = 'col-right mono wl-chg-td wl-exp-only ' + dc;

          node.pctTd.textContent = fmtSign(q.changePct * 100, 2) + '%';
          node.pctTd.className = 'col-right mono wl-pct-td wl-exp-only ' + dc;

          node.volTd.textContent = fmtVol(q.dayVolume);
          node.mcapTd.textContent = fmtMarketCap(q.marketCapB);
          node.peTd.textContent = q.pe !== null && Number.isFinite(q.pe) ? q.pe.toFixed(1) + 'x' : '--';
          const vCode = (q.valLabel && q.valCode) ? (q.valCode + ':' + q.valLabel) : '';
          if (vCode !== node._lastValCode) {
            node._lastValCode = vCode;
            if (q.valLabel && q.valCode) {
              node.valTd.innerHTML = '<span class="val-pill ' + q.valCode + '">' + q.valLabel + '</span>';
            } else {
              node.valTd.textContent = '--';
            }
          }
        }

        if (refreshSparks) {
          const hist = m.getRecentDailyTail ? m.getRecentDailyTail(meta.symbol, 24) : m.history(meta.symbol, '1d');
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
        this.el.qTag.textContent = '指数 · ' + formatRegionLabel(meta.region) + ' · 09:30-16:30';
      } else if (meta.type === 'stock') {
        this.el.qTag.textContent = '个股 · ' + meta.parentIndex + (meta.region === 'VIRTUAL' ? ' · 幻界' : '') + ' · 09:30-16:30';
      } else if (meta.type === 'fx') {
        this.el.qTag.textContent = '外汇 · 24h 全日开放';
      } else {
        this.el.qTag.textContent = '加密 · 7×24 全日开放';
      }
      this.el.qTag.title = meta.traits || '';
      if (this.el.qListedTag) {
        if (meta.listedDate) {
          this.el.qListedTag.textContent = (meta.type === 'stock' ? '上市 ' : '基准 ') + meta.listedDate;
          this.el.qListedTag.classList.remove('hidden');
        } else {
          this.el.qListedTag.classList.add('hidden');
        }
      }
      if (this.el.qCounterpartTag) {
        if (meta.isFictional) {
          this.el.qCounterpartTag.textContent = '完全虚构';
          this.el.qCounterpartTag.className = 'q-tag q-counterpart-tag fictional';
          this.el.qCounterpartTag.title = '完全虚构品种：历史走势完全由随机种子程序化生成';
        } else if (meta.realCounterpart) {
          this.el.qCounterpartTag.textContent = '原型: ' + meta.realCounterpart;
          this.el.qCounterpartTag.className = 'q-tag q-counterpart-tag';
          this.el.qCounterpartTag.title = '历史轨迹参照原型：' + meta.realCounterpart;
        } else {
          this.el.qCounterpartTag.className = 'q-tag q-counterpart-tag hidden';
          this.el.qCounterpartTag.title = '';
        }
      }
      if (this.el.qTraits) {
        const traitTip = [
          meta.isFictional ? '完全虚构（随机种子生成历史）' : (meta.realCounterpart ? '参照原型: ' + meta.realCounterpart : ''),
          meta.listedDate ? ((meta.type === 'stock' ? '上市日期: ' : '历史基准: ') + meta.listedDate) : '',
          meta.traits || ''
        ].filter(Boolean).join(' · ');
        this.el.qTraits.textContent = meta.traits || '';
        this.el.qTraits.title = traitTip;
      }

      if (this.el.qLimitTag) {
        if (meta.type === 'stock') {
          if (q.dailyLimit) {
            this.el.qLimitTag.textContent = '涨跌停 ±' + Math.round(q.dailyLimit * 100) + '%';
            this.el.qLimitTag.className = 'q-tag q-limit-tag';
          } else {
            this.el.qLimitTag.textContent = '无涨跌幅限制';
            this.el.qLimitTag.className = 'q-tag q-limit-tag uncapped';
          }
        } else {
          this.el.qLimitTag.className = 'q-tag q-limit-tag hidden';
        }
      }
      if (this.el.qSecularBadge) {
        if (q.secularPhase > 0 && q.secularLabel) {
          this.el.qSecularBadge.textContent = q.secularLabel;
          this.el.qSecularBadge.className = 'secular-pill s' + q.secularPhase;
        } else {
          this.el.qSecularBadge.className = 'secular-pill hidden';
        }
      }
      if (this.el.qValBadge) {
        if (q.valLabel && q.valCode) {
          this.el.qValBadge.textContent = q.valLabel;
          this.el.qValBadge.className = 'val-pill ' + q.valCode;
        } else {
          this.el.qValBadge.className = 'val-pill hidden';
        }
      }
      if (this.el.qValSummary) {
        if (q.marketCapB !== null && q.pe !== null) {
          this.el.qValSummary.textContent = '市值 ' + fmtMarketCap(q.marketCapB) + ' · PE ' + q.pe.toFixed(1) + 'x';
          this.el.qValSummary.classList.remove('hidden');
        } else if (q.marketCapB !== null) {
          this.el.qValSummary.textContent = '市值 ' + fmtMarketCap(q.marketCapB);
          this.el.qValSummary.classList.remove('hidden');
        } else {
          this.el.qValSummary.classList.add('hidden');
        }
      }

      const showQuoteBadge = q.halted || q.marketClosed || !!q.limitState;
      this.el.qHaltBadge.classList.toggle('hidden', !showQuoteBadge);
      this.el.qHaltBadge.classList.remove('up-halt', 'lim-up', 'lim-down', 'closed-badge');
      if (q.halted) {
        const upHalt = q.cbDir > 0;
        this.el.qHaltBadge.textContent = (upHalt ? '暴涨熔断' : '下跌熔断') + ' (剩余 ' + q.haltTicksRemaining + 'm)';
        this.el.qHaltBadge.classList.toggle('up-halt', upHalt);
      } else if (q.marketClosed) {
        this.el.qHaltBadge.textContent = '已闭市 (09:30-16:30 开盘)';
        this.el.qHaltBadge.classList.add('closed-badge');
      } else if (q.limitState === 'up') {
        this.el.qHaltBadge.textContent = '涨停板 (+' + Math.round(q.dailyLimit * 100) + '%)';
        this.el.qHaltBadge.classList.add('lim-up');
      } else if (q.limitState === 'down') {
        this.el.qHaltBadge.textContent = '跌停板 (-' + Math.round(q.dailyLimit * 100) + '%)';
        this.el.qHaltBadge.classList.add('lim-down');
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
        newsItems: m.getChartNews ? m.getChartNews(this.timeframe) : m.getNews()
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

        if (q.halted) {
          this.el.obMid.textContent = q.cbDir > 0 ? '暴涨熔断停牌' : '下跌熔断停牌';
          this.el.obMid.className = 'ob-mid mono warn-txt';
        } else if (q.marketClosed) {
          this.el.obMid.textContent = fmtPrice(q.price, dec) + ' · 股市闭市';
          this.el.obMid.className = 'ob-mid mono flat';
        } else {
          this.el.obMid.textContent = fmtPrice(q.price, dec);
          this.el.obMid.className = 'ob-mid mono ' + clsDir(q.change);
        }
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
      const disabled = isLiq || (q && (q.halted || q.marketClosed));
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
      } else if (q && q.marketClosed) {
        this.el.btnSubmitOrder.textContent = this.selectedSymbol + ' 股市闭市 (09:30-16:30)';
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

        const showPosBadge = q.halted || q.marketClosed;
        node.haltEl.classList.toggle('hidden', !showPosBadge);
        node.haltEl.classList.toggle('closed-badge', !q.halted && !!q.marketClosed);
        node.haltEl.textContent = q.halted ? '熔断' : '闭市';
        node.markTd.textContent = fmtPrice(mark, pDec);
        node.pnlTd.textContent = fmtSign(pnl, 2);
        node.pnlTd.className = 'col-right mono pos-pnl ' + dc;
        node.roiTd.textContent = fmtSign(roi, 2) + '%';
        node.roiTd.className = 'col-right mono pos-roi ' + dc;
        node.liqTd.textContent = liqP === null || !Number.isFinite(liqP) ? '--' : liqP <= 0 ? '无强平' : fmtPrice(liqP, pDec);
        node.sltpTd.textContent = sltp;
        node.closeBtn.disabled = !!(q.halted || q.marketClosed || acc.liquidated);
        node.closeBtn.title = q.marketClosed ? '股市闭市期间暂无法平仓（09:30–16:30 开盘）' : q.halted ? '标的熔断停牌中' : '';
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
      const showSecs = (this.ctrl.isSubMinuteSpeed && this.ctrl.isSubMinuteSpeed()) || clock.subSeconds > 0;
      this.el.sbClock.textContent = clock.dateStr + ' ' + (showSecs && clock.timeStrFull ? clock.timeStrFull : clock.timeStr);
      this.el.sbDay.textContent = '存活交易日: ' + acc.daysSurvived;
      this.el.sbSeed.textContent = String(this.ctrl.seed);
      this.el.sbConnDot.classList.toggle('stopped', acc.liquidated);
      this.el.sbConnText.textContent = acc.liquidated ? '账户已爆仓 (模拟永久停止)' : '模拟引擎已连接 (本地运行)';
    }
  }

  SIM.TerminalUI = TerminalUI;
})(typeof window !== 'undefined' ? window : globalThis);
