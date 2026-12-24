(function (root) {
  'use strict';
  const SIM = (root.SIM = root.SIM || {});

  const TICKS_PER_DAY = 390; // 09:30 to 16:00 (390 minutes)
  const TRADING_DAYS_PER_YEAR = 252;
  const INTRADAY_VAR_SHARE = 0.75;
  const OVERNIGHT_VAR_SHARE = 0.25;
  const SPREAD_RATE = 0.0002; // 0.02% total spread (ask - bid)
  const HALF_SPREAD = SPREAD_RATE * 0.5;
  const MAX_INTRADAY_DAYS = 5;
  const RING_CAP = TICKS_PER_DAY * MAX_INTRADAY_DAYS;

  // Precomputed "HH:MM" strings for ticks 0..389
  const TIME_STRINGS = new Array(TICKS_PER_DAY);
  for (let t = 0; t < TICKS_PER_DAY; t++) {
    const mins = 9 * 60 + 30 + t;
    const hh = Math.floor(mins / 60);
    const mm = mins % 60;
    TIME_STRINGS[t] = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  }

  // Precomputed U-shaped intraday volatility multiplier normalized so mean(u^2) = 1
  const U_SHAPE = new Float64Array(TICKS_PER_DAY);
  (function initUShape() {
    let sumSq = 0;
    for (let t = 0; t < TICKS_PER_DAY; t++) {
      const x = t / (TICKS_PER_DAY - 1);
      const raw = 0.72 + 0.90 * Math.exp(-x / 0.11) + 0.70 * Math.exp(-(1 - x) / 0.11);
      U_SHAPE[t] = raw;
      sumSq += raw * raw;
    }
    const rms = Math.sqrt(sumSq / TICKS_PER_DAY);
    for (let t = 0; t < TICKS_PER_DAY; t++) {
      U_SHAPE[t] /= rms;
    }
  })();

  // Regime Markov Chain definitions
  // States: 0 = BULL, 1 = SIDEWAYS, 2 = BEAR, 3 = CRISIS
  const REGIMES = [
    { name: 'BULL',     label: '牛市', volMult: 0.76, driftOffset:  0.11 },
    { name: 'SIDEWAYS', label: '震荡', volMult: 0.94, driftOffset: -0.02 },
    { name: 'BEAR',     label: '熊市', volMult: 1.32, driftOffset: -0.26 },
    { name: 'CRISIS',   label: '危机', volMult: 2.65, driftOffset: -0.88 }
  ];

  // Daily transition probability matrix (rows sum to 1)
  // Bull longest (~167d), Sideways (~77d), Bear (~67d), Crisis short (~22d)
  const TRANSITION_MATRIX = [
    [0.9940, 0.0045, 0.0012, 0.0003], // from BULL
    [0.0080, 0.9870, 0.0042, 0.0008], // from SIDEWAYS
    [0.0020, 0.0090, 0.9850, 0.0040], // from BEAR
    [0.0000, 0.0150, 0.0300, 0.9550]  // from CRISIS
  ];

  // Fictional market indices
  const INDEX_SPECS = [
    {
      symbol: 'NQX',
      name: '星港科技综合指数',
      type: 'index',
      region: 'US',
      sector: 'tech',
      basePrice: 15000,
      targetVol: 0.24,
      targetDrift: 0.10,
      betaGlobal: 0.84,
      gammaRegional: 0.40,
      baseDayVol: 4800000
    },
    {
      symbol: 'DJW',
      name: '大西洋工业30',
      type: 'index',
      region: 'US',
      sector: 'industrial',
      basePrice: 38000,
      targetVol: 0.15,
      targetDrift: 0.07,
      betaGlobal: 0.80,
      gammaRegional: 0.42,
      baseDayVol: 3200000
    },
    {
      symbol: 'SPR',
      name: '联邦500',
      type: 'index',
      region: 'US',
      sector: 'broad',
      basePrice: 5000,
      targetVol: 0.17,
      targetDrift: 0.08,
      betaGlobal: 0.88,
      gammaRegional: 0.36,
      baseDayVol: 6500000
    },
    {
      symbol: 'TKX',
      name: '东瀛225',
      type: 'index',
      region: 'ASIA',
      sector: 'export_jp',
      basePrice: 33000,
      targetVol: 0.20,
      targetDrift: 0.05,
      betaGlobal: 0.55,
      gammaRegional: 0.55,
      baseDayVol: 2800000
    },
    {
      symbol: 'HSX',
      name: '香江恒升指数',
      type: 'index',
      region: 'ASIA',
      sector: 'asia_broad',
      basePrice: 17000,
      targetVol: 0.26,
      targetDrift: 0.03,
      betaGlobal: 0.52,
      gammaRegional: 0.55,
      baseDayVol: 3900000
    }
  ];

  // 16 fictional individual stocks (3-4 per index)
  const STOCK_SPECS = [
    // NQX (4)
    { symbol: 'SLSC', name: '星链半导体',   parentIndex: 'NQX', region: 'US',   sector: 'tech_semi',     basePrice: 420,  beta: 1.35, idioVol: 0.32, baseDayVol: 1850000 },
    { symbol: 'QCLD', name: '量子云科技',   parentIndex: 'NQX', region: 'US',   sector: 'tech_cloud',    basePrice: 280,  beta: 1.25, idioVol: 0.30, baseDayVol: 1420000 },
    { symbol: 'NRAI', name: '神经智算',     parentIndex: 'NQX', region: 'US',   sector: 'tech_ai',       basePrice: 560,  beta: 1.45, idioVol: 0.36, baseDayVol: 2100000 },
    { symbol: 'PXEV', name: '极光智行',     parentIndex: 'NQX', region: 'US',   sector: 'tech_ev',       basePrice: 190,  beta: 1.30, idioVol: 0.34, baseDayVol: 1650000 },
    // DJW (3)
    { symbol: 'NCST', name: '北岬钢铁',     parentIndex: 'DJW', region: 'US',   sector: 'industrial',    basePrice: 85,   beta: 1.10, idioVol: 0.24, baseDayVol: 980000  },
    { symbol: 'ATLN', name: '大西洋能源',   parentIndex: 'DJW', region: 'US',   sector: 'energy',        basePrice: 115,  beta: 0.95, idioVol: 0.25, baseDayVol: 1120000 },
    { symbol: 'VGBK', name: '联合大通银行', parentIndex: 'DJW', region: 'US',   sector: 'finance',       basePrice: 145,  beta: 1.15, idioVol: 0.25, baseDayVol: 1350000 },
    // SPR (3)
    { symbol: 'HMED', name: '联邦医药',     parentIndex: 'SPR', region: 'US',   sector: 'healthcare',    basePrice: 210,  beta: 0.80, idioVol: 0.22, baseDayVol: 880000  },
    { symbol: 'OMRT', name: '环宇零售',     parentIndex: 'SPR', region: 'US',   sector: 'consumer',      basePrice: 165,  beta: 0.90, idioVol: 0.21, baseDayVol: 1050000 },
    { symbol: 'ARDF', name: '天盾防务',     parentIndex: 'SPR', region: 'US',   sector: 'defense',       basePrice: 310,  beta: 0.85, idioVol: 0.23, baseDayVol: 720000  },
    // TKX (3)
    { symbol: 'SKMT', name: '樱岛汽车',     parentIndex: 'TKX', region: 'ASIA', sector: 'auto_jp',       basePrice: 3200, beta: 1.15, idioVol: 0.25, baseDayVol: 940000  },
    { symbol: 'FJRB', name: '富士重工精机', parentIndex: 'TKX', region: 'ASIA', sector: 'industrial_jp', basePrice: 5400, beta: 1.20, idioVol: 0.27, baseDayVol: 680000  },
    { symbol: 'KYEL', name: '京阪微电',     parentIndex: 'TKX', region: 'ASIA', sector: 'tech_semi',     basePrice: 8900, beta: 1.30, idioVol: 0.29, baseDayVol: 590000  },
    // HSX (3)
    { symbol: 'HKNT', name: '维港互联',     parentIndex: 'HSX', region: 'ASIA', sector: 'asia_tech',     basePrice: 340,  beta: 1.25, idioVol: 0.34, baseDayVol: 1750000 },
    { symbol: 'LION', name: '狮子山金控',   parentIndex: 'HSX', region: 'ASIA', sector: 'finance',       basePrice: 68,   beta: 1.05, idioVol: 0.25, baseDayVol: 1580000 },
    { symbol: 'DRGN', name: '南海新能源',   parentIndex: 'HSX', region: 'ASIA', sector: 'energy',        basePrice: 125,  beta: 1.20, idioVol: 0.32, baseDayVol: 1280000 }
  ];

  // Calendar weekday utility: base date = 2027-01-04 (Monday)
  // Supports positive or negative trading day offset (skipping Sat/Sun)
  const BASE_YEAR = 2027;
  const BASE_MONTH = 0; // Jan
  const BASE_DAY = 4;   // Monday

  function tradingDayToDate(tradingDayOffset) {
    // Base is Monday (weekday 0 in Mon..Fri).
    // Every 5 trading days = 7 calendar days!
    let weeks, rem;
    if (tradingDayOffset >= 0) {
      weeks = Math.floor(tradingDayOffset / 5);
      rem = tradingDayOffset % 5;
    } else {
      weeks = Math.floor(tradingDayOffset / 5);
      rem = tradingDayOffset - weeks * 5; // 0..4
    }
    const calDays = weeks * 7 + rem;
    const d = new Date(Date.UTC(BASE_YEAR, BASE_MONTH, BASE_DAY + calDays));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    return y + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }

  class Market {
    constructor(rng, config) {
      this.rng = rng || new SIM.RNG(42);
      this.config = Object.assign(
        {
          startDayOffset: 0, // 0 => 2027-01-04; negative when pre-generating history before 2027-01-04
          recordIntraday: true,
          trackTape: true,
          enableNews: true
        },
        config || {}
      );

      this.dayIndex = 0;
      this.tickOfDay = 0;
      this.totalTicks = 0;
      this.isOpen = true;
      this.regime = 0; // Start in BULL or SIDEWAYS based on RNG below
      this._boundAccount = null;

      // Pick initial regime gently (mostly BULL/SIDEWAYS)
      const uInit = this.rng.uniform();
      if (uInit < 0.62) this.regime = 0;
      else if (uInit < 0.90) this.regime = 1;
      else this.regime = 2;

      // Build instruments list & flat typed state
      this.instruments = [];
      this.instrumentMap = Object.create(null);
      this._indexIndices = [];
      this._stockIndices = [];

      const allSpecs = [];
      for (let i = 0; i < INDEX_SPECS.length; i++) {
        allSpecs.push(INDEX_SPECS[i]);
      }
      for (let i = 0; i < STOCK_SPECS.length; i++) {
        const s = Object.assign({ type: 'stock' }, STOCK_SPECS[i]);
        allSpecs.push(s);
      }

      const n = allSpecs.length;
      this._n = n;
      this._price = new Float64Array(n);
      this._prevClose = new Float64Array(n);
      this._dayOpen = new Float64Array(n);
      this._dayHigh = new Float64Array(n);
      this._dayLow = new Float64Array(n);
      this._dayVol = new Float64Array(n);
      this._lastVol = new Float64Array(n);
      this._lastRet = new Float64Array(n);
      this._variance = new Float64Array(n); // daily GARCH variance
      this._sigmaDaily = new Float64Array(n); // cached sqrt(_variance)
      this._baseDailyVar = new Float64Array(n);
      this._dailyDrift = new Float64Array(n);
      this._betaGlobal = new Float64Array(n);
      this._gammaReg = new Float64Array(n);
      this._idioWeight = new Float64Array(n);
      this._parentIdx = new Int32Array(n);
      this._stockBeta = new Float64Array(n);
      this._haltTicks = new Int32Array(n);
      this._cbLevel = new Int32Array(n);
      this._regionCode = new Int32Array(n); // 0 = US, 1 = ASIA
      this._isIndex = new Uint8Array(n);
      this._baseTickVol = new Float64Array(n);
      this._dayStartPrice = new Float64Array(n);

      // Ring buffers for intraday 1m OHLCV (zero-GC during step!)
      this._ringCount = new Int32Array(n);
      this._ringHead = new Int32Array(n);
      this._ringTime = new Array(n);
      this._ringDay = new Array(n);
      this._ringTick = new Array(n);
      this._ringO = new Array(n);
      this._ringH = new Array(n);
      this._ringL = new Array(n);
      this._ringC = new Array(n);
      this._ringV = new Array(n);

      this._dailyHistory = new Array(n);
      this._tape = new Array(n); // recent prints for UI time & sales

      // Sector list for stock sector factor
      this._sectorMap = Object.create(null);
      this._sectorList = [];
      this._sectorIdx = new Int32Array(n);

      for (let i = 0; i < n; i++) {
        const spec = allSpecs[i];
        const initPrice = spec.basePrice * this.rng.range(0.85, 1.15);
        const roundedInit = spec.type === 'index' ? Math.round(initPrice * 100) / 100 : Math.round(initPrice * 100) / 100;

        this._price[i] = roundedInit;
        this._prevClose[i] = roundedInit;
        this._dayOpen[i] = roundedInit;
        this._dayHigh[i] = roundedInit;
        this._dayLow[i] = roundedInit;
        this._dayStartPrice[i] = roundedInit;
        this._dayVol[i] = 0;
        this._lastVol[i] = 0;
        this._lastRet[i] = 0;

        this._regionCode[i] = spec.region === 'US' ? 0 : 1;
        this._isIndex[i] = spec.type === 'index' ? 1 : 0;
        this._baseTickVol[i] = spec.baseDayVol / TICKS_PER_DAY;

        if (this._sectorMap[spec.sector] === undefined) {
          this._sectorMap[spec.sector] = this._sectorList.length;
          this._sectorList.push(spec.sector);
        }
        this._sectorIdx[i] = this._sectorMap[spec.sector];

        if (spec.type === 'index') {
          this._indexIndices.push(i);
          // Reserve variance budget for news jumps & GARCH clustering so realized vol centers closely on targetVol
          const annVol = spec.targetVol * 0.74;
          const dVar = (annVol * annVol) / TRADING_DAYS_PER_YEAR;
          this._baseDailyVar[i] = dVar;
          this._variance[i] = dVar * REGIMES[this.regime].volMult * REGIMES[this.regime].volMult;
          this._sigmaDaily[i] = Math.sqrt(this._variance[i]);
          this._dailyDrift[i] = spec.targetDrift / TRADING_DAYS_PER_YEAR;
          this._betaGlobal[i] = spec.betaGlobal;
          this._gammaReg[i] = spec.gammaRegional;
          const rem = Math.max(0.01, 1 - spec.betaGlobal * spec.betaGlobal - spec.gammaRegional * spec.gammaRegional);
          this._idioWeight[i] = Math.sqrt(rem);
          this._parentIdx[i] = -1;
          this._stockBeta[i] = 0;
        } else {
          this._stockIndices.push(i);
          const pIdx = this.instrumentMap[spec.parentIndex] ? this.instrumentMap[spec.parentIndex].index : 0;
          this._parentIdx[i] = pIdx;
          this._stockBeta[i] = spec.beta;
          const idioAnn = spec.idioVol;
          const dVar = (idioAnn * idioAnn) / TRADING_DAYS_PER_YEAR;
          this._baseDailyVar[i] = dVar;
          this._variance[i] = dVar;
          this._sigmaDaily[i] = Math.sqrt(dVar);
          this._dailyDrift[i] = 0;
        }

        this._ringTime[i] = new Int32Array(RING_CAP);
        this._ringDay[i] = new Int32Array(RING_CAP);
        this._ringTick[i] = new Int32Array(RING_CAP);
        this._ringO[i] = new Float64Array(RING_CAP);
        this._ringH[i] = new Float64Array(RING_CAP);
        this._ringL[i] = new Float64Array(RING_CAP);
        this._ringC[i] = new Float64Array(RING_CAP);
        this._ringV[i] = new Float64Array(RING_CAP);

        this._dailyHistory[i] = [];
        this._tape[i] = [];

        const meta = {
          index: i,
          symbol: spec.symbol,
          name: spec.name,
          type: spec.type,
          parentIndex: spec.parentIndex || null,
          region: spec.region,
          sector: spec.sector,
          targetVol: spec.targetVol || spec.idioVol,
          targetDrift: spec.targetDrift || 0,
          beta: spec.beta || 1
        };
        this.instruments.push(meta);
        this.instrumentMap[spec.symbol] = meta;
      }

      this._sectorShocks = new Float64Array(this._sectorList.length);
      this._newsVolBoost = 0;
      this._currentDateStr = this.formatDayIndex(0);

      // Instantiate NewsEngine (works regardless of script load order)
      this.newsEngine = SIM.NewsEngine ? new SIM.NewsEngine(this.rng, this.instruments) : null;
      if (this.newsEngine) {
        const self = this;
        this.newsEngine.initCalendar(0, function (d) {
          return self.formatDayIndex(d);
        });
      }
    }

    formatDayIndex(d) {
      return tradingDayToDate(this.config.startDayOffset + d);
    }

    bindAccount(account) {
      this._boundAccount = account;
    }

    getClock() {
      const tIdx = Math.min(this.tickOfDay, TICKS_PER_DAY - 1);
      return {
        dayIndex: this.dayIndex,
        tickOfDay: this.tickOfDay,
        totalTicks: this.totalTicks,
        dateStr: this._currentDateStr,
        timeStr: this.tickOfDay >= TICKS_PER_DAY ? '16:00' : TIME_STRINGS[tIdx],
        isOpen: this.isOpen,
        liquidated: !!(this._boundAccount && this._boundAccount.liquidated)
      };
    }

    // Derived VIX-like Fear Index FRX (average annualized vol of the 5 indices * 100)
    getFearIndex() {
      let sumVol = 0;
      const idxList = this._indexIndices;
      const boost = 1 + this._newsVolBoost * 0.45;
      for (let k = 0; k < idxList.length; k++) {
        const i = idxList[k];
        sumVol += Math.sqrt(this._variance[i] * TRADING_DAYS_PER_YEAR) * boost;
      }
      return (sumVol / idxList.length) * 100;
    }

    isHalted(sym) {
      const meta = this.instrumentMap[sym];
      if (!meta) return false;
      return this._haltTicks[meta.index] > 0;
    }

    getQuote(sym) {
      const meta = this.instrumentMap[sym];
      if (!meta) return null;
      const i = meta.index;
      const price = this._price[i];
      const prevClose = this._prevClose[i];
      const change = price - prevClose;
      const changePct = prevClose > 0 ? change / prevClose : 0;
      return {
        symbol: meta.symbol,
        name: meta.name,
        type: meta.type,
        parentIndex: meta.parentIndex,
        region: meta.region,
        sector: meta.sector,
        price: price,
        bid: price * (1 - HALF_SPREAD),
        ask: price * (1 + HALF_SPREAD),
        open: this._dayOpen[i],
        high: this._dayHigh[i],
        low: this._dayLow[i],
        prevClose: prevClose,
        change: change,
        changePct: changePct,
        volume: this._lastVol[i],
        dayVolume: this._dayVol[i],
        halted: this._haltTicks[i] > 0,
        haltTicksRemaining: this._haltTicks[i],
        cbLevel: this._cbLevel[i]
      };
    }

    // Generate realistic 5-level order book around bid/ask for UI display
    getOrderBook(sym) {
      const q = this.getQuote(sym);
      if (!q) return null;
      const mid = q.price;
      const step = Math.max(mid * 0.00015, mid >= 1000 ? 0.5 : 0.01);
      // Deterministic-ish hash from symbol + totalTicks so book shimmers realistically without altering RNG stream
      let seed = (this.totalTicks * 2654435761) >>> 0;
      for (let c = 0; c < sym.length; c++) {
        seed = Math.imul(seed ^ sym.charCodeAt(c), 16777619) >>> 0;
      }
      function nextU() {
        seed = (seed + 0x6d2b79f5) >>> 0;
        let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      }
      const baseSize = Math.max(10, Math.round(q.volume * 0.15 + 40));
      const asks = [];
      const bids = [];
      let maxSize = 1;
      for (let lvl = 0; lvl < 5; lvl++) {
        const askPrice = q.ask + step * lvl;
        const bidPrice = Math.max(0.01, q.bid - step * lvl);
        const askVol = Math.max(1, Math.round(baseSize * (0.4 + nextU() * 1.8) * (1 + lvl * 0.25)));
        const bidVol = Math.max(1, Math.round(baseSize * (0.4 + nextU() * 1.8) * (1 + lvl * 0.25)));
        if (askVol > maxSize) maxSize = askVol;
        if (bidVol > maxSize) maxSize = bidVol;
        asks.push({ level: lvl + 1, price: askPrice, size: askVol });
        bids.push({ level: lvl + 1, price: bidPrice, size: bidVol });
      }
      return { asks: asks, bids: bids, maxSize: maxSize, halted: q.halted };
    }

    getTimeAndSales(sym) {
      const meta = this.instrumentMap[sym];
      if (!meta) return [];
      return this._tape[meta.index];
    }

    getNews() {
      return this.newsEngine ? this.newsEngine.history : [];
    }

    getCalendar() {
      return this.newsEngine ? this.newsEngine.getCalendar(this.dayIndex) : [];
    }

    // Direct shock injection helper (useful for stress tests & unit tests)
    injectShock(symOrAll, pctChange) {
      if (this._boundAccount && this._boundAccount.liquidated) {
        return { frozen: true };
      }
      const mult = Math.max(0.01, 1 + pctChange);
      for (let i = 0; i < this._n; i++) {
        if (symOrAll === 'ALL' || this.instruments[i].symbol === symOrAll) {
          const nextP = Math.max(0.01, this._price[i] * mult);
          this._price[i] = nextP;
          if (nextP > this._dayHigh[i]) this._dayHigh[i] = nextP;
          if (nextP < this._dayLow[i]) this._dayLow[i] = nextP;
          if (this._isIndex[i]) {
            this._checkCircuitBreaker(i, null);
          }
        }
      }
      if (this._boundAccount) {
        this._boundAccount.onTick(this, []);
      }
      return { frozen: false };
    }

    _pushMinuteBar(i, timeTick, dayIdx, tickOfDay, o, h, l, c, v) {
      const head = this._ringHead[i];
      this._ringTime[i][head] = timeTick;
      this._ringDay[i][head] = dayIdx;
      this._ringTick[i][head] = tickOfDay;
      this._ringO[i][head] = o;
      this._ringH[i][head] = h;
      this._ringL[i][head] = l;
      this._ringC[i][head] = c;
      this._ringV[i][head] = v;
      this._ringHead[i] = (head + 1) % RING_CAP;
      if (this._ringCount[i] < RING_CAP) {
        this._ringCount[i]++;
      }
    }

    _pushTape(i, timeStr, price, vol, dir) {
      const arr = this._tape[i];
      arr.push({ time: timeStr, price: price, volume: Math.max(1, Math.round(vol)), dir: dir });
      if (arr.length > 28) arr.shift();
    }

    history(sym, timeframe) {
      const meta = this.instrumentMap[sym];
      if (!meta) return [];
      const i = meta.index;
      const tf = timeframe || '1d';

      if (tf === '1d') {
        const res = this._dailyHistory[i].slice();
        // Append in-progress current day bar if day has started
        if (this.tickOfDay > 0) {
          res.push({
            dayIndex: this.dayIndex,
            dateStr: this._currentDateStr,
            label: this._currentDateStr,
            open: this._dayOpen[i],
            high: this._dayHigh[i],
            low: this._dayLow[i],
            close: this._price[i],
            volume: this._dayVol[i],
            inProgress: true
          });
        }
        return res;
      }

      // Extract ordered 1m bars from ring buffer
      const count = this._ringCount[i];
      if (count === 0) return [];
      const head = this._ringHead[i];
      const start = (head - count + RING_CAP) % RING_CAP;

      if (tf === '1m' || tf === 'intraday') {
        // For intraday ('分时'), return only current trading day's bars (or last day if tickOfDay === 0)
        const targetDay = this.tickOfDay > 0 ? this.dayIndex : this.dayIndex - 1;
        const bars = [];
        for (let k = 0; k < count; k++) {
          const pos = (start + k) % RING_CAP;
          if (tf === 'intraday' && this._ringDay[i][pos] !== targetDay) continue;
          const tk = this._ringTick[i][pos];
          bars.push({
            time: this._ringTime[i][pos],
            dayIndex: this._ringDay[i][pos],
            tickOfDay: tk,
            label: TIME_STRINGS[tk] || '09:30',
            open: this._ringO[i][pos],
            high: this._ringH[i][pos],
            low: this._ringL[i][pos],
            close: this._ringC[i][pos],
            volume: this._ringV[i][pos]
          });
        }
        return bars;
      }

      if (tf === '5m') {
        const bars = [];
        let curBucket = -1;
        let curDay = -1;
        let curBar = null;
        for (let k = 0; k < count; k++) {
          const pos = (start + k) % RING_CAP;
          const dIdx = this._ringDay[i][pos];
          const tk = this._ringTick[i][pos];
          const bucket = Math.floor(tk / 5);
          const o = this._ringO[i][pos];
          const h = this._ringH[i][pos];
          const l = this._ringL[i][pos];
          const c = this._ringC[i][pos];
          const v = this._ringV[i][pos];
          if (dIdx !== curDay || bucket !== curBucket) {
            curDay = dIdx;
            curBucket = bucket;
            const startTick = bucket * 5;
            curBar = {
              time: this._ringTime[i][pos],
              dayIndex: dIdx,
              tickOfDay: startTick,
              label: (dIdx !== this.dayIndex ? this.formatDayIndex(dIdx).slice(5) + ' ' : '') + (TIME_STRINGS[startTick] || '09:30'),
              open: o,
              high: h,
              low: l,
              close: c,
              volume: v
            };
            bars.push(curBar);
          } else {
            if (h > curBar.high) curBar.high = h;
            if (l < curBar.low) curBar.low = l;
            curBar.close = c;
            curBar.volume += v;
          }
        }
        return bars;
      }

      return [];
    }

    _transitionRegimeDaily() {
      const row = TRANSITION_MATRIX[this.regime];
      const bias = this.newsEngine ? this.newsEngine.getRegimeBias() : null;
      let p0 = row[0] + (bias ? bias.BULL : 0);
      let p1 = row[1] + (bias ? bias.SIDEWAYS : 0);
      let p2 = row[2] + (bias ? bias.BEAR : 0);
      let p3 = row[3] + (bias ? bias.CRISIS : 0);
      if (p0 < 0.0001) p0 = 0.0001;
      if (p1 < 0.0001) p1 = 0.0001;
      if (p2 < 0.0001) p2 = 0.0001;
      if (p3 < 0.0001) p3 = 0.0001;
      const sum = p0 + p1 + p2 + p3;
      const u = this.rng.uniform() * sum;
      let nextRegime = 3;
      if (u < p0) nextRegime = 0;
      else if (u < p0 + p1) nextRegime = 1;
      else if (u < p0 + p1 + p2) nextRegime = 2;

      const prevRegime = this.regime;
      this.regime = nextRegime;

      // On regime change, nudge GARCH variance slightly toward new regime target so crisis spikes promptly
      if (nextRegime !== prevRegime) {
        const vm = REGIMES[nextRegime].volMult;
        const vmSq = vm * vm;
        const blend = nextRegime === 3 ? 0.35 : 0.12;
        for (let i = 0; i < this._n; i++) {
          const targetV = this._baseDailyVar[i] * vmSq;
          this._variance[i] = this._variance[i] * (1 - blend) + targetV * blend;
          this._sigmaDaily[i] = Math.sqrt(this._variance[i]);
        }
      }

      if (this.newsEngine) {
        this.newsEngine.decayDailyRegimeBias();
      }
    }

    _updateDailyGarch() {
      const vm = REGIMES[this.regime].volMult;
      const vmSq = vm * vm;
      const alpha = 0.08;
      const beta = 0.89;
      const oneMinusAB = 1 - alpha - beta; // 0.03

      for (let i = 0; i < this._n; i++) {
        const prevC = this._prevClose[i];
        const currC = this._price[i];
        let rDay = prevC > 0 ? Math.log(currC / prevC) : 0;
        const baseV = this._baseDailyVar[i];
        const targetV = baseV * vmSq;
        // Winsorize extreme shock contribution to GARCH so jumps cluster vol without making GARCH explosive
        const capR = 3.2 * Math.sqrt(targetV);
        if (rDay > capR) rDay = capR;
        else if (rDay < -capR) rDay = -capR;

        const omega = oneMinusAB * targetV;
        let nextV = omega + alpha * rDay * rDay + beta * this._variance[i];
        const minV = baseV * 0.30;
        const maxV = baseV * 10.0;
        if (nextV < minV) nextV = minV;
        else if (nextV > maxV) nextV = maxV;
        this._variance[i] = nextV;
        this._sigmaDaily[i] = Math.sqrt(nextV);
      }
    }

    _checkCircuitBreaker(i, events) {
      if (!this._isIndex[i]) return;
      const prevC = this._prevClose[i];
      if (prevC <= 0) return;
      const chg = (this._price[i] - prevC) / prevC;
      const level = this._cbLevel[i];
      let triggered = 0;
      let haltDur = 0;
      if (level < 3 && chg <= -0.20) {
        triggered = 3;
        haltDur = Math.max(1, TICKS_PER_DAY - this.tickOfDay);
      } else if (level < 2 && chg <= -0.13) {
        triggered = 2;
        haltDur = 15;
      } else if (level < 1 && chg <= -0.07) {
        triggered = 1;
        haltDur = 15;
      }
      if (triggered > 0) {
        this._cbLevel[i] = triggered;
        this._haltTicks[i] = haltDur;
        if (events) {
          events.push({
            type: 'circuit_breaker',
            symbol: this.instruments[i].symbol,
            name: this.instruments[i].name,
            level: triggered,
            haltTicks: haltDur,
            changePct: chg,
            dateStr: this._currentDateStr,
            timeStr: TIME_STRINGS[Math.min(this.tickOfDay, TICKS_PER_DAY - 1)]
          });
        }
      }
    }

    _startNewDay(events) {
      this._currentDateStr = this.formatDayIndex(this.dayIndex);
      this.isOpen = true;

      // Regime transition at start of new trading day (skip on day 0)
      if (this.dayIndex > 0) {
        this._transitionRegimeDaily();
      }

      // Overnight news shock
      let overnightShocks = null;
      if (this.config.enableNews && this.newsEngine && this.dayIndex > 0) {
        const clock = {
          dayIndex: this.dayIndex,
          tickOfDay: 0,
          totalTicks: this.totalTicks,
          dateStr: this._currentDateStr,
          timeStr: TIME_STRINGS[0]
        };
        const onRes = this.newsEngine.stepOvernight(clock);
        if (onRes.newsItems.length > 0) {
          overnightShocks = onRes.shockMap;
          for (let k = 0; k < onRes.newsItems.length; k++) {
            events.push({ type: 'news', news: onRes.newsItems[k] });
          }
        }
      }

      // Reset daily stats & apply overnight gap (skip gap on day 0)
      const rng = this.rng;
      const gGap = this.dayIndex > 0 ? rng.normal() : 0;
      const rUSGap = this.dayIndex > 0 ? rng.normal() : 0;
      const rAsiaGap = this.dayIndex > 0 ? rng.normal() : 0;
      const ovSqrt = Math.sqrt(OVERNIGHT_VAR_SHARE);
      const regDriftDaily = REGIMES[this.regime].driftOffset / TRADING_DAYS_PER_YEAR;
      const idxList = this._indexIndices;
      const idxGapRet = new Float64Array(idxList.length);

      for (let k = 0; k < idxList.length; k++) {
        const i = idxList[k];
        this._haltTicks[i] = 0;
        this._cbLevel[i] = 0;
        if (this.dayIndex > 0) {
          const sigmaOv = Math.sqrt(this._variance[i]) * ovSqrt;
          const rReg = this._regionCode[i] === 0 ? rUSGap : rAsiaGap;
          const z = this._betaGlobal[i] * gGap + this._gammaReg[i] * rReg + this._idioWeight[i] * rng.normal();
          const driftOv = (this._dailyDrift[i] + regDriftDaily) * OVERNIGHT_VAR_SHARE;
          let newsGap = 0;
          if (overnightShocks) {
            const sym = this.instruments[i].symbol;
            if (overnightShocks[sym]) newsGap += overnightShocks[sym];
          }
          let rGap = driftOv + sigmaOv * z + newsGap;
          if (rGap < -0.22) rGap = -0.22;
          else if (rGap > 0.22) rGap = 0.22;
          idxGapRet[k] = rGap;
          this._price[i] = Math.max(0.01, this._price[i] * Math.exp(rGap));
        }
        this._dayOpen[i] = this._price[i];
        this._dayHigh[i] = this._price[i];
        this._dayLow[i] = this._price[i];
        this._dayVol[i] = 0;
        if (this.dayIndex > 0) {
          this._checkCircuitBreaker(i, events);
        }
      }

      // Stocks overnight gap
      const stkList = this._stockIndices;
      for (let k = 0; k < stkList.length; k++) {
        const i = stkList[k];
        this._haltTicks[i] = 0;
        this._cbLevel[i] = 0;
        if (this.dayIndex > 0) {
          const pIdx = this._parentIdx[i];
          const pGap = idxGapRet[pIdx];
          const sigmaOv = Math.sqrt(this._variance[i]) * ovSqrt;
          let newsGap = 0;
          if (overnightShocks) {
            const sym = this.instruments[i].symbol;
            const sec = this.instruments[i].sector;
            if (overnightShocks[sym]) newsGap += overnightShocks[sym];
            if (overnightShocks[sec]) newsGap += overnightShocks[sec];
          }
          let rGap = this._stockBeta[i] * pGap + sigmaOv * rng.normal() + newsGap;
          if (rGap < -0.30) rGap = -0.30;
          else if (rGap > 0.30) rGap = 0.30;
          this._price[i] = Math.max(0.01, this._price[i] * Math.exp(rGap));
        }
        this._dayOpen[i] = this._price[i];
        this._dayHigh[i] = this._price[i];
        this._dayLow[i] = this._price[i];
        this._dayVol[i] = 0;
      }

      events.push({ type: 'market_open', dayIndex: this.dayIndex, dateStr: this._currentDateStr });
    }

    _endCurrentDay(events) {
      // Save daily OHLCV bars & update GARCH variances
      const dStr = this._currentDateStr;
      for (let i = 0; i < this._n; i++) {
        this._dailyHistory[i].push({
          dayIndex: this.dayIndex,
          dateStr: dStr,
          label: dStr,
          open: this._dayOpen[i],
          high: this._dayHigh[i],
          low: this._dayLow[i],
          close: this._price[i],
          volume: this._dayVol[i]
        });
      }

      this._updateDailyGarch();

      for (let i = 0; i < this._n; i++) {
        this._prevClose[i] = this._price[i];
      }

      events.push({ type: 'market_close', dayIndex: this.dayIndex, dateStr: dStr });

      // Charge overnight financing on bound account at daily close
      if (this._boundAccount && !this._boundAccount.liquidated) {
        this._boundAccount.onDayClose(this);
      }

      this.dayIndex++;
      this.tickOfDay = 0;
    }

    step() {
      // If bound account is liquidated, simulation is permanently frozen
      if (this._boundAccount && this._boundAccount.liquidated) {
        return {
          frozen: true,
          events: [],
          dayIndex: this.dayIndex,
          tickOfDay: this.tickOfDay,
          totalTicks: this.totalTicks,
          dateStr: this._currentDateStr,
          timeStr: TIME_STRINGS[Math.min(this.tickOfDay, TICKS_PER_DAY - 1)],
          isDayStart: false,
          isDayEnd: false
        };
      }

      const events = [];
      let isDayStart = false;
      if (this.tickOfDay === 0) {
        isDayStart = true;
        this._startNewDay(events);
      }

      const tick = this.tickOfDay;
      const timeStr = TIME_STRINGS[tick];
      const clock = {
        dayIndex: this.dayIndex,
        tickOfDay: tick,
        totalTicks: this.totalTicks,
        dateStr: this._currentDateStr,
        timeStr: timeStr
      };

      // Step news engine
      let shockMap = null;
      let newsVolBoost = 0;
      if (this.config.enableNews && this.newsEngine) {
        const nRes = this.newsEngine.stepTick(clock);
        shockMap = nRes.shockMap;
        newsVolBoost = nRes.volBoost;
        if (nRes.newsItems && nRes.newsItems.length > 0) {
          for (let k = 0; k < nRes.newsItems.length; k++) {
            events.push({ type: 'news', news: nRes.newsItems[k] });
          }
        }
      }
      this._newsVolBoost = newsVolBoost;

      const rng = this.rng;
      const uMult = U_SHAPE[tick];
      const tickScale = uMult * Math.sqrt(INTRADAY_VAR_SHARE / TICKS_PER_DAY);
      const newsVolMult = 1 + Math.min(0.85, newsVolBoost * 0.22);
      const regDriftTick = (REGIMES[this.regime].driftOffset / TRADING_DAYS_PER_YEAR) * (INTRADAY_VAR_SHARE / TICKS_PER_DAY);
      const driftIntradayScale = INTRADAY_VAR_SHARE / TICKS_PER_DAY;

      // Global & regional shocks (Student-t df=4 scaled to unit variance)
      const gShock = rng.studentTUnit(4);
      const rUS = rng.studentTUnit(4);
      const rAsia = rng.studentTUnit(4);

      // Update indices first
      const idxList = this._indexIndices;
      const recordIntra = this.config.recordIntraday;
      const trackTape = this.config.trackTape;

      for (let k = 0; k < idxList.length; k++) {
        const i = idxList[k];
        const prevP = this._price[i];

        if (this._haltTicks[i] > 0) {
          this._haltTicks[i]--;
          this._lastRet[i] = 0;
          this._lastVol[i] = 0;
          if (recordIntra) {
            this._pushMinuteBar(i, this.totalTicks, this.dayIndex, tick, prevP, prevP, prevP, prevP, 0);
          }
          continue;
        }

        const sigmaTick = this._sigmaDaily[i] * tickScale * newsVolMult;
        const rReg = this._regionCode[i] === 0 ? rUS : rAsia;
        const eps = rng.studentTUnit(4);
        const z = this._betaGlobal[i] * gShock + this._gammaReg[i] * rReg + this._idioWeight[i] * eps;
        const drift = this._dailyDrift[i] * driftIntradayScale + regDriftTick;
        let newsShock = 0;
        if (shockMap) {
          const sym = this.instruments[i].symbol;
          if (shockMap[sym]) newsShock = shockMap[sym];
        }

        let ret = drift + sigmaTick * z + newsShock;
        if (ret < -0.12) ret = -0.12;
        else if (ret > 0.12) ret = 0.12;

        const nextP = Math.max(0.01, prevP * Math.exp(ret));
        this._price[i] = nextP;
        this._lastRet[i] = ret;

        // Synthesize realistic intra-minute high/low wiggle
        const absRet = Math.abs(ret);
        const wick = Math.max(sigmaTick * 0.45, absRet * 0.25);
        const barO = prevP;
        const barC = nextP;
        const barH = Math.max(barO, barC) * (1 + wick * rng.uniform());
        const barL = Math.max(0.01, Math.min(barO, barC) * (1 - wick * rng.uniform()));

        if (barH > this._dayHigh[i]) this._dayHigh[i] = barH;
        if (barL < this._dayLow[i]) this._dayLow[i] = barL;

        const volMag = 1 + (sigmaTick > 0 ? Math.min(8, (absRet / sigmaTick) * 1.4) : 0) + newsVolBoost * 1.2;
        const vol = Math.round(this._baseTickVol[i] * uMult * volMag * (0.55 + 0.9 * rng.uniform()));
        this._lastVol[i] = vol;
        this._dayVol[i] += vol;

        if (recordIntra) {
          this._pushMinuteBar(i, this.totalTicks, this.dayIndex, tick, barO, barH, barL, barC, vol);
        }
        if (trackTape) {
          this._pushTape(i, timeStr, nextP, vol, ret >= 0 ? 1 : -1);
        }

        this._checkCircuitBreaker(i, events);
      }

      // Sector shocks for stocks
      const secShocks = this._sectorShocks;
      for (let s = 0; s < secShocks.length; s++) {
        secShocks[s] = rng.normal() * 0.00055 * uMult;
      }

      // Update stocks
      const stkList = this._stockIndices;
      for (let k = 0; k < stkList.length; k++) {
        const i = stkList[k];
        const prevP = this._price[i];
        const pIdx = this._parentIdx[i];
        const parentRet = this._lastRet[pIdx];

        const sigmaIdio = this._sigmaDaily[i] * tickScale * newsVolMult;
        const eps = rng.studentTUnit(4);
        const secRet = secShocks[this._sectorIdx[i]];
        let newsShock = 0;
        if (shockMap) {
          const sym = this.instruments[i].symbol;
          const sec = this.instruments[i].sector;
          if (shockMap[sym]) newsShock += shockMap[sym];
          if (shockMap[sec]) newsShock += shockMap[sec];
        }

        let ret = this._stockBeta[i] * parentRet + secRet + sigmaIdio * eps + newsShock;
        if (ret < -0.18) ret = -0.18;
        else if (ret > 0.18) ret = 0.18;

        const nextP = Math.max(0.01, prevP * Math.exp(ret));
        this._price[i] = nextP;
        this._lastRet[i] = ret;

        const absRet = Math.abs(ret);
        const wick = Math.max(sigmaIdio * 0.45, absRet * 0.25);
        const barO = prevP;
        const barC = nextP;
        const barH = Math.max(barO, barC) * (1 + wick * rng.uniform());
        const barL = Math.max(0.01, Math.min(barO, barC) * (1 - wick * rng.uniform()));

        if (barH > this._dayHigh[i]) this._dayHigh[i] = barH;
        if (barL < this._dayLow[i]) this._dayLow[i] = barL;

        const volMag = 1 + (sigmaIdio > 0 ? Math.min(10, (absRet / sigmaIdio) * 1.4) : 0) + newsVolBoost * 1.2;
        const vol = Math.round(this._baseTickVol[i] * uMult * volMag * (0.5 + rng.uniform()));
        this._lastVol[i] = vol;
        this._dayVol[i] += vol;

        if (recordIntra) {
          this._pushMinuteBar(i, this.totalTicks, this.dayIndex, tick, barO, barH, barL, barC, vol);
        }
        if (trackTape) {
          this._pushTape(i, timeStr, nextP, vol, ret >= 0 ? 1 : -1);
        }
      }

      // Advance clock counters
      this.tickOfDay++;
      this.totalTicks++;

      // Risk / limit / SL-TP / liquidation check on bound account every tick (including after gaps & news shocks)
      if (this._boundAccount && !this._boundAccount.liquidated) {
        const acctEvents = this._boundAccount.onTick(this, events);
        if (acctEvents && acctEvents.length > 0) {
          for (let k = 0; k < acctEvents.length; k++) {
            events.push(acctEvents[k]);
          }
        }
      }

      let isDayEnd = false;
      if (this.tickOfDay >= TICKS_PER_DAY) {
        isDayEnd = true;
        this._endCurrentDay(events);
      }

      return {
        frozen: !!(this._boundAccount && this._boundAccount.liquidated),
        events: events,
        dayIndex: this.dayIndex,
        tickOfDay: this.tickOfDay,
        totalTicks: this.totalTicks,
        dateStr: this._currentDateStr,
        timeStr: timeStr,
        isDayStart: isDayStart,
        isDayEnd: isDayEnd
      };
    }

    // Pre-generate N complete trading days of history silently using the exact same engine
    pregenerateHistory(numDays) {
      const prevTrackTape = this.config.trackTape;
      this.config.trackTape = false;
      const targetTicks = numDays * TICKS_PER_DAY;
      for (let t = 0; t < targetTicks; t++) {
        // Enable tape only on the final day so tape is populated on startup
        if (t === targetTicks - 40) {
          this.config.trackTape = prevTrackTape;
        }
        this.step();
      }
      this.config.trackTape = prevTrackTape;
    }
  }

  Market.TICKS_PER_DAY = TICKS_PER_DAY;
  Market.TRADING_DAYS_PER_YEAR = TRADING_DAYS_PER_YEAR;
  Market.SPREAD_RATE = SPREAD_RATE;
  Market.INDEX_SPECS = INDEX_SPECS;
  Market.STOCK_SPECS = STOCK_SPECS;

  SIM.Market = Market;
})(typeof window !== 'undefined' ? window : globalThis);
