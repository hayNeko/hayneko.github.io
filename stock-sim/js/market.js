(function (root) {
  'use strict';
  const SIM = (root.SIM = root.SIM || {});

  const TICKS_PER_DAY = 1440; // Full 24h day: 00:00 to 23:59 (1440 minutes)
  const EQUITY_OPEN_TICK = 9 * 60 + 30; // 09:30 (tick 570)
  const EQUITY_CLOSE_TICK = 16 * 60 + 30; // 16:30 (tick 990)
  const EQUITY_TICKS_PER_DAY = EQUITY_CLOSE_TICK - EQUITY_OPEN_TICK; // 420 minutes (7h)
  const TRADING_DAYS_PER_YEAR = 252;
  const INTRADAY_VAR_SHARE = 0.75;
  const OVERNIGHT_VAR_SHARE = 0.25;
  const SPREAD_RATE = 0.0002; // 0.02% total spread (ask - bid)
  const HALF_SPREAD = SPREAD_RATE * 0.5;
  const MAX_INTRADAY_DAYS = 5;
  const RING_CAP = TICKS_PER_DAY * MAX_INTRADAY_DAYS;

  // Exact Brownian-bridge extreme value synthesis for daily high/low given open, close and intraday log-vol
  function synthDailyHighLow(open, close, sigmaIntra, rng, minFloor, maxCap) {
    const safeO = open > 1e-12 ? open : 1e-12;
    const safeC = close > 1e-12 ? close : 1e-12;
    const delta = Math.log(safeC / safeO);
    const sig = Math.max(sigmaIntra, Math.abs(delta) * 0.25, 1e-5);
    const sig2 = sig * sig;
    let u1 = rng.uniform();
    let u2 = rng.uniform();
    if (u1 < 0.0005) u1 = 0.0005;
    if (u2 < 0.0005) u2 = 0.0005;
    const maxLog = 0.5 * (delta + Math.sqrt(delta * delta - 2 * sig2 * Math.log(u1)));
    const minLog = 0.5 * (delta - Math.sqrt(delta * delta - 2 * sig2 * Math.log(u2)));
    const cappedMax = Math.min(maxLog, Math.max(0, delta) + sig * 3.8);
    const cappedMin = Math.max(minLog, Math.min(0, delta) - sig * 3.8);
    let high = safeO * Math.exp(cappedMax);
    let low = safeO * Math.exp(cappedMin);
    const hiBound = Math.max(open, close);
    const loBound = Math.min(open, close);
    if (high < hiBound) high = hiBound;
    if (low > loBound) low = loBound;
    if (minFloor > 0 && low < minFloor) low = minFloor;
    if (maxCap > 0 && high > maxCap) high = maxCap;
    if (high < low) high = low;
    return { high: high, low: low };
  }

  // Precomputed "HH:MM" strings for ticks 0..1439 (00:00..23:59)
  const TIME_STRINGS = new Array(TICKS_PER_DAY);
  for (let t = 0; t < TICKS_PER_DAY; t++) {
    const hh = Math.floor(t / 60);
    const mm = t % 60;
    TIME_STRINGS[t] = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  }

  // Precomputed U-shaped intraday volatility multiplier for equity session (09:30..16:30, 420 ticks), normalized so mean(u^2) = 1
  const U_SHAPE = new Float64Array(EQUITY_TICKS_PER_DAY);
  (function initUShape() {
    let sumSq = 0;
    for (let t = 0; t < EQUITY_TICKS_PER_DAY; t++) {
      const x = t / (EQUITY_TICKS_PER_DAY - 1);
      const raw = 0.72 + 0.90 * Math.exp(-x / 0.11) + 0.70 * Math.exp(-(1 - x) / 0.11);
      U_SHAPE[t] = raw;
      sumSq += raw * raw;
    }
    const rms = Math.sqrt(sumSq / EQUITY_TICKS_PER_DAY);
    for (let t = 0; t < EQUITY_TICKS_PER_DAY; t++) {
      U_SHAPE[t] /= rms;
    }
  })();

  // Regime Markov Chain definitions
  // States: 0 = BULL, 1 = SIDEWAYS, 2 = BEAR, 3 = CRISIS, 4 = BUBBLE, 5 = CRASH
  const REGIMES = [
    { name: 'BULL',     label: '牛市', volMult: 0.76, driftOffset:  0.11 },
    { name: 'SIDEWAYS', label: '震荡', volMult: 0.94, driftOffset: -0.02 },
    { name: 'BEAR',     label: '熊市', volMult: 1.32, driftOffset: -0.26 },
    { name: 'CRISIS',   label: '危机', volMult: 2.55, driftOffset: -0.82 },
    { name: 'BUBBLE',   label: '泡沫', volMult: 1.42, driftOffset:  0.60 },
    { name: 'CRASH',    label: '股灾', volMult: 3.35, driftOffset: -2.05 }
  ];

  // Daily transition probability matrix (rows sum to 1)
  // Bull longest, Sideways/Bear moderate, Crisis short; rare BUBBLE (~0.09%/d from Bull) with elevated CRASH pop risk!
  const TRANSITION_MATRIX = [
    [0.9932, 0.0045, 0.0011, 0.0003, 0.0009, 0.0000], // from BULL
    [0.0080, 0.9866, 0.0042, 0.0008, 0.0004, 0.0000], // from SIDEWAYS
    [0.0020, 0.0090, 0.9845, 0.0040, 0.0000, 0.0005], // from BEAR
    [0.0000, 0.0150, 0.0310, 0.9500, 0.0000, 0.0040], // from CRISIS
    [0.0040, 0.0040, 0.0100, 0.0030, 0.9700, 0.0090], // from BUBBLE (euphoria -> high snap-to-CRASH / BEAR risk)
    [0.0000, 0.0080, 0.0360, 0.0460, 0.0000, 0.9100]  // from CRASH (short violent crash wave -> CRISIS/BEAR)
  ];

  // Fictional market indices
  const INDEX_SPECS = [
    {
      symbol: 'NQX',
      name: '星港科技综合指数',
      type: 'index',
      board: 'equity',
      isBoardHead: true,
      region: 'US',
      sector: 'tech',
      basePrice: 15000,
      targetVol: 0.24,
      targetDrift: 0.10,
      betaGlobal: 0.84,
      gammaRegional: 0.40,
      baseDayVol: 4800000,
      decimals: 2,
      spread: 0.0002,
      feeRate: 0.0005,
      maxLeverage: 100,
      financeRate: 0.05,
      traits: '科技高弹性宽基，对利率与科技突破新闻高度敏感，触发7/13/20%熔断'
    },
    {
      symbol: 'DJW',
      name: '大西洋工业30',
      type: 'index',
      board: 'equity',
      isBoardHead: true,
      region: 'US',
      sector: 'industrial',
      basePrice: 38000,
      targetVol: 0.15,
      targetDrift: 0.07,
      betaGlobal: 0.80,
      gammaRegional: 0.42,
      baseDayVol: 3200000,
      decimals: 2,
      spread: 0.0002,
      feeRate: 0.0005,
      maxLeverage: 100,
      financeRate: 0.05,
      traits: '蓝筹工业稳健指数，波动相对较低，对能源、贸易与制造周期敏感'
    },
    {
      symbol: 'SPR',
      name: '联邦500',
      type: 'index',
      board: 'equity',
      isBoardHead: true,
      region: 'US',
      sector: 'broad',
      basePrice: 5000,
      targetVol: 0.17,
      targetDrift: 0.08,
      betaGlobal: 0.88,
      gammaRegional: 0.36,
      baseDayVol: 6500000,
      decimals: 2,
      spread: 0.0002,
      feeRate: 0.0005,
      maxLeverage: 100,
      financeRate: 0.05,
      traits: '跨行业大盘基准，全球风险因子载荷最高，走势均衡稳健'
    },
    {
      symbol: 'TKX',
      name: '东瀛225',
      type: 'index',
      board: 'equity',
      isBoardHead: true,
      region: 'ASIA',
      sector: 'export_jp',
      basePrice: 33000,
      targetVol: 0.20,
      targetDrift: 0.05,
      betaGlobal: 0.55,
      gammaRegional: 0.55,
      baseDayVol: 2800000,
      decimals: 2,
      spread: 0.0002,
      feeRate: 0.0005,
      maxLeverage: 100,
      financeRate: 0.05,
      traits: '出口导向型指数，受东瀛央行政策、日元汇率及地震事件影响显著'
    },
    {
      symbol: 'HSX',
      name: '香江恒升指数',
      type: 'index',
      board: 'equity',
      isBoardHead: true,
      region: 'ASIA',
      sector: 'asia_broad',
      basePrice: 17000,
      targetVol: 0.26,
      targetDrift: 0.03,
      betaGlobal: 0.52,
      gammaRegional: 0.55,
      baseDayVol: 3900000,
      decimals: 2,
      spread: 0.0002,
      feeRate: 0.0005,
      maxLeverage: 100,
      financeRate: 0.05,
      traits: '高波动离岸亚太市场，对监管动态与区域流动性变化反应剧烈'
    },
    {
      symbol: 'KSX',
      name: '汉城综合指数',
      type: 'index',
      board: 'equity',
      isBoardHead: true,
      region: 'ASIA',
      sector: 'kr_tech',
      basePrice: 2650,
      targetVol: 0.22,
      targetDrift: 0.05,
      betaGlobal: 0.62,
      gammaRegional: 0.54,
      baseDayVol: 3600000,
      decimals: 2,
      spread: 0.0002,
      feeRate: 0.0005,
      maxLeverage: 100,
      financeRate: 0.05,
      traits: '高丽半导体与出口制造权重极高，对芯片周期、韩元与半岛地缘敏感，易现急涨急跌与双向熔断'
    },
    {
      symbol: 'FTS',
      name: '伦城富时100',
      type: 'index',
      board: 'equity',
      isBoardHead: true,
      region: 'EU',
      sector: 'uk_broad',
      basePrice: 8200,
      targetVol: 0.14,
      targetDrift: 0.05,
      betaGlobal: 0.72,
      gammaRegional: 0.48,
      baseDayVol: 3100000,
      decimals: 2,
      spread: 0.0002,
      feeRate: 0.0005,
      maxLeverage: 100,
      financeRate: 0.05,
      traits: '英伦跨国能源矿业与金融蓝筹基准，低波高股息防御特征，常与银镑汇率呈反向联动'
    },
    {
      symbol: 'DXG',
      name: '德意志40',
      type: 'index',
      board: 'equity',
      isBoardHead: true,
      region: 'EU',
      sector: 'eu_industrial',
      basePrice: 18500,
      targetVol: 0.19,
      targetDrift: 0.06,
      betaGlobal: 0.76,
      gammaRegional: 0.50,
      baseDayVol: 3400000,
      decimals: 2,
      spread: 0.0002,
      feeRate: 0.0005,
      maxLeverage: 100,
      financeRate: 0.05,
      traits: '莱茵精密制造与汽车工业核心基准，对欧洲央行政策、能源成本与出口景气高度敏感'
    },
    {
      symbol: 'PRX',
      name: '巴黎40',
      type: 'index',
      board: 'equity',
      isBoardHead: true,
      region: 'EU',
      sector: 'eu_luxury',
      basePrice: 7600,
      targetVol: 0.18,
      targetDrift: 0.055,
      betaGlobal: 0.75,
      gammaRegional: 0.51,
      baseDayVol: 2950000,
      decimals: 2,
      spread: 0.0002,
      feeRate: 0.0005,
      maxLeverage: 100,
      financeRate: 0.05,
      traits: '欧陆奢侈品、航空与消费巨头代表，紧密跟随欧股大盘及全球高端消费周期'
    },
    {
      symbol: 'SHX',
      name: '沪申300',
      type: 'index',
      board: 'equity',
      isBoardHead: true,
      region: 'ASIA',
      sector: 'cn_broad',
      basePrice: 3800,
      targetVol: 0.25,
      targetDrift: 0.04,
      betaGlobal: 0.42,
      gammaRegional: 0.62,
      baseDayVol: 5800000,
      decimals: 2,
      spread: 0.0002,
      feeRate: 0.0005,
      maxLeverage: 100,
      financeRate: 0.05,
      traits: '内陆核心蓝筹宽基，政策与流动性驱动鲜明，牛市急拉逼空、危机时情绪化急杀'
    }
  ];

  // Secular multi-year structural cycle labels per equity index (Japanese Lost Decade / Dot-Com Boom-Bust)
  const SECULAR_PHASE_NAMES = ['NORMAL', 'MEGA_BUBBLE', 'BUBBLE_COLLAPSE', 'LOST_DECADE', 'SECULAR_RECOVERY'];
  const SECULAR_PHASE_LABELS = ['', '超级泡沫', '泡沫崩盘', '长期套牢', '结构复苏'];
  const SECULAR_PROPENSITY = {
    TKX: 1.40,
    SHX: 1.30,
    HSX: 1.20,
    NQX: 1.20,
    KSX: 1.15,
    DXG: 0.85,
    PRX: 0.80,
    SPR: 0.70,
    DJW: 0.50,
    FTS: 0.45
  };

  // 27 fictional individual stocks (2-4 per index) with baseline Market Cap ($B), Fair P/E & Exchange Daily Price Limit
  // dailyLimit: null => 无涨跌幅限制 (US / HK / EU); 0.10/0.20/0.30 => 涨跌停板 (CN / JP / KR)
  const STOCK_SPECS = [
    // NQX (4) — US: 无涨跌幅限制
    { symbol: 'SLSC', name: '星链半导体',   parentIndex: 'NQX', region: 'US',   sector: 'tech_semi',     basePrice: 420,  beta: 1.35, idioVol: 0.32, baseDayVol: 1850000, baseMarketCapB: 2450, basePE: 42.0, dailyLimit: null, traits: '高弹性芯片龙头，无涨跌幅限制，随星港科技放大波动，受AI与出口管制新闻驱动' },
    { symbol: 'QCLD', name: '量子云科技',   parentIndex: 'NQX', region: 'US',   sector: 'tech_cloud',    basePrice: 280,  beta: 1.25, idioVol: 0.30, baseDayVol: 1420000, baseMarketCapB: 1820, basePE: 34.0, dailyLimit: null, traits: '云算力成长股，无涨跌幅限制，对利率预期及企业IT支出周期敏感' },
    { symbol: 'NRAI', name: '神经智算',     parentIndex: 'NQX', region: 'US',   sector: 'tech_ai',       basePrice: 560,  beta: 1.45, idioVol: 0.36, baseDayVol: 2100000, baseMarketCapB: 1350, basePE: 58.0, dailyLimit: null, traits: 'AI算法高贝塔标的，无涨跌幅限制，财报与技术发布易引发大幅飙升或急挫' },
    { symbol: 'PXEV', name: '极光智行',     parentIndex: 'NQX', region: 'US',   sector: 'tech_ev',       basePrice: 190,  beta: 1.30, idioVol: 0.34, baseDayVol: 1650000, baseMarketCapB: 680,  basePE: 48.0, dailyLimit: null, traits: '智能电动车标的，无涨跌幅限制，高个体波动，对召回与交付新闻敏感' },
    // DJW (3) — US: 无涨跌幅限制
    { symbol: 'NCST', name: '北岬钢铁',     parentIndex: 'DJW', region: 'US',   sector: 'industrial',    basePrice: 85,   beta: 1.10, idioVol: 0.24, baseDayVol: 980000,  baseMarketCapB: 48,   basePE: 11.5, dailyLimit: null, traits: '传统周期制造股，无涨跌幅限制，受关税政策与基建需求牵动' },
    { symbol: 'ATLN', name: '大西洋能源',   parentIndex: 'DJW', region: 'US',   sector: 'energy',        basePrice: 115,  beta: 0.95, idioVol: 0.25, baseDayVol: 1120000, baseMarketCapB: 420,  basePE: 12.8, dailyLimit: null, traits: '能源巨头，无涨跌幅限制，油价冲击与地缘冲突时往往逆势走强' },
    { symbol: 'VGBK', name: '联合大通银行', parentIndex: 'DJW', region: 'US',   sector: 'finance',       basePrice: 145,  beta: 1.15, idioVol: 0.25, baseDayVol: 1350000, baseMarketCapB: 560,  basePE: 11.8, dailyLimit: null, traits: '大型综合银行，无涨跌幅限制，对利率曲线与银行业流动性风险敏感' },
    // SPR (3) — US: 无涨跌幅限制
    { symbol: 'HMED', name: '联邦医药',     parentIndex: 'SPR', region: 'US',   sector: 'healthcare',    basePrice: 210,  beta: 0.80, idioVol: 0.22, baseDayVol: 880000,  baseMarketCapB: 490,  basePE: 21.5, dailyLimit: null, traits: '防御型医药龙头，无涨跌幅限制，临床审批消息易引发单日大幅跳空' },
    { symbol: 'OMRT', name: '环宇零售',     parentIndex: 'SPR', region: 'US',   sector: 'consumer',      basePrice: 165,  beta: 0.90, idioVol: 0.21, baseDayVol: 1050000, baseMarketCapB: 520,  basePE: 26.0, dailyLimit: null, traits: '消费零售白马，无涨跌幅限制，紧密跟踪就业与通胀数据' },
    { symbol: 'ARDF', name: '天盾防务',     parentIndex: 'SPR', region: 'US',   sector: 'defense',       basePrice: 310,  beta: 0.85, idioVol: 0.23, baseDayVol: 720000,  baseMarketCapB: 135,  basePE: 18.5, dailyLimit: null, traits: '国防军工标的，无涨跌幅限制，地缘冲突升温时具备对冲属性' },
    // TKX (3) — JP: ±20% 涨跌停板
    { symbol: 'SKMT', name: '樱岛汽车',     parentIndex: 'TKX', region: 'ASIA', sector: 'auto_jp',       basePrice: 3200, beta: 1.15, idioVol: 0.25, baseDayVol: 940000,  baseMarketCapB: 285,  basePE: 10.2, dailyLimit: 0.20, traits: '出口型整车龙头（日股 ±20% 涨跌停），受益于日元走弱、承压于关税摩擦' },
    { symbol: 'FJRB', name: '富士重工精机', parentIndex: 'TKX', region: 'ASIA', sector: 'industrial_jp', basePrice: 5400, beta: 1.20, idioVol: 0.27, baseDayVol: 680000,  baseMarketCapB: 68,   basePE: 19.5, dailyLimit: 0.20, traits: '精密制造与自动化设备商（日股 ±20% 涨跌停），随全球资本开支起伏' },
    { symbol: 'KYEL', name: '京阪微电',     parentIndex: 'TKX', region: 'ASIA', sector: 'tech_semi',     basePrice: 8900, beta: 1.30, idioVol: 0.29, baseDayVol: 590000,  baseMarketCapB: 115,  basePE: 28.0, dailyLimit: 0.20, traits: '半导体材料与元件商（日股 ±20% 涨跌停），兼具东瀛大盘与科技双属性' },
    // HSX (3) — HK: 无涨跌幅限制
    { symbol: 'HKNT', name: '维港互联',     parentIndex: 'HSX', region: 'ASIA', sector: 'asia_tech',     basePrice: 340,  beta: 1.25, idioVol: 0.34, baseDayVol: 1750000, baseMarketCapB: 460,  basePE: 17.5, dailyLimit: null, traits: '亚太平台科技股（港股无涨跌幅限制），高弹性，对监管与财报高度敏感' },
    { symbol: 'LION', name: '狮子山金控',   parentIndex: 'HSX', region: 'ASIA', sector: 'finance',       basePrice: 68,   beta: 1.05, idioVol: 0.25, baseDayVol: 1580000, baseMarketCapB: 165,  basePE: 8.8,  dailyLimit: null, traits: '离岸金融控股标的（港股无涨跌幅限制），息差预期与宏观信用周期主导' },
    { symbol: 'DRGN', name: '南海新能源',   parentIndex: 'HSX', region: 'ASIA', sector: 'energy',        basePrice: 125,  beta: 1.20, idioVol: 0.32, baseDayVol: 1280000, baseMarketCapB: 128,  basePE: 22.0, dailyLimit: null, traits: '新能源产业链高波标的（港股无涨跌幅限制），兼具能源价格与成长属性' },
    // KSX (3) — KR: ±30% 涨跌停板
    { symbol: 'SMEL', name: '三洋电子',     parentIndex: 'KSX', region: 'ASIA', sector: 'tech_semi',     basePrice: 72000,  beta: 1.20, idioVol: 0.28, baseDayVol: 1950000, baseMarketCapB: 340, basePE: 13.5, dailyLimit: 0.30, traits: '高丽存储与消费电子权重（韩股 ±30% 涨跌停），紧跟全球半导体周期' },
    { symbol: 'HKYN', name: '海力晶储',     parentIndex: 'KSX', region: 'ASIA', sector: 'tech_semi',     basePrice: 185000, beta: 1.40, idioVol: 0.35, baseDayVol: 1550000, baseMarketCapB: 105, basePE: 16.5, dailyLimit: 0.30, traits: '高带宽内存高弹性标的（韩股 ±30% 涨跌停），AI算力周期放大器' },
    { symbol: 'HYDM', name: '现代动力',     parentIndex: 'KSX', region: 'ASIA', sector: 'kr_tech',       basePrice: 240000, beta: 1.10, idioVol: 0.26, baseDayVol: 890000,  baseMarketCapB: 46,  basePE: 6.8,  dailyLimit: 0.30, traits: '出口型整车龙头（韩股 ±30% 涨跌停），受益于汉城圜走弱与欧美销量扩张' },
    // FTS (2) — UK: 无涨跌幅限制
    { symbol: 'BPOG', name: '不列颠石油',   parentIndex: 'FTS', region: 'EU',   sector: 'energy',        basePrice: 460,   beta: 1.05, idioVol: 0.24, baseDayVol: 1450000, baseMarketCapB: 88,  basePE: 9.6,  dailyLimit: null, traits: '英伦能源巨头（欧股无涨跌幅限制），高股息防御且受国际油价驱动明显' },
    { symbol: 'AZPH', name: '阿斯利医药',   parentIndex: 'FTS', region: 'EU',   sector: 'healthcare',    basePrice: 11800, beta: 0.85, idioVol: 0.22, baseDayVol: 780000,  baseMarketCapB: 235, basePE: 24.5, dailyLimit: null, traits: '跨国创新药龙头（欧股无涨跌幅限制），对临床研发与审批高度敏感' },
    // DXG (2) — DE: 无涨跌幅限制
    { symbol: 'VWMG', name: '莱茵大众',     parentIndex: 'DXG', region: 'EU',   sector: 'eu_industrial', basePrice: 115,   beta: 1.15, idioVol: 0.27, baseDayVol: 1120000, baseMarketCapB: 58,  basePE: 5.8,  dailyLimit: null, traits: '欧洲传统汽车巨头（欧股无涨跌幅限制），受电动化转型与能源成本影响显著' },
    { symbol: 'SMNS', name: '西门电工',     parentIndex: 'DXG', region: 'EU',   sector: 'eu_industrial', basePrice: 175,   beta: 1.10, idioVol: 0.24, baseDayVol: 960000,  baseMarketCapB: 148, basePE: 16.8, dailyLimit: null, traits: '工业自动化与电气龙头（欧股无涨跌幅限制），欧洲制造业资本开支晴雨表' },
    // PRX (2) — FR: 无涨跌幅限制
    { symbol: 'LVMX', name: '卢浮奢品',     parentIndex: 'PRX', region: 'EU',   sector: 'eu_luxury',     basePrice: 680,   beta: 1.15, idioVol: 0.26, baseDayVol: 840000,  baseMarketCapB: 370, basePE: 23.5, dailyLimit: null, traits: '全球奢侈品帝国（欧股无涨跌幅限制），高度敏感于亚太与欧美高端消费景气' },
    { symbol: 'AIRB', name: '欧航客机',     parentIndex: 'PRX', region: 'EU',   sector: 'eu_industrial', basePrice: 145,   beta: 1.10, idioVol: 0.25, baseDayVol: 760000,  baseMarketCapB: 122, basePE: 27.0, dailyLimit: null, traits: '航空航天制造龙头（欧股无涨跌幅限制），周期性强，受订单交付与地缘牵动' },
    // SHX (2) — CN: 主板 ±10% / 创业板 ±20% 涨跌停
    { symbol: 'MTAI', name: '黔台酒业',     parentIndex: 'SHX', region: 'ASIA', sector: 'cn_broad',      basePrice: 1580,  beta: 1.05, idioVol: 0.27, baseDayVol: 1320000, baseMarketCapB: 280, basePE: 24.0, dailyLimit: 0.10, traits: '内陆主板消费核心（±10% 涨跌停），流动性宽松周期弹性突出' },
    { symbol: 'CATB', name: '宁川时代',     parentIndex: 'SHX', region: 'ASIA', sector: 'energy',        basePrice: 215,   beta: 1.30, idioVol: 0.34, baseDayVol: 1760000, baseMarketCapB: 145, basePE: 19.5, dailyLimit: 0.20, traits: '内陆新能源成长龙头（±20% 涨跌停），高贝塔成长特征显著' }
  ];

  // FX Market (board: 'fx') — low volatility, mean-reverting, safe-haven dynamics, no circuit breaker
  const FX_SPECS = [
    {
      symbol: 'FDX',
      name: '联邦元指数',
      type: 'fx',
      board: 'fx',
      isBoardHead: true,
      parentIndex: null,
      region: 'FX',
      sector: 'fx_usd',
      basePrice: 104.00,
      targetVol: 0.07,
      aD: 1.0,
      aR: -0.25,
      carryDrift: 0.0,
      halfLifeDays: 120,
      decimals: 3,
      spread: 0.00004,
      feeRate: 0.0001,
      maxLeverage: 100,
      financeRate: 0.03,
      baseDayVol: 5200000,
      traits: '外汇主基准，低波动均值回归，市场危机避险时往往走强，无熔断'
    },
    {
      symbol: 'ERO/FDU',
      name: '欧罗/联邦元',
      type: 'fx',
      board: 'fx',
      isBoardHead: false,
      parentIndex: 'FDX',
      region: 'FX',
      sector: 'fx_eur',
      basePrice: 1.0850,
      targetVol: 0.075,
      aD: -0.9,
      aR: 0.0,
      carryDrift: 0.0,
      halfLifeDays: 120,
      decimals: 5,
      spread: 0.00004,
      feeRate: 0.0001,
      maxLeverage: 100,
      financeRate: 0.03,
      baseDayVol: 6100000,
      traits: '主力直盘货币对，与联邦元指数强负相关，点差极低且均值回归'
    },
    {
      symbol: 'SLP/FDU',
      name: '银镑/联邦元',
      type: 'fx',
      board: 'fx',
      isBoardHead: false,
      parentIndex: 'FDX',
      region: 'FX',
      sector: 'fx_gbp',
      basePrice: 1.2650,
      targetVol: 0.085,
      aD: -0.75,
      aR: 0.0,
      carryDrift: 0.0,
      halfLifeDays: 120,
      polJumpProb: 1 / (95 * TICKS_PER_DAY),
      decimals: 5,
      spread: 0.00004,
      feeRate: 0.0001,
      maxLeverage: 100,
      financeRate: 0.03,
      baseDayVol: 3400000,
      traits: '负相关联邦元，偶发自身财政与政治风险跳空，波动略高于欧罗'
    },
    {
      symbol: 'FDU/TKY',
      name: '联邦元/东瀛円',
      type: 'fx',
      board: 'fx',
      isBoardHead: false,
      parentIndex: 'FDX',
      region: 'FX',
      sector: 'fx_jpy',
      basePrice: 148.50,
      targetVol: 0.10,
      aD: 0.6,
      aR: 0.35,
      carryDrift: 0.015,
      halfLifeDays: 120,
      carryUnwindProb: 1 / (120 * TICKS_PER_DAY),
      decimals: 3,
      spread: 0.00004,
      feeRate: 0.0001,
      maxLeverage: 100,
      financeRate: 0.03,
      baseDayVol: 4800000,
      traits: '典型套息与避险货币对，风险恶化时东瀛円升值下跌，偶发套息平仓闪崩'
    },
    {
      symbol: 'FDU/HKY',
      name: '联邦元/香江元',
      type: 'fx',
      board: 'fx',
      isBoardHead: false,
      parentIndex: 'FDX',
      region: 'FX',
      sector: 'fx_hkd',
      basePrice: 7.8000,
      targetVol: 0.01,
      aD: 0.15,
      aR: 0.0,
      carryDrift: 0.0,
      halfLifeDays: 2,
      pegBase: 7.80,
      pegMin: 7.75,
      pegMax: 7.85,
      decimals: 4,
      spread: 0.00002,
      feeRate: 0.0001,
      maxLeverage: 100,
      financeRate: 0.03,
      baseDayVol: 2200000,
      traits: '联系汇率机制，强均值回归至 7.8000 并严格锁定于 7.75–7.85 窄幅区间'
    },
    {
      symbol: 'FDU/HNW',
      name: '联邦元/汉城圜',
      type: 'fx',
      board: 'fx',
      isBoardHead: false,
      parentIndex: 'FDX',
      region: 'FX',
      sector: 'fx_krw',
      basePrice: 1350.00,
      targetVol: 0.095,
      aD: 0.72,
      aR: -0.35,
      carryDrift: 0.004,
      halfLifeDays: 110,
      decimals: 2,
      spread: 0.00005,
      feeRate: 0.0001,
      maxLeverage: 100,
      financeRate: 0.03,
      baseDayVol: 3200000,
      traits: '高丽风险情绪晴雨表，危机避险或半岛波动时汉城圜承压跳涨，与汉城股市常呈负相关'
    },
    {
      symbol: 'FDU/RMN',
      name: '联邦元/人明币',
      type: 'fx',
      board: 'fx',
      isBoardHead: false,
      parentIndex: 'FDX',
      region: 'FX',
      sector: 'fx_cnh',
      basePrice: 7.2200,
      targetVol: 0.052,
      aD: 0.65,
      aR: -0.18,
      carryDrift: 0.0,
      halfLifeDays: 75,
      decimals: 4,
      spread: 0.00004,
      feeRate: 0.0001,
      maxLeverage: 100,
      financeRate: 0.03,
      baseDayVol: 4100000,
      traits: '离岸有管理浮动汇率，波动相对温和、均值回归偏强，受利差与贸易政策影响'
    },
    {
      symbol: 'FDU/SWF',
      name: '联邦元/瑞朗',
      type: 'fx',
      board: 'fx',
      isBoardHead: false,
      parentIndex: 'FDX',
      region: 'FX',
      sector: 'fx_chf',
      basePrice: 0.88500,
      targetVol: 0.080,
      aD: 0.80,
      aR: 0.30,
      carryDrift: -0.008,
      halfLifeDays: 120,
      decimals: 5,
      spread: 0.00004,
      feeRate: 0.0001,
      maxLeverage: 100,
      financeRate: 0.03,
      baseDayVol: 3600000,
      traits: '欧洲终极避险货币，经济危机或地缘冲突时瑞朗大幅升值压低汇价'
    },
    {
      symbol: 'AOD/FDU',
      name: '澳联元/联邦元',
      type: 'fx',
      board: 'fx',
      isBoardHead: false,
      parentIndex: 'FDX',
      region: 'FX',
      sector: 'fx_aud',
      basePrice: 0.66500,
      targetVol: 0.105,
      aD: -0.78,
      aR: 0.42,
      carryDrift: 0.005,
      halfLifeDays: 120,
      decimals: 5,
      spread: 0.00004,
      feeRate: 0.0001,
      maxLeverage: 100,
      financeRate: 0.03,
      baseDayVol: 3900000,
      traits: '商品与风险偏好货币，牛市与亚太刺激周期走强、股灾避险时急挫'
    },
    {
      symbol: 'FDU/MPD',
      name: '联邦元/枫叶元',
      type: 'fx',
      board: 'fx',
      isBoardHead: false,
      parentIndex: 'FDX',
      region: 'FX',
      sector: 'fx_cad',
      basePrice: 1.36500,
      targetVol: 0.075,
      aD: 0.78,
      aR: -0.25,
      carryDrift: 0.0,
      halfLifeDays: 120,
      decimals: 5,
      spread: 0.00004,
      feeRate: 0.0001,
      maxLeverage: 100,
      financeRate: 0.03,
      baseDayVol: 3100000,
      traits: '北美能源商品货币，原油走高带动枫叶元升值，整体波动稳健'
    },
    {
      symbol: 'ERO/TKY',
      name: '欧罗/东瀛円',
      type: 'fx',
      board: 'fx',
      isBoardHead: false,
      parentIndex: 'FDX',
      region: 'FX',
      sector: 'fx_eurjpy',
      basePrice: 161.200,
      targetVol: 0.115,
      aD: -0.20,
      aR: 0.58,
      carryDrift: 0.018,
      halfLifeDays: 120,
      carryUnwindProb: 1 / (105 * TICKS_PER_DAY),
      decimals: 3,
      spread: 0.00005,
      feeRate: 0.0001,
      maxLeverage: 100,
      financeRate: 0.03,
      baseDayVol: 3500000,
      traits: '高弹性套息交叉盘，风险偏好向好时缓涨，危机爆发易触发套息踩踏急跌'
    }
  ];

  // Crypto Market (board: 'crypto') — 7x24 feel, independent boom/bust cycle, fat-tail jumps, momentum, no circuit breaker
  const CRYPTO_REGIMES = [
    { name: 'MANIA',  label: '狂热牛', drift:  0.90, volMult: 0.85 },
    { name: 'CALM',   label: '平稳',   drift:  0.00, volMult: 1.00 },
    { name: 'BEAR',   label: '熊市',   drift: -0.70, volMult: 1.15 },
    { name: 'WINTER', label: '寒冬',   drift: -1.60, volMult: 1.80 }
  ];

  // Daily transition matrix: avg durations ~120d / ~90d / ~100d / ~40d
  const CRYPTO_TRANSITION = [
    [0.9917, 0.0048, 0.0030, 0.0005], // MANIA
    [0.0055, 0.9889, 0.0046, 0.0010], // CALM
    [0.0015, 0.0055, 0.9900, 0.0030], // BEAR
    [0.0030, 0.0120, 0.0100, 0.9750]  // WINTER
  ];

  const CRYPTO_SPECS = [
    {
      symbol: 'CRX',
      name: '加密综合指数',
      type: 'crypto',
      board: 'crypto',
      isBoardHead: true,
      parentIndex: null,
      region: 'CRYPTO',
      sector: 'crypto_index',
      basePrice: 2800,
      targetVol: 0.65,
      beta: 1.0,
      idioVol: 0.42,
      decimals: 2,
      spread: 0.0006,
      feeRate: 0.001,
      maxLeverage: 20,
      financeRate: 0.10,
      baseDayVol: 7200000,
      traits: '7×24 高波动加密大盘，独立狂热牛/寒冬周期，含动量与肥尾跳空，无熔断'
    },
    {
      symbol: 'BTX',
      name: '比特星',
      type: 'crypto',
      board: 'crypto',
      isBoardHead: false,
      parentIndex: 'CRX',
      region: 'CRYPTO',
      sector: 'crypto_btc',
      basePrice: 68000,
      targetVol: 0.68,
      beta: 0.90,
      idioVol: 0.35,
      decimals: 2,
      spread: 0.0006,
      feeRate: 0.001,
      maxLeverage: 20,
      financeRate: 0.10,
      baseDayVol: 9500000,
      baseMarketCapB: 1340,
      traits: '「数字黄金」加密龙头，板块内波动相对最低，对现货ETF与流动性敏感'
    },
    {
      symbol: 'ETR',
      name: '以太链',
      type: 'crypto',
      board: 'crypto',
      isBoardHead: false,
      parentIndex: 'CRX',
      region: 'CRYPTO',
      sector: 'crypto_eth',
      basePrice: 3500,
      targetVol: 0.85,
      beta: 1.15,
      idioVol: 0.45,
      decimals: 2,
      spread: 0.0006,
      feeRate: 0.001,
      maxLeverage: 20,
      financeRate: 0.10,
      baseDayVol: 6800000,
      baseMarketCapB: 420,
      traits: '智能合约公链龙头，高贝塔跟随加密周期，受网络升级与生态新闻驱动'
    },
    {
      symbol: 'SOLX',
      name: '索拉纳斯',
      type: 'crypto',
      board: 'crypto',
      isBoardHead: false,
      parentIndex: 'CRX',
      region: 'CRYPTO',
      sector: 'crypto_alt',
      basePrice: 150,
      targetVol: 1.10,
      beta: 1.40,
      idioVol: 0.65,
      decimals: 3,
      spread: 0.0006,
      feeRate: 0.001,
      maxLeverage: 20,
      financeRate: 0.10,
      baseDayVol: 5400000,
      baseMarketCapB: 70,
      traits: '高弹性公链资产，牛熊振幅显著放大，剧烈震荡且无涨跌停限制'
    },
    {
      symbol: 'DOGX',
      name: '狗狗星',
      type: 'crypto',
      board: 'crypto',
      isBoardHead: false,
      parentIndex: 'CRX',
      region: 'CRYPTO',
      sector: 'crypto_meme',
      basePrice: 0.15000,
      targetVol: 1.40,
      beta: 1.60,
      idioVol: 0.95,
      isMeme: true,
      decimals: 5,
      spread: 0.0012,
      feeRate: 0.001,
      maxLeverage: 10,
      financeRate: 0.10,
      baseDayVol: 14000000,
      baseMarketCapB: 22,
      traits: '高风险 Meme 币，偶发随机暴拉（+15%~+40%）后剧烈回吐，最高仅 10x 杠杆'
    }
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
      // Independent sub-stream for FX & Crypto so equity indices/stocks keep bit-for-bit identical RNG sequences
      this.altRng = new SIM.RNG(String(this.rng.seed) + ':alt');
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
      this.tickOfDay =
        this.config.startTickOfDay !== undefined
          ? this.config.startTickOfDay
          : this.config.startDayOffset < 0
          ? 0
          : EQUITY_OPEN_TICK;
      this.totalTicks = 0;
      this.subSeconds = 0;
      this._subMinuteUsedFrac = 0;
      this._subRng = new SIM.RNG(String(this.rng.seed) + ':sub');
      this._sysRng = new SIM.RNG(String(this.rng.seed) + ':sys');
      this._cycleRng = new SIM.RNG(String(this.rng.seed) + ':cycle');
      this._swanWindowTicks = 0;
      this._swanWindowDays = 0;
      this._dayStarted = false;
      this._equityOpenedToday = false;
      this._forceEquityOpen = false;
      this.isOpen = this.isEquityOpen();
      this.regime = 0; // Start in BULL or SIDEWAYS based on RNG below
      this._boundAccount = null;

      // Pick initial equity regime gently (mostly BULL/SIDEWAYS)
      const uInit = this.rng.uniform();
      if (uInit < 0.62) this.regime = 0;
      else if (uInit < 0.90) this.regime = 1;
      else this.regime = 2;

      // Independent crypto cycle state
      const uCryptoInit = this.altRng.uniform();
      if (uCryptoInit < 0.35) this.cryptoRegime = 0;
      else if (uCryptoInit < 0.72) this.cryptoRegime = 1;
      else if (uCryptoInit < 0.92) this.cryptoRegime = 2;
      else this.cryptoRegime = 3;
      this._crxEmaRet = 0;

      // Build instruments list & flat typed state
      this.instruments = [];
      this.instrumentMap = Object.create(null);
      this._indexIndices = [];
      this._stockIndices = [];
      this._fxIndices = [];
      this._cryptoIndices = [];
      this._crxIdx = -1;

      const allSpecs = [];
      for (let i = 0; i < INDEX_SPECS.length; i++) {
        allSpecs.push(INDEX_SPECS[i]);
      }
      for (let i = 0; i < STOCK_SPECS.length; i++) {
        const s = Object.assign(
          {
            type: 'stock',
            board: 'equity',
            isBoardHead: false,
            decimals: 2,
            spread: 0.0002,
            feeRate: 0.0005,
            maxLeverage: 50,
            financeRate: 0.05
          },
          STOCK_SPECS[i]
        );
        allSpecs.push(s);
      }
      for (let i = 0; i < FX_SPECS.length; i++) {
        allSpecs.push(FX_SPECS[i]);
      }
      for (let i = 0; i < CRYPTO_SPECS.length; i++) {
        allSpecs.push(CRYPTO_SPECS[i]);
      }

      const n = allSpecs.length;
      this._n = n;
      this._price = new Float64Array(n);
      this._basePrice = new Float64Array(n);
      this._minPrice = new Float64Array(n);
      this._prevClose = new Float64Array(n);
      this._lastCompletedPrevClose = new Float64Array(n);
      this._dayOpen = new Float64Array(n);
      this._dayHigh = new Float64Array(n);
      this._dayLow = new Float64Array(n);
      this._dayVol = new Float64Array(n);
      this._lastVol = new Float64Array(n);
      this._lastRet = new Float64Array(n);
      this._variance = new Float64Array(n); // daily GARCH variance (equity) or daily var (fx/crypto)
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
      this._upCbLevel = new Int32Array(n);
      this._cbDir = new Int8Array(n); // -1 = downward crash halt, +1 = upward melt-up halt, 0 = none
      this._regionCode = new Int32Array(n); // 0 = US, 1 = ASIA, 2 = EU, 3 = FX, 4 = CRYPTO
      this._isIndex = new Uint8Array(n);
      this._boardCode = new Uint8Array(n); // 0 = equity, 1 = fx, 2 = crypto
      this._baseTickVol = new Float64Array(n);
      this._dayStartPrice = new Float64Array(n);
      this._spread = new Float64Array(n);
      this._decimals = new Int32Array(n);
      this._dailyLimit = new Float64Array(n); // 0 = uncapped (US/HK/EU); >0 = ±limit (CN/JP/KR)
      this._idxCycle = new Array(n); // Per-index secular bubble/bust/lost-decade state

      // FX-specific typed arrays
      this._fxADRaw = new Float64Array(n);
      this._fxAD = new Float64Array(n);
      this._fxAR = new Float64Array(n);
      this._fxW = new Float64Array(n);
      this._fxLnFair = new Float64Array(n);
      this._fxKappa = new Float64Array(n); // daily mean reversion rate ln(2)/halfLifeDays
      this._fxPegMin = new Float64Array(n);
      this._fxPegMax = new Float64Array(n);
      this._fxPolJumpProb = new Float64Array(n);
      this._fxCarryUnwindProb = new Float64Array(n);

      // Crypto-specific typed arrays
      this._isMeme = new Uint8Array(n);
      this._memePullback = new Float64Array(n);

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
      this._initialTargetPrice = new Float64Array(n);
      this._aggCache = new Array(n);

      // Sector list for stock sector factor
      this._sectorMap = Object.create(null);
      this._sectorList = [];
      this._sectorIdx = new Int32Array(n);

      for (let i = 0; i < n; i++) {
        this._aggCache[i] = Object.create(null);
        const spec = allSpecs[i];
        const dec = spec.decimals !== undefined ? spec.decimals : 2;
        const roundFactor = Math.pow(10, dec);
        let initPrice;
        if (spec.type === 'index' || spec.type === 'stock') {
          initPrice = spec.basePrice * this.rng.range(0.85, 1.15);
        } else if (spec.type === 'fx') {
          if (spec.pegBase) {
            initPrice = spec.pegBase + this.altRng.range(-0.015, 0.015);
          } else {
            initPrice = spec.basePrice * this.altRng.range(0.96, 1.04);
          }
        } else {
          // crypto
          initPrice = spec.basePrice * this.altRng.range(0.85, 1.15);
        }
        const roundedInit = Math.round(initPrice * roundFactor) / roundFactor;

        this._price[i] = roundedInit;
        this._initialTargetPrice[i] = roundedInit;
        this._basePrice[i] = spec.basePrice;
        this._minPrice[i] = spec.type === 'index' || spec.type === 'stock' ? 0.01 : spec.basePrice * 1e-4;
        this._prevClose[i] = roundedInit;
        this._lastCompletedPrevClose[i] = roundedInit;
        this._dayOpen[i] = roundedInit;
        this._dayHigh[i] = roundedInit;
        this._dayLow[i] = roundedInit;
        this._dayStartPrice[i] = roundedInit;
        this._dayVol[i] = 0;
        this._lastVol[i] = 0;
        this._lastRet[i] = 0;

        this._regionCode[i] = spec.region === 'US' ? 0 : spec.region === 'ASIA' ? 1 : spec.region === 'EU' ? 2 : spec.region === 'FX' ? 3 : 4;
        this._isIndex[i] = spec.type === 'index' ? 1 : 0;
        this._boardCode[i] = spec.board === 'fx' ? 1 : spec.board === 'crypto' ? 2 : 0;
        this._baseTickVol[i] = spec.baseDayVol / (this._boardCode[i] === 0 ? EQUITY_TICKS_PER_DAY : TICKS_PER_DAY);
        this._spread[i] = spec.spread !== undefined ? spec.spread : SPREAD_RATE;
        this._decimals[i] = dec;
        this._dailyLimit[i] = spec.dailyLimit && spec.dailyLimit > 0 ? spec.dailyLimit : 0;
        this._idxCycle[i] = spec.type === 'index'
          ? { phase: 0, daysRemaining: 0, driftAnn: 0, volMult: 1, peakPrice: 0, peakDayIndex: 0, archetype: null, brokeEven: false }
          : null;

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
        } else if (spec.type === 'stock') {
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
        } else if (spec.type === 'fx') {
          this._fxIndices.push(i);
          this._parentIdx[i] = spec.parentIndex && this.instrumentMap[spec.parentIndex] ? this.instrumentMap[spec.parentIndex].index : -1;
          // Budget diffusive vol so diffusive + news + regime sqrt(volMult) + carry jumps hit targetVol cleanly
          const volScale = spec.carryUnwindProb ? 0.78 : spec.polJumpProb ? 0.86 : spec.pegBase ? 0.90 : 0.88;
          const annVol = spec.targetVol * volScale;
          const dVar = (annVol * annVol) / TRADING_DAYS_PER_YEAR;
          this._baseDailyVar[i] = dVar;
          this._variance[i] = dVar;
          this._sigmaDaily[i] = Math.sqrt(dVar);
          this._dailyDrift[i] = (spec.carryDrift || 0) / TRADING_DAYS_PER_YEAR;
          // Normalize factor loadings so aD^2 + aR^2 + w^2 = 1
          const aD0 = spec.aD || 0;
          const aR0 = spec.aR || 0;
          this._fxADRaw[i] = aD0;
          const sq = aD0 * aD0 + aR0 * aR0;
          if (sq >= 0.96) {
            const wRaw = 0.25;
            const norm = Math.sqrt(sq + wRaw * wRaw);
            this._fxAD[i] = aD0 / norm;
            this._fxAR[i] = aR0 / norm;
            this._fxW[i] = wRaw / norm;
          } else {
            this._fxAD[i] = aD0;
            this._fxAR[i] = aR0;
            this._fxW[i] = Math.sqrt(Math.max(0.01, 1 - sq));
          }
          this._fxLnFair[i] = Math.log(spec.pegBase ? spec.pegBase : roundedInit);
          this._fxKappa[i] = Math.LN2 / (spec.halfLifeDays || 120);
          this._fxPegMin[i] = spec.pegMin || 0;
          this._fxPegMax[i] = spec.pegMax || 0;
          this._fxPolJumpProb[i] = spec.polJumpProb || 0;
          this._fxCarryUnwindProb[i] = spec.carryUnwindProb || 0;
        } else {
          // crypto
          this._cryptoIndices.push(i);
          if (spec.symbol === 'CRX') {
            this._crxIdx = i;
            this._parentIdx[i] = -1;
            const annVol = spec.idioVol || 0.42;
            const dVar = (annVol * annVol) / TRADING_DAYS_PER_YEAR;
            this._baseDailyVar[i] = dVar;
            this._variance[i] = dVar;
            this._sigmaDaily[i] = Math.sqrt(dVar);
            this._stockBeta[i] = 1.0;
          } else {
            this._parentIdx[i] = this._crxIdx >= 0 ? this._crxIdx : 0;
            this._stockBeta[i] = spec.beta || 1.0;
            const annVol = spec.idioVol || 0.40;
            const dVar = (annVol * annVol) / TRADING_DAYS_PER_YEAR;
            this._baseDailyVar[i] = dVar;
            this._variance[i] = dVar;
            this._sigmaDaily[i] = Math.sqrt(dVar);
            this._isMeme[i] = spec.isMeme ? 1 : 0;
          }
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
          board: spec.board || 'equity',
          isBoardHead: !!spec.isBoardHead,
          parentIndex: spec.parentIndex || null,
          region: spec.region,
          sector: spec.sector,
          targetVol: spec.targetVol || spec.idioVol,
          targetDrift: spec.targetDrift || spec.carryDrift || 0,
          beta: spec.beta || 1,
          decimals: dec,
          spread: this._spread[i],
          feeRate: spec.feeRate !== undefined ? spec.feeRate : 0.0005,
          maxLeverage: spec.maxLeverage !== undefined ? spec.maxLeverage : 100,
          financeRate: spec.financeRate !== undefined ? spec.financeRate : 0.05,
          basePrice: spec.basePrice,
          baseMarketCapB: spec.baseMarketCapB || null,
          basePE: spec.basePE || null,
          dailyLimit: spec.dailyLimit || null,
          traits: spec.traits || ''
        };
        this.instruments.push(meta);
        this.instrumentMap[spec.symbol] = meta;
      }

      this._sectorShocks = new Float64Array(this._sectorList.length);
      this._newsVolBoost = 0;
      this._fxVolBoost = 0;
      this._cryptoVolBoost = 0;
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

    isEquityOpen() {
      if (this._forceEquityOpen) return true;
      return this.tickOfDay >= EQUITY_OPEN_TICK && this.tickOfDay < EQUITY_CLOSE_TICK;
    }

    isInstrumentOpen(sym) {
      const meta = this.instrumentMap[sym];
      if (!meta) return false;
      if (meta.board === 'equity') return this.isEquityOpen();
      return true;
    }

    getClock() {
      const tIdx = Math.min(this.tickOfDay, TICKS_PER_DAY - 1);
      const baseTime = TIME_STRINGS[tIdx];
      const secInt = Math.max(0, Math.min(59, Math.floor(this.subSeconds)));
      const equityOpen = this.isEquityOpen();
      return {
        dayIndex: this.dayIndex,
        tickOfDay: this.tickOfDay,
        totalTicks: this.totalTicks,
        subSeconds: secInt,
        dateStr: this._currentDateStr,
        timeStr: baseTime,
        timeStrFull: baseTime + ':' + (secInt < 10 ? '0' : '') + secInt,
        isOpen: equityOpen,
        equityOpen: equityOpen,
        liquidated: !!(this._boundAccount && this._boundAccount.liquidated)
      };
    }

    // Derived VIX-like Fear Index FRX (average annualized vol of global equity indices * 100)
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

    getRegimeInfo() {
      const r = REGIMES[this.regime] || REGIMES[0];
      return {
        code: this.regime,
        name: r.name,
        label: r.label,
        swanActive: this._swanWindowTicks > 0 || this._swanWindowDays > 0
      };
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
      const isEq = this._boardCode[i] === 0;
      const useLastCompletedPrev = isEq
        ? !this._equityOpenedToday && this._dailyHistory[i].length > 0 && this._lastCompletedPrevClose[i] > 0
        : this.tickOfDay === 0 && this._dailyHistory[i].length > 0 && this._lastCompletedPrevClose[i] > 0;
      const prevClose = useLastCompletedPrev ? this._lastCompletedPrevClose[i] : this._prevClose[i];
      const change = price - prevClose;
      const changePct = prevClose > 0 ? change / prevClose : 0;
      const halfSpread = this._spread[i] * 0.5;
      const marketOpen = isEq ? this.isEquityOpen() : true;
      const marketClosed = !marketOpen;
      let marketCapB = null;
      let pe = null;
      let valCode = null;
      let valLabel = null;
      if (meta.baseMarketCapB && this._basePrice[i] > 0) {
        const ratio = price / this._basePrice[i];
        marketCapB = meta.baseMarketCapB * ratio;
        if (meta.basePE) {
          const liveYears = Math.max(0, (this.config.startDayOffset + this.dayIndex) / TRADING_DAYS_PER_YEAR);
          const epsFactor = Math.pow(1.06, liveYears);
          pe = (meta.basePE * ratio) / epsFactor;
          const peRatio = pe / meta.basePE;
          if (peRatio <= 0.78) {
            valCode = 'under';
            valLabel = '低估';
          } else if (peRatio < 1.25) {
            valCode = 'fair';
            valLabel = '合理';
          } else if (peRatio < 1.55) {
            valCode = 'high';
            valLabel = '偏高';
          } else {
            valCode = 'bubble';
            valLabel = '泡沫';
          }
        }
      }
      const lim = this._dailyLimit[i];
      let limitState = null;
      if (lim > 0 && prevClose > 0) {
        if (price >= prevClose * (1 + lim) - 1e-6) limitState = 'up';
        else if (price <= prevClose * (1 - lim) + 1e-6) limitState = 'down';
      }
      const cyc = this._idxCycle[i];
      const secularPhase = cyc ? cyc.phase : 0;
      const secularLabel = cyc && cyc.phase > 0 ? SECULAR_PHASE_LABELS[cyc.phase] : null;
      return {
        symbol: meta.symbol,
        name: meta.name,
        type: meta.type,
        board: meta.board,
        isBoardHead: meta.isBoardHead,
        parentIndex: meta.parentIndex,
        region: meta.region,
        sector: meta.sector,
        decimals: meta.decimals,
        spread: meta.spread,
        feeRate: meta.feeRate,
        maxLeverage: meta.maxLeverage,
        financeRate: meta.financeRate,
        dailyLimit: meta.dailyLimit,
        limitState: limitState,
        secularPhase: secularPhase,
        secularLabel: secularLabel,
        traits: meta.traits,
        marketCapB: marketCapB,
        pe: pe,
        valCode: valCode,
        valLabel: valLabel,
        price: price,
        bid: price * (1 - halfSpread),
        ask: price * (1 + halfSpread),
        open: this._dayOpen[i],
        high: this._dayHigh[i],
        low: this._dayLow[i],
        prevClose: prevClose,
        change: change,
        changePct: changePct,
        volume: this._lastVol[i],
        dayVolume: this._dayVol[i],
        marketOpen: marketOpen,
        marketClosed: marketClosed,
        tradingHours: isEq ? '09:30-16:30' : '24h',
        halted: this._haltTicks[i] > 0,
        haltTicksRemaining: this._haltTicks[i],
        cbLevel: this._cbLevel[i],
        upCbLevel: this._upCbLevel[i],
        cbDir: this._cbDir[i]
      };
    }

    // Generate realistic 5-level order book around bid/ask for UI display
    getOrderBook(sym) {
      const q = this.getQuote(sym);
      if (!q) return null;
      const mid = q.price;
      const tickSize = Math.pow(10, -q.decimals);
      const step = Math.max(mid * q.spread * 0.6, tickSize);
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
        const bidPrice = Math.max(tickSize, q.bid - step * lvl);
        const askVol = Math.max(1, Math.round(baseSize * (0.4 + nextU() * 1.8) * (1 + lvl * 0.25)));
        const bidVol = Math.max(1, Math.round(baseSize * (0.4 + nextU() * 1.8) * (1 + lvl * 0.25)));
        if (askVol > maxSize) maxSize = askVol;
        if (bidVol > maxSize) maxSize = bidVol;
        asks.push({ level: lvl + 1, price: askPrice, size: askVol });
        bids.push({ level: lvl + 1, price: bidPrice, size: bidVol });
      }
      return { asks: asks, bids: bids, maxSize: maxSize, halted: q.halted, marketClosed: q.marketClosed, decimals: q.decimals };
    }

    getTimeAndSales(sym) {
      const meta = this.instrumentMap[sym];
      if (!meta) return [];
      return this._tape[meta.index];
    }

    getNews() {
      return this.newsEngine ? this.newsEngine.history : [];
    }

    getChartNews(timeframe) {
      if (!this.newsEngine) return [];
      return this.newsEngine.getChartNews ? this.newsEngine.getChartNews(timeframe) : this.newsEngine.history;
    }

    getCalendar() {
      return this.newsEngine ? this.newsEngine.getCalendar(this.dayIndex) : [];
    }

    getRecentDailyTail(sym, limit) {
      const meta = this.instrumentMap[sym];
      if (!meta) return [];
      const i = meta.index;
      const hist = this._dailyHistory[i];
      const n = limit || 24;
      const hasInProgress = this._boardCode[i] === 0 ? this._equityOpenedToday : this.tickOfDay > 0;
      const take = hasInProgress ? Math.max(0, n - 1) : n;
      const start = Math.max(0, hist.length - take);
      const out = hist.slice(start);
      if (hasInProgress) {
        out.push({
          dayIndex: this.dayIndex,
          startDayIndex: this.dayIndex,
          endDayIndex: this.dayIndex,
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
      return out;
    }

    // Direct shock injection helper (useful for stress tests & unit tests)
    injectShock(symOrAll, pctChange) {
      if (this._boundAccount && this._boundAccount.liquidated) {
        return { frozen: true };
      }
      const mult = Math.max(0.01, 1 + pctChange);
      for (let i = 0; i < this._n; i++) {
        if (symOrAll === 'ALL' || this.instruments[i].symbol === symOrAll) {
          let nextP = Math.max(this._minPrice[i], this._price[i] * mult);
          if (this._fxPegMin[i] > 0) {
            if (nextP < this._fxPegMin[i]) nextP = this._fxPegMin[i];
            else if (nextP > this._fxPegMax[i]) nextP = this._fxPegMax[i];
          }
          nextP = this._clampDailyLimit(i, nextP, this._prevClose[i]);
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

    _getPeriodKey(tf, dayIndex, dateStr) {
      if (tf === '1w') {
        return Math.floor((this.config.startDayOffset + dayIndex) / 5);
      }
      if (tf === '1M') {
        return dateStr.slice(0, 7);
      }
      if (tf === '3M') {
        const q = Math.floor((Number(dateStr.slice(5, 7)) - 1) / 3) + 1;
        return dateStr.slice(0, 4) + '-Q' + q;
      }
      if (tf === '1Y') {
        return dateStr.slice(0, 4);
      }
      return dateStr;
    }

    _getAggregatedDaily(i, tf) {
      const daily = this._dailyHistory[i];
      const dLen = daily.length;
      const cacheMap = this._aggCache[i];
      let cached = cacheMap[tf];

      if (!cached || cached.dailyLen !== dLen) {
        const bars = [];
        let curKey = null;
        let curBar = null;
        for (let k = 0; k < dLen; k++) {
          const d = daily[k];
          const key = this._getPeriodKey(tf, d.dayIndex, d.dateStr);
          if (key !== curKey) {
            curKey = key;
            curBar = {
              periodKey: key,
              dayIndex: d.dayIndex,
              startDayIndex: d.dayIndex,
              endDayIndex: d.dayIndex,
              dateStr: d.dateStr,
              label: tf === '1w' ? d.dateStr : String(key),
              open: d.open,
              high: d.high,
              low: d.low,
              close: d.close,
              volume: d.volume
            };
            bars.push(curBar);
          } else {
            if (d.high > curBar.high) curBar.high = d.high;
            if (d.low < curBar.low) curBar.low = d.low;
            curBar.close = d.close;
            curBar.volume += d.volume;
            curBar.endDayIndex = d.dayIndex;
            curBar.dayIndex = d.dayIndex;
            curBar.dateStr = d.dateStr;
            if (tf === '1w') curBar.label = d.dateStr;
          }
        }
        cached = { dailyLen: dLen, bars: bars };
        cacheMap[tf] = cached;
      }

      const res = cached.bars.slice();
      const hasInProgress = this._boardCode[i] === 0 ? this._equityOpenedToday : this.tickOfDay > 0;
      if (hasInProgress) {
        const key = this._getPeriodKey(tf, this.dayIndex, this._currentDateStr);
        const last = res.length > 0 ? res[res.length - 1] : null;
        if (last && last.periodKey === key) {
          res[res.length - 1] = {
            periodKey: key,
            dayIndex: this.dayIndex,
            startDayIndex: last.startDayIndex,
            endDayIndex: this.dayIndex,
            dateStr: this._currentDateStr,
            label: tf === '1w' ? this._currentDateStr : last.label,
            open: last.open,
            high: Math.max(last.high, this._dayHigh[i]),
            low: Math.min(last.low, this._dayLow[i]),
            close: this._price[i],
            volume: last.volume + this._dayVol[i],
            inProgress: true
          };
        } else {
          res.push({
            periodKey: key,
            dayIndex: this.dayIndex,
            startDayIndex: this.dayIndex,
            endDayIndex: this.dayIndex,
            dateStr: this._currentDateStr,
            label: tf === '1w' ? this._currentDateStr : String(key),
            open: this._dayOpen[i],
            high: this._dayHigh[i],
            low: this._dayLow[i],
            close: this._price[i],
            volume: this._dayVol[i],
            inProgress: true
          });
        }
      }
      return res;
    }

    _getAggregatedIntraday(i, stepMins) {
      const count = this._ringCount[i];
      if (count === 0) return [];
      const head = this._ringHead[i];
      const start = (head - count + RING_CAP) % RING_CAP;
      const bars = [];
      let curBucket = -1;
      let curDay = -1;
      let curBar = null;
      for (let k = 0; k < count; k++) {
        const pos = (start + k) % RING_CAP;
        const dIdx = this._ringDay[i][pos];
        const tk = this._ringTick[i][pos];
        const bucket = Math.floor(tk / stepMins);
        const o = this._ringO[i][pos];
        const h = this._ringH[i][pos];
        const l = this._ringL[i][pos];
        const c = this._ringC[i][pos];
        const v = this._ringV[i][pos];
        if (dIdx !== curDay || bucket !== curBucket) {
          curDay = dIdx;
          curBucket = bucket;
          const startTick = bucket * stepMins;
          curBar = {
            time: this._ringTime[i][pos],
            dayIndex: dIdx,
            tickOfDay: startTick,
            bucketMinutes: stepMins,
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

    history(sym, timeframe) {
      const meta = this.instrumentMap[sym];
      if (!meta) return [];
      const i = meta.index;
      const tf = timeframe || '1d';

      if (tf === '1d') {
        const res = this._dailyHistory[i].slice();
        // Append in-progress current day bar if today's session has started
        const hasInProgress = this._boardCode[i] === 0 ? this._equityOpenedToday : this.tickOfDay > 0;
        if (hasInProgress) {
          res.push({
            dayIndex: this.dayIndex,
            startDayIndex: this.dayIndex,
            endDayIndex: this.dayIndex,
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

      if (tf === '1w' || tf === '1M' || tf === '3M' || tf === '1Y') {
        return this._getAggregatedDaily(i, tf);
      }

      if (tf === 'all') {
        const hasInProgress = this._boardCode[i] === 0 ? this._equityOpenedToday : this.tickOfDay > 0;
        const totalDays = this._dailyHistory[i].length + (hasInProgress ? 1 : 0);
        if (totalDays <= 140) return this.history(sym, '1d');
        if (totalDays <= 600) return this._getAggregatedDaily(i, '1w');
        if (totalDays <= 10500) return this._getAggregatedDaily(i, '1M');
        return this._getAggregatedDaily(i, '3M');
      }

      if (tf === 'intraday') {
        const count = this._ringCount[i];
        if (count === 0) return [];
        const head = this._ringHead[i];
        const start = (head - count + RING_CAP) % RING_CAP;
        const isEq = this._boardCode[i] === 0;
        const hasTodayBars = isEq ? this._equityOpenedToday : this.tickOfDay > 0;
        const targetDay = hasTodayBars ? this.dayIndex : this.dayIndex - 1;
        const bars = [];
        for (let k = 0; k < count; k++) {
          const pos = (start + k) % RING_CAP;
          if (this._ringDay[i][pos] !== targetDay) continue;
          const tk = this._ringTick[i][pos];
          bars.push({
            time: this._ringTime[i][pos],
            dayIndex: this._ringDay[i][pos],
            tickOfDay: tk,
            bucketMinutes: 1,
            label: TIME_STRINGS[tk] || '00:00',
            open: this._ringO[i][pos],
            high: this._ringH[i][pos],
            low: this._ringL[i][pos],
            close: this._ringC[i][pos],
            volume: this._ringV[i][pos]
          });
        }
        return bars;
      }

      if (tf === '1m') return this._getAggregatedIntraday(i, 1);
      if (tf === '5m') return this._getAggregatedIntraday(i, 5);
      if (tf === '15m') return this._getAggregatedIntraday(i, 15);
      if (tf === '60m') return this._getAggregatedIntraday(i, 60);

      return [];
    }

    _clampDailyLimit(i, price, prevClose) {
      const lim = this._dailyLimit[i];
      if (lim > 0 && prevClose > 0) {
        const hi = prevClose * (1 + lim);
        const lo = Math.max(this._minPrice[i], prevClose * (1 - lim));
        if (price > hi) return hi;
        if (price < lo) return lo;
      }
      return price;
    }

    // Per-index multi-year secular cycle: Japanese-style Mega-Bubble -> Collapse -> Lost Decade -> Break-Even Recovery
    _stepIndexCyclesDaily(events, recordNewsInFeed) {
      const crng = this._cycleRng;
      const idxList = this._indexIndices;
      const clock = {
        dayIndex: this.dayIndex,
        tickOfDay: EQUITY_OPEN_TICK,
        totalTicks: this.totalTicks,
        dateStr: this._currentDateStr,
        timeStr: TIME_STRINGS[EQUITY_OPEN_TICK]
      };

      for (let k = 0; k < idxList.length; k++) {
        const i = idxList[k];
        const c = this._idxCycle[i];
        if (!c) continue;
        const meta = this.instruments[i];
        const price = this._price[i];

        if (c.phase === 0) {
          // NORMAL -> rare chance to ignite a secular regional Mega-Bubble
          const prop = SECULAR_PROPENSITY[meta.symbol] || 1.0;
          const pIgnite = (1 / (52 * TRADING_DAYS_PER_YEAR)) * prop;
          if (crng.chance(pIgnite)) {
            const isLostDecade = crng.chance(meta.symbol === 'TKX' ? 0.72 : 0.45);
            c.phase = 1; // MEGA_BUBBLE
            c.archetype = isLostDecade ? 'lost_decade' : 'tech_bubble';
            c.peakPrice = price;
            c.peakDayIndex = this.dayIndex;
            c.brokeEven = false;
            if (isLostDecade) {
              c.daysRemaining = crng.randInt(340, 620); // 1.3 ~ 2.5 years of towering bubble
              c.driftAnn = crng.range(0.56, 0.84);
              c.volMult = 1.16;
            } else {
              c.daysRemaining = crng.randInt(200, 380); // 0.8 ~ 1.5 years of rapid tech/leverage bubble
              c.driftAnn = crng.range(0.65, 0.96);
              c.volMult = 1.20;
            }
            if (this.config.enableNews && this.newsEngine && this.newsEngine.emitSecularCycleNews) {
              const ni = this.newsEngine.emitSecularCycleNews(meta, 'MEGA_BUBBLE', null, clock, recordNewsInFeed !== false);
              if (ni && events) events.push({ type: 'news', news: ni });
            }
          }
        } else if (c.phase === 1) {
          // MEGA_BUBBLE
          if (price > c.peakPrice) {
            c.peakPrice = price;
            c.peakDayIndex = this.dayIndex;
          }
          c.daysRemaining--;
          if (c.daysRemaining <= 0) {
            const isLD = c.archetype === 'lost_decade';
            c.phase = 2; // BUBBLE_COLLAPSE
            if (isLD) {
              c.daysRemaining = crng.randInt(240, 480); // 1.0 ~ 1.9 years deep bust (-55% ~ -78%)
              c.driftAnn = -crng.range(0.56, 0.80);
              c.volMult = 1.32;
            } else {
              c.daysRemaining = crng.randInt(130, 260); // 0.5 ~ 1.0 year sharp bust (-45% ~ -65%)
              c.driftAnn = -crng.range(0.68, 1.02);
              c.volMult = 1.35;
            }
            if (this.config.enableNews && this.newsEngine && this.newsEngine.emitSecularCycleNews) {
              const ni = this.newsEngine.emitSecularCycleNews(meta, 'BUBBLE_COLLAPSE', null, clock, recordNewsInFeed !== false);
              if (ni && events) events.push({ type: 'news', news: ni });
            }
          }
        } else if (c.phase === 2) {
          // BUBBLE_COLLAPSE
          c.daysRemaining--;
          if (c.daysRemaining <= 0) {
            const isLD = c.archetype === 'lost_decade';
            c.phase = 3; // LOST_DECADE / stagnation
            if (isLD) {
              // 8 ~ 22 years of sluggish lost-decade stagnation well below historic bubble peak!
              c.daysRemaining = crng.randInt(2000, 5500);
              c.driftAnn = -(meta.targetDrift || 0.05) + crng.range(-0.015, 0.020);
              c.volMult = 0.92;
            } else {
              // 2 ~ 5.5 years of healing & base-building
              c.daysRemaining = crng.randInt(500, 1400);
              c.driftAnn = -(meta.targetDrift || 0.05) + crng.range(0.005, 0.035);
              c.volMult = 0.96;
            }
            if (this.config.enableNews && this.newsEngine && this.newsEngine.emitSecularCycleNews) {
              const ni = this.newsEngine.emitSecularCycleNews(meta, 'LOST_DECADE', null, clock, recordNewsInFeed !== false);
              if (ni && events) events.push({ type: 'news', news: ni });
            }
          }
        } else if (c.phase === 3) {
          // LOST_DECADE
          if (c.peakPrice > 0 && price >= c.peakPrice && this.dayIndex - c.peakDayIndex > 350) {
            const yrs = (this.dayIndex - c.peakDayIndex) / TRADING_DAYS_PER_YEAR;
            c.phase = 0;
            c.driftAnn = 0;
            c.volMult = 1;
            c.brokeEven = true;
            if (this.config.enableNews && this.newsEngine && this.newsEngine.emitSecularCycleNews) {
              const ni = this.newsEngine.emitSecularCycleNews(meta, 'BREAK_EVEN', { yearsUnderwater: yrs }, clock, recordNewsInFeed !== false);
              if (ni && events) events.push({ type: 'news', news: ni });
            }
            continue;
          }
          c.daysRemaining--;
          if (c.daysRemaining <= 0) {
            c.phase = 4; // SECULAR_RECOVERY (climbing back toward break-even!)
            c.daysRemaining = crng.randInt(500, 1150);
            c.driftAnn = crng.range(0.20, 0.34);
            c.volMult = 1.04;
            if (this.config.enableNews && this.newsEngine && this.newsEngine.emitSecularCycleNews) {
              const ni = this.newsEngine.emitSecularCycleNews(meta, 'SECULAR_RECOVERY', null, clock, recordNewsInFeed !== false);
              if (ni && events) events.push({ type: 'news', news: ni });
            }
          }
        } else if (c.phase === 4) {
          // SECULAR_RECOVERY
          if (c.peakPrice > 0 && price >= c.peakPrice && !c.brokeEven) {
            const yrs = (this.dayIndex - c.peakDayIndex) / TRADING_DAYS_PER_YEAR;
            c.phase = 0;
            c.driftAnn = 0;
            c.volMult = 1;
            c.brokeEven = true;
            if (this.config.enableNews && this.newsEngine && this.newsEngine.emitSecularCycleNews) {
              const ni = this.newsEngine.emitSecularCycleNews(meta, 'BREAK_EVEN', { yearsUnderwater: yrs }, clock, recordNewsInFeed !== false);
              if (ni && events) events.push({ type: 'news', news: ni });
            }
            continue;
          }
          c.daysRemaining--;
          if (c.daysRemaining <= 0) {
            c.phase = 0;
            c.driftAnn = 0;
            c.volMult = 1;
          }
        }
      }
    }

    _transitionRegimeDaily(events, recordNewsInFeed) {
      const row = TRANSITION_MATRIX[this.regime];
      const bias = this.newsEngine ? this.newsEngine.getRegimeBias() : null;
      let p0 = row[0] + (bias ? bias.BULL : 0);
      let p1 = row[1] + (bias ? bias.SIDEWAYS : 0);
      let p2 = row[2] + (bias ? bias.BEAR : 0);
      let p3 = row[3] + (bias ? bias.CRISIS : 0);
      let p4 = row[4] + (bias ? (bias.BUBBLE || 0) : 0);
      let p5 = row[5] + (bias ? (bias.CRASH || 0) : 0);
      if (p0 < 0.00005) p0 = 0.00005;
      if (p1 < 0.00005) p1 = 0.00005;
      if (p2 < 0.00005) p2 = 0.00005;
      if (p3 < 0.00005) p3 = 0.00005;
      if (p4 < 0) p4 = 0;
      if (p5 < 0) p5 = 0;
      const sum = p0 + p1 + p2 + p3 + p4 + p5;
      const u = this.rng.uniform() * sum;
      let nextRegime = 5;
      if (u < p0) nextRegime = 0;
      else if (u < p0 + p1) nextRegime = 1;
      else if (u < p0 + p1 + p2) nextRegime = 2;
      else if (u < p0 + p1 + p2 + p3) nextRegime = 3;
      else if (u < p0 + p1 + p2 + p3 + p4) nextRegime = 4;

      const prevRegime = this.regime;
      this.regime = nextRegime;

      // On regime change, nudge GARCH variance toward new regime target so crisis/crash/bubble responds promptly
      if (nextRegime !== prevRegime) {
        const vm = REGIMES[nextRegime].volMult;
        const vmSq = vm * vm;
        const blend = nextRegime === 5 ? 0.50 : nextRegime === 3 ? 0.35 : nextRegime === 4 ? 0.22 : 0.12;
        for (let i = 0; i < this._n; i++) {
          if (this._boardCode[i] !== 0) continue;
          const targetV = this._baseDailyVar[i] * vmSq;
          this._variance[i] = this._variance[i] * (1 - blend) + targetV * blend;
          this._sigmaDaily[i] = Math.sqrt(this._variance[i]);
        }
        // Emit narrative breaking news when entering BUBBLE, CRASH, or CRISIS
        if (this.config.enableNews && this.newsEngine && this.newsEngine.emitRegimeNews && (nextRegime === 4 || nextRegime === 5 || nextRegime === 3)) {
          const clock = {
            dayIndex: this.dayIndex,
            tickOfDay: EQUITY_OPEN_TICK,
            totalTicks: this.totalTicks,
            dateStr: this._currentDateStr,
            timeStr: TIME_STRINGS[EQUITY_OPEN_TICK]
          };
          const regNews = this.newsEngine.emitRegimeNews(REGIMES[nextRegime].name, REGIMES[prevRegime].name, clock, recordNewsInFeed !== false);
          if (regNews && events) {
            events.push({ type: 'news', news: regNews });
          }
        }
      }

      if (this.newsEngine) {
        this.newsEngine.decayDailyRegimeBias();
      }
    }

    _transitionCryptoAndFxDaily() {
      const arng = this.altRng;
      // 1. Slow daily fair-value walk for floating FX pairs (HKY peg stays fixed at ln(7.80))
      const fxList = this._fxIndices;
      for (let k = 0; k < fxList.length; k++) {
        const i = fxList[k];
        if (this._fxPegMin[i] > 0) continue;
        this._fxLnFair[i] += arng.normal() * 0.2 * this._sigmaDaily[i];
        // Gentle anchor so 30-year fair values stay plausible for real-world FX pairs
        const baseLn = Math.log(this._basePrice[i]);
        this._fxLnFair[i] += (baseLn - this._fxLnFair[i]) * 0.002;
      }

      // 2. Crypto independent 4-state Markov cycle
      const row = CRYPTO_TRANSITION[this.cryptoRegime];
      let p0 = row[0], p1 = row[1], p2 = row[2], p3 = row[3];
      if (this._crxIdx >= 0) {
        const lnRatio = Math.log(this._price[this._crxIdx] / this._basePrice[this._crxIdx]);
        // Prevent 30-year Mania runaway or permanent Winter collapse
        if (this.cryptoRegime === 0 && lnRatio > 3.0) {
          p2 += 0.030;
          p0 = Math.max(0.90, p0 - 0.030);
        } else if (this.cryptoRegime === 3 && lnRatio < -2.5) {
          p1 += 0.030;
          p0 += 0.010;
          p3 = Math.max(0.88, p3 - 0.040);
        }
      }
      const sum = p0 + p1 + p2 + p3;
      const u = arng.uniform() * sum;
      if (u < p0) this.cryptoRegime = 0;
      else if (u < p0 + p1) this.cryptoRegime = 1;
      else if (u < p0 + p1 + p2) this.cryptoRegime = 2;
      else this.cryptoRegime = 3;
    }

    _updateDailyGarch() {
      const vm = REGIMES[this.regime].volMult;
      const vmSq = vm * vm;
      const alpha = 0.08;
      const beta = 0.89;
      const oneMinusAB = 1 - alpha - beta; // 0.03

      for (let i = 0; i < this._n; i++) {
        if (this._boardCode[i] !== 0) continue;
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

      // 1. Downward crash circuit breakers (-7% / -13% / -20%)
      const dnLevel = this._cbLevel[i];
      let triggered = 0;
      let haltDur = 0;
      let direction = null;
      if (dnLevel < 3 && chg <= -0.20) {
        triggered = 3;
        haltDur = Math.max(1, EQUITY_CLOSE_TICK - this.tickOfDay);
        direction = 'down';
      } else if (dnLevel < 2 && chg <= -0.13) {
        triggered = 2;
        haltDur = 15;
        direction = 'down';
      } else if (dnLevel < 1 && chg <= -0.07) {
        triggered = 1;
        haltDur = 15;
        direction = 'down';
      }

      if (triggered > 0) {
        this._cbLevel[i] = triggered;
        this._haltTicks[i] = haltDur;
        this._cbDir[i] = -1;
      } else {
        // 2. Upward melt-up / short-squeeze circuit breakers (+8% / +15%, modeling KOSPI/Nikkei/global sidecar halts)
        const upLevel = this._upCbLevel[i];
        if (upLevel < 2 && chg >= 0.15) {
          triggered = 2;
          haltDur = 15;
          direction = 'up';
          this._upCbLevel[i] = 2;
          this._haltTicks[i] = haltDur;
          this._cbDir[i] = 1;
        } else if (upLevel < 1 && chg >= 0.08) {
          triggered = 1;
          haltDur = 10;
          direction = 'up';
          this._upCbLevel[i] = 1;
          this._haltTicks[i] = haltDur;
          this._cbDir[i] = 1;
        }
      }

      if (triggered > 0 && events) {
        events.push({
          type: 'circuit_breaker',
          direction: direction,
          symbol: this.instruments[i].symbol,
          name: this.instruments[i].name,
          level: triggered,
          haltTicks: haltDur,
          changePct: chg,
          regimeLabel: REGIMES[this.regime].label,
          dateStr: this._currentDateStr,
          timeStr: TIME_STRINGS[Math.min(this.tickOfDay, TICKS_PER_DAY - 1)]
        });
      }
    }

    // State-dependent systemic crash cascade / short-squeeze melt-up jump generator
    // Rare in calm markets (~0), elevated during CRISIS, BUBBLE, CRASH, or Black Swan aftershocks
    _sampleSystemicJump(perTick) {
      const srng = this._sysRng;
      const scale = perTick ? 1 / EQUITY_TICKS_PER_DAY : 1;
      const reg = this.regime;
      const inSwan = perTick ? this._swanWindowTicks > 0 : this._swanWindowDays > 0;

      let pDay = 0;
      let upProb = 0.5;
      let minMag = 0.035;
      let maxMag = 0.065;

      if (reg === 5 || inSwan) {
        // CRASH or Black Swan aftershock: frequent systemic plunge waves & violent dead-cat rescue surges
        pDay = reg === 5 && inSwan ? 1 / 3.2 : 1 / 4.8;
        upProb = 0.34;
        minMag = 0.045;
        maxMag = 0.088;
      } else if (reg === 3) {
        // CRISIS: elevated chance of liquidity air-pockets & sharp relief squeezes
        pDay = 1 / 14;
        upProb = 0.32;
        minMag = 0.036;
        maxMag = 0.072;
      } else if (reg === 4) {
        // BUBBLE: occasional euphoric melt-up squeezes & warning flash drops
        pDay = 1 / 20;
        upProb = 0.72;
        minMag = 0.036;
        maxMag = 0.068;
      } else {
        return 0;
      }

      if (!srng.chance(pDay * scale)) return 0;
      const sign = srng.chance(upProb) ? 1 : -1;
      return sign * srng.range(minMag, maxMag);
    }

    _startNewDay(events) {
      this._dayStarted = true;
      this._equityOpenedToday = false;
      this._currentDateStr = this.formatDayIndex(this.dayIndex);
      this.isOpen = this.isEquityOpen();

      // Regime transition at start of new calendar day (skip on day 0)
      if (this.dayIndex > 0) {
        this._transitionRegimeDaily(events, true);
        this._stepIndexCyclesDaily(events, true);
        this._transitionCryptoAndFxDaily();
      }

      // Reset daily OHLCV for 24h markets (FX & Crypto trade continuously 00:00-23:59 with no overnight gap)
      const fxList = this._fxIndices;
      for (let k = 0; k < fxList.length; k++) {
        const i = fxList[k];
        this._haltTicks[i] = 0;
        this._cbLevel[i] = 0;
        this._dayOpen[i] = this._price[i];
        this._dayHigh[i] = this._price[i];
        this._dayLow[i] = this._price[i];
        this._dayVol[i] = 0;
      }

      const cryptoList = this._cryptoIndices;
      for (let k = 0; k < cryptoList.length; k++) {
        const i = cryptoList[k];
        this._haltTicks[i] = 0;
        this._cbLevel[i] = 0;
        this._dayOpen[i] = this._price[i];
        this._dayHigh[i] = this._price[i];
        this._dayLow[i] = this._price[i];
        this._dayVol[i] = 0;
      }
    }

    _openEquitySession(events) {
      if (this._equityOpenedToday) return;
      this._equityOpenedToday = true;
      this.isOpen = true;

      // Overnight news shock for equities (09:30 open)
      let overnightShocks = null;
      if (this.config.enableNews && this.newsEngine && this.dayIndex > 0) {
        const clock = {
          dayIndex: this.dayIndex,
          tickOfDay: EQUITY_OPEN_TICK,
          totalTicks: this.totalTicks,
          dateStr: this._currentDateStr,
          timeStr: TIME_STRINGS[EQUITY_OPEN_TICK],
          isEquityOpen: true
        };
        const onRes = this.newsEngine.stepOvernight(clock);
        if (onRes.newsItems.length > 0) {
          overnightShocks = onRes.shockMap;
          for (let k = 0; k < onRes.newsItems.length; k++) {
            const ni = onRes.newsItems[k];
            if (ni.severity >= 5) {
              this._swanWindowTicks = Math.max(this._swanWindowTicks, TICKS_PER_DAY * 2);
            }
            events.push({ type: 'news', news: ni });
          }
        }
      }

      // Reset daily stats & apply overnight gap for indices & stocks (skip gap on day 0)
      const rng = this.rng;
      const gGap = this.dayIndex > 0 ? rng.normal() : 0;
      const rUSGap = this.dayIndex > 0 ? rng.normal() : 0;
      const rAsiaGap = this.dayIndex > 0 ? rng.normal() : 0;
      const rEUGap = this.dayIndex > 0 ? rng.normal() : 0;
      const ovSqrt = Math.sqrt(OVERNIGHT_VAR_SHARE);
      const regDriftDaily = REGIMES[this.regime].driftOffset / TRADING_DAYS_PER_YEAR;
      const idxList = this._indexIndices;
      const idxGapRet = new Float64Array(idxList.length);

      for (let k = 0; k < idxList.length; k++) {
        const i = idxList[k];
        this._haltTicks[i] = 0;
        this._cbLevel[i] = 0;
        this._upCbLevel[i] = 0;
        this._cbDir[i] = 0;
        if (this.dayIndex > 0) {
          const cyc = this._idxCycle[i];
          const cycVol = cyc ? cyc.volMult : 1;
          const cycDrift = cyc ? cyc.driftAnn / TRADING_DAYS_PER_YEAR : 0;
          const sigmaOv = Math.sqrt(this._variance[i]) * ovSqrt * cycVol;
          const rc = this._regionCode[i];
          const rReg = rc === 0 ? rUSGap : rc === 1 ? rAsiaGap : rEUGap;
          const z = this._betaGlobal[i] * gGap + this._gammaReg[i] * rReg + this._idioWeight[i] * rng.normal();
          const driftOv = (this._dailyDrift[i] + regDriftDaily + cycDrift) * OVERNIGHT_VAR_SHARE;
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
          const capGap = this._dailyLimit[i] > 0 ? 0.35 : 0.95;
          if (rGap < -capGap) rGap = -capGap;
          else if (rGap > capGap) rGap = capGap;
          let openP = Math.max(0.01, this._price[i] * Math.exp(rGap));
          openP = this._clampDailyLimit(i, openP, this._prevClose[i]);
          this._price[i] = openP;
        }
        this._dayOpen[i] = this._price[i];
        this._dayHigh[i] = this._price[i];
        this._dayLow[i] = this._price[i];
        this._dayVol[i] = 0;
      }

      events.push({ type: 'market_open', board: 'equity', dayIndex: this.dayIndex, dateStr: this._currentDateStr, timeStr: TIME_STRINGS[EQUITY_OPEN_TICK] });
    }

    _endCurrentDay(events) {
      // Save daily OHLCV bars & update GARCH variances
      const dStr = this._currentDateStr;
      for (let i = 0; i < this._n; i++) {
        this._dailyHistory[i].push({
          dayIndex: this.dayIndex,
          startDayIndex: this.dayIndex,
          endDayIndex: this.dayIndex,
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
        this._lastCompletedPrevClose[i] = this._prevClose[i];
        this._prevClose[i] = this._price[i];
      }

      events.push({ type: 'day_close', dayIndex: this.dayIndex, dateStr: dStr });

      // Charge overnight financing on bound account at daily close
      if (this._boundAccount && !this._boundAccount.liquidated) {
        this._boundAccount.onDayClose(this);
      }

      this.dayIndex++;
      this.tickOfDay = 0;
      this._dayStarted = false;
      this._equityOpenedToday = false;
      this.isOpen = false;
    }

    step(options) {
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
          isDayEnd: false,
          isEquityClose: false,
          isEquityOpen: false
        };
      }

      const remFrac = options && options.remainingFrac !== undefined ? Math.max(0.05, Math.min(1, options.remainingFrac)) : 1;
      const remSqrt = remFrac === 1 ? 1 : Math.sqrt(remFrac);
      this.subSeconds = 0;
      this._subMinuteUsedFrac = 0;

      const events = [];
      let isDayStart = false;
      if (!this._dayStarted) {
        isDayStart = true;
        this._startNewDay(events);
      }

      const tick = this.tickOfDay;
      const equityOpenNow = tick >= EQUITY_OPEN_TICK && tick < EQUITY_CLOSE_TICK;
      if (equityOpenNow && !this._equityOpenedToday) {
        this._openEquitySession(events);
      }
      this.isOpen = equityOpenNow;

      const timeStr = TIME_STRINGS[tick];
      const clock = {
        dayIndex: this.dayIndex,
        tickOfDay: tick,
        totalTicks: this.totalTicks,
        dateStr: this._currentDateStr,
        timeStr: timeStr,
        isEquityOpen: equityOpenNow
      };

      // Step news engine
      let shockMap = null;
      let newsVolBoost = 0;
      let fxVolBoost = 0;
      let cryptoVolBoost = 0;
      if (this.config.enableNews && this.newsEngine) {
        const nRes = this.newsEngine.stepTick(clock);
        shockMap = nRes.shockMap;
        newsVolBoost = nRes.volBoost;
        fxVolBoost = nRes.fxVolBoost || 0;
        cryptoVolBoost = nRes.cryptoVolBoost || 0;
        if (nRes.newsItems && nRes.newsItems.length > 0) {
          for (let k = 0; k < nRes.newsItems.length; k++) {
            const ni = nRes.newsItems[k];
            if (ni.severity >= 5) {
              this._swanWindowTicks = Math.max(this._swanWindowTicks, TICKS_PER_DAY * 2);
            }
            events.push({ type: 'news', news: ni });
          }
        }
      }
      if (this._swanWindowTicks > 0) this._swanWindowTicks--;
      this._newsVolBoost = newsVolBoost;
      this._fxVolBoost = fxVolBoost;
      this._cryptoVolBoost = cryptoVolBoost;

      const rng = this.rng;
      const arng = this.altRng;
      const recordIntra = this.config.recordIntraday;
      const trackTape = this.config.trackTape;

      let gShock;
      if (equityOpenNow) {
        const eqTick = tick - EQUITY_OPEN_TICK;
        const uMult = U_SHAPE[eqTick];
        const tickScale = uMult * Math.sqrt(INTRADAY_VAR_SHARE / EQUITY_TICKS_PER_DAY) * remSqrt;
        const newsVolMult = 1 + Math.min(0.85, newsVolBoost * 0.22);
        const regDriftTick = (REGIMES[this.regime].driftOffset / TRADING_DAYS_PER_YEAR) * (INTRADAY_VAR_SHARE / EQUITY_TICKS_PER_DAY) * remFrac;
        const driftIntradayScale = (INTRADAY_VAR_SHARE / EQUITY_TICKS_PER_DAY) * remFrac;

        // Global & regional shocks (Student-t df=4 scaled to unit variance)
        gShock = rng.studentTUnit(4);
        const rUS = rng.studentTUnit(4);
        const rAsia = rng.studentTUnit(4);
        const rEU = rng.studentTUnit(4);
        const sysJump = this._sampleSystemicJump(true);

        // Update indices first
        const idxList = this._indexIndices;
        for (let k = 0; k < idxList.length; k++) {
          const i = idxList[k];
          const prevP = this._price[i];

          if (this._haltTicks[i] > 0) {
            this._haltTicks[i]--;
            if (this._haltTicks[i] === 0) this._cbDir[i] = 0;
            this._lastRet[i] = 0;
            this._lastVol[i] = 0;
            if (recordIntra) {
              this._pushMinuteBar(i, this.totalTicks, this.dayIndex, tick, prevP, prevP, prevP, prevP, 0);
            }
            continue;
          }

          const cyc = this._idxCycle[i];
          const cycVol = cyc ? cyc.volMult : 1;
          const cycDriftTick = cyc ? (cyc.driftAnn / TRADING_DAYS_PER_YEAR) * driftIntradayScale : 0;
          const sigmaTick = this._sigmaDaily[i] * tickScale * newsVolMult * cycVol;
          const rc = this._regionCode[i];
          const rReg = rc === 0 ? rUS : rc === 1 ? rAsia : rEU;
          const eps = rng.studentTUnit(4);
          const z = this._betaGlobal[i] * gShock + this._gammaReg[i] * rReg + this._idioWeight[i] * eps;
          const drift = this._dailyDrift[i] * driftIntradayScale + regDriftTick + cycDriftTick;
          let newsShock = 0;
          if (shockMap) {
            const sym = this.instruments[i].symbol;
            if (shockMap[sym]) newsShock = shockMap[sym];
          }
          const sysSens = sysJump !== 0 ? (0.65 + 0.55 * ((this.instruments[i].targetVol || 0.20) / 0.22)) : 0;

          let ret = drift + sigmaTick * z + newsShock + sysJump * sysSens;
          if (ret < -0.14) ret = -0.14;
          else if (ret > 0.14) ret = 0.14;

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
          const tickCap = this._dailyLimit[i] > 0 ? 0.35 : 1.05;
          if (ret < -tickCap) ret = -tickCap;
          else if (ret > tickCap) ret = tickCap;

          let nextP = Math.max(0.01, prevP * Math.exp(ret));
          nextP = this._clampDailyLimit(i, nextP, this._prevClose[i]);
          const effRet = prevP > 0 ? Math.log(nextP / prevP) : 0;
          this._price[i] = nextP;
          this._lastRet[i] = effRet;

          const absRet = Math.abs(effRet);
          const wick = Math.max(sigmaIdio * 0.45, absRet * 0.25);
          const barO = prevP;
          const barC = nextP;
          const barH = this._clampDailyLimit(i, Math.max(barO, barC) * (1 + wick * rng.uniform()), this._prevClose[i]);
          const barL = this._clampDailyLimit(i, Math.max(0.01, Math.min(barO, barC) * (1 - wick * rng.uniform())), this._prevClose[i]);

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
      } else {
        // Off-hours for equities: provide unit-variance global risk shock for 24h FX & Crypto
        gShock = arng.studentTUnit(5);
      }

      // Update FX pairs 24h/day (independent altRng, low vol, mean reversion, carry unwind, HKY peg, no circuit breaker)
      const fxList = this._fxIndices;
      const fxVolMult = Math.sqrt(REGIMES[this.regime].volMult) * (1 + Math.min(0.4, (fxVolBoost + newsVolBoost * 0.25) * 0.25));
      const dShock = arng.studentTUnit(5);
      const fxTickScale = Math.sqrt(1.0 / TICKS_PER_DAY) * remSqrt;
      const fxDriftScale = (1.0 / TICKS_PER_DAY) * remFrac;
      for (let k = 0; k < fxList.length; k++) {
        const i = fxList[k];
        const prevP = this._price[i];
        const sigmaTick = this._sigmaDaily[i] * fxTickScale * fxVolMult;
        const eps = arng.studentTUnit(5);
        const z = this._fxAD[i] * dShock + this._fxAR[i] * gShock + this._fxW[i] * eps;
        const meanRev = (-this._fxKappa[i] * (Math.log(prevP) - this._fxLnFair[i])) / TICKS_PER_DAY;
        let jump = 0;
        if (this._fxCarryUnwindProb[i] > 0 && arng.chance(this._fxCarryUnwindProb[i])) {
          jump = -arng.range(0.02, 0.04); // carry unwind sudden JPY surge
        } else if (this._fxPolJumpProb[i] > 0 && arng.chance(this._fxPolJumpProb[i])) {
          jump = (arng.chance(0.55) ? -1 : 1) * arng.range(0.008, 0.018);
        }
        let newsShock = 0;
        if (shockMap) {
          const sym = this.instruments[i].symbol;
          if (shockMap[sym]) newsShock += shockMap[sym];
          if (shockMap.FX_USD) newsShock += shockMap.FX_USD * this._fxADRaw[i];
        }

        let ret = this._dailyDrift[i] * fxDriftScale + sigmaTick * z + meanRev + jump + newsShock;
        if (ret < -0.05) ret = -0.05;
        else if (ret > 0.05) ret = 0.05;

        let nextP = Math.max(this._minPrice[i], prevP * Math.exp(ret));
        if (this._fxPegMin[i] > 0) {
          if (nextP < this._fxPegMin[i]) nextP = this._fxPegMin[i];
          else if (nextP > this._fxPegMax[i]) nextP = this._fxPegMax[i];
        }
        this._price[i] = nextP;
        this._lastRet[i] = prevP > 0 ? Math.log(nextP / prevP) : 0;

        const absRet = Math.abs(this._lastRet[i]);
        const wick = Math.max(sigmaTick * 0.40, absRet * 0.20);
        const barO = prevP;
        const barC = nextP;
        let barH = Math.max(barO, barC) * (1 + wick * arng.uniform());
        let barL = Math.max(this._minPrice[i], Math.min(barO, barC) * (1 - wick * arng.uniform()));
        if (this._fxPegMin[i] > 0) {
          if (barH > this._fxPegMax[i]) barH = this._fxPegMax[i];
          if (barL < this._fxPegMin[i]) barL = this._fxPegMin[i];
        }

        if (barH > this._dayHigh[i]) this._dayHigh[i] = barH;
        if (barL < this._dayLow[i]) this._dayLow[i] = barL;

        const volMag = 1 + (sigmaTick > 0 ? Math.min(5, (absRet / sigmaTick) * 1.1) : 0);
        const vol = Math.round(this._baseTickVol[i] * volMag * (0.65 + 0.7 * arng.uniform()));
        this._lastVol[i] = vol;
        this._dayVol[i] += vol;

        if (recordIntra) {
          this._pushMinuteBar(i, this.totalTicks, this.dayIndex, tick, barO, barH, barL, barC, vol);
        }
        if (trackTape) {
          this._pushTape(i, timeStr, nextP, vol, this._lastRet[i] >= 0 ? 1 : -1);
        }
      }

      // Update Crypto instruments 24h/day (independent 4-state cycle, momentum, fat-tail Student-t(3), Poisson jumps, Meme pump)
      const cryptoTickScale = Math.sqrt(1.0 / TICKS_PER_DAY) * remSqrt;
      const cryptoDriftScale = (1.0 / TICKS_PER_DAY) * remFrac;
      const cReg = CRYPTO_REGIMES[this.cryptoRegime];
      const cryptoVolMult = cReg.volMult * (1 + Math.min(0.65, (cryptoVolBoost + newsVolBoost * 0.20) * 0.30));
      const cryptoList = this._cryptoIndices;
      let crxTickRet = 0;

      for (let k = 0; k < cryptoList.length; k++) {
        const i = cryptoList[k];
        const prevP = this._price[i];
        let ret = 0;
        let sigmaTick = this._sigmaDaily[i] * cryptoTickScale * cryptoVolMult;

        if (i === this._crxIdx) {
          const eps = arng.studentTUnit(3);
          const z = 0.30 * gShock + 0.9539 * eps;
          const drift = (cReg.drift / TRADING_DAYS_PER_YEAR) * cryptoDriftScale;
          const momentum = 0.04 * this._crxEmaRet;
          let jump = 0;
          if (arng.chance(1 / (8 * TICKS_PER_DAY))) {
            jump = (arng.chance(0.5) ? 1 : -1) * arng.range(0.04, 0.12);
          }
          let newsShock = 0;
          if (shockMap) {
            if (shockMap.CRX) newsShock += shockMap.CRX;
            if (shockMap.CRYPTO) newsShock += shockMap.CRYPTO;
          }
          ret = drift + sigmaTick * z + momentum + jump + newsShock;
          if (ret < -0.22) ret = -0.22;
          else if (ret > 0.22) ret = 0.22;
          crxTickRet = ret;
          this._crxEmaRet = this._crxEmaRet * (59 / 60) + ret * (1 / 60);
        } else {
          const eps = arng.studentTUnit(3);
          let memeAdj = 0;
          if (this._isMeme[i]) {
            if (arng.chance(1 / (45 * TICKS_PER_DAY))) {
              const pump = arng.range(0.15, 0.38);
              memeAdj += pump;
              this._memePullback[i] += pump * 0.72;
            }
            if (this._memePullback[i] > 0.0001) {
              const pb = this._memePullback[i] * 0.015;
              memeAdj -= pb;
              this._memePullback[i] -= pb;
            }
          }
          let newsShock = 0;
          if (shockMap) {
            const sym = this.instruments[i].symbol;
            if (shockMap[sym]) newsShock += shockMap[sym];
          }
          ret = this._stockBeta[i] * crxTickRet + sigmaTick * eps + memeAdj + newsShock;
          if (ret < -0.28) ret = -0.28;
          else if (ret > 0.42) ret = 0.42;
        }

        const nextP = Math.max(this._minPrice[i], prevP * Math.exp(ret));
        this._price[i] = nextP;
        this._lastRet[i] = ret;

        const absRet = Math.abs(ret);
        const wick = Math.max(sigmaTick * 0.55, absRet * 0.30);
        const barO = prevP;
        const barC = nextP;
        const barH = Math.max(barO, barC) * (1 + wick * arng.uniform());
        const barL = Math.max(this._minPrice[i], Math.min(barO, barC) * (1 - wick * arng.uniform()));

        if (barH > this._dayHigh[i]) this._dayHigh[i] = barH;
        if (barL < this._dayLow[i]) this._dayLow[i] = barL;

        const volMag = 1 + (sigmaTick > 0 ? Math.min(12, (absRet / sigmaTick) * 1.5) : 0) + cryptoVolBoost * 1.2;
        const vol = Math.round(this._baseTickVol[i] * volMag * (0.45 + 1.1 * arng.uniform()));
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

      let isEquityClose = false;
      let isEquityOpenEvent = false;
      if (this.tickOfDay === EQUITY_OPEN_TICK && !this._equityOpenedToday) {
        this._openEquitySession(events);
        isEquityOpenEvent = true;
      }

      // Risk / limit / SL-TP / liquidation check on bound account every tick
      // On the final 16:29->16:30 tick (equityOpenNow === true), allow equity orders/SL-TP triggered during 16:29 to execute before locking close
      if (this._boundAccount && !this._boundAccount.liquidated) {
        const prevForce = this._forceEquityOpen;
        if (equityOpenNow && this.tickOfDay === EQUITY_CLOSE_TICK) {
          this._forceEquityOpen = true;
        }
        const acctEvents = this._boundAccount.onTick(this, events);
        this._forceEquityOpen = prevForce;
        if (acctEvents && acctEvents.length > 0) {
          for (let k = 0; k < acctEvents.length; k++) {
            events.push(acctEvents[k]);
          }
        }
      }

      if (this.tickOfDay === EQUITY_CLOSE_TICK) {
        isEquityClose = true;
        for (let k = 0; k < this._indexIndices.length; k++) {
          const i = this._indexIndices[k];
          this._haltTicks[i] = 0;
          this._cbDir[i] = 0;
        }
        this.isOpen = false;
        events.push({ type: 'market_close', board: 'equity', dayIndex: this.dayIndex, dateStr: this._currentDateStr, timeStr: TIME_STRINGS[EQUITY_CLOSE_TICK] });
      } else {
        this.isOpen = this.isEquityOpen();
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
        isDayEnd: isDayEnd,
        isEquityClose: isEquityClose,
        isEquityOpen: isEquityOpenEvent
      };
    }

    // Fast daily-resolution simulation step for multi-year historical K-line pregeneration & live fast-day speeds
    // Preserves Markov regimes, GARCH(1,1) vol clustering, cross-market correlations, news jumps, FX peg & Brownian-bridge OHLCV
    _stepFastDaily(recordNewsInFeed, outEvents, liveMode) {
      this._currentDateStr = this.formatDayIndex(this.dayIndex);
      const dStr = this._currentDateStr;

      if (this.dayIndex > 0) {
        this._transitionRegimeDaily(outEvents, !!recordNewsInFeed);
        this._stepIndexCyclesDaily(outEvents, !!recordNewsInFeed);
        this._transitionCryptoAndFxDaily();
      }

      let shockMap = null;
      let newsVolBoost = 0;
      let fxVolBoost = 0;
      let cryptoVolBoost = 0;
      if (this.config.enableNews && this.newsEngine && this.newsEngine.stepDaily && this.dayIndex > 0) {
        const midEqTick = EQUITY_OPEN_TICK + 180; // 12:30
        const clock = {
          dayIndex: this.dayIndex,
          tickOfDay: midEqTick,
          totalTicks: this.totalTicks + midEqTick,
          dateStr: dStr,
          timeStr: TIME_STRINGS[midEqTick]
        };
        const nRes = this.newsEngine.stepDaily(clock, !!recordNewsInFeed);
        shockMap = nRes.shockMap;
        newsVolBoost = nRes.volBoost;
        fxVolBoost = nRes.fxVolBoost;
        cryptoVolBoost = nRes.cryptoVolBoost;
        if (nRes.newsItems && nRes.newsItems.length > 0) {
          for (let k = 0; k < nRes.newsItems.length; k++) {
            const ni = nRes.newsItems[k];
            if (ni.severity >= 5) {
              this._swanWindowDays = Math.max(this._swanWindowDays, 2);
            }
            if (outEvents) outEvents.push({ type: 'news', news: ni });
          }
        }
      }
      if (this._swanWindowDays > 0) this._swanWindowDays--;
      if (liveMode) {
        this._newsVolBoost = newsVolBoost;
        this._fxVolBoost = fxVolBoost;
        this._cryptoVolBoost = cryptoVolBoost;
      }

      const rng = this.rng;
      const arng = this.altRng;
      const ovSqrt = Math.sqrt(OVERNIGHT_VAR_SHARE);
      const intraSqrt = Math.sqrt(INTRADAY_VAR_SHARE);
      const newsVolMult = 1 + Math.min(0.65, newsVolBoost * 0.22);
      // Slight +0.020/yr offset compensates the 6-state Markov chain stationary regime drift (~ -0.015/yr)
      const regDriftDaily = (REGIMES[this.regime].driftOffset + 0.020) / TRADING_DAYS_PER_YEAR;
      const newsComp = this.config.enableNews && this.newsEngine && this.newsEngine.getDailyCompensator
        ? this.newsEngine.getDailyCompensator()
        : null;

      // 1. Equity Indices
      const gGap = this.dayIndex > 0 ? rng.normal() : 0;
      const rUSGap = this.dayIndex > 0 ? rng.normal() : 0;
      const rAsiaGap = this.dayIndex > 0 ? rng.normal() : 0;
      const rEUGap = this.dayIndex > 0 ? rng.normal() : 0;
      const gIntra = rng.studentTUnit(6);
      const rUSIntra = rng.studentTUnit(6);
      const rAsiaIntra = rng.studentTUnit(6);
      const rEUIntra = rng.studentTUnit(6);
      const sysJumpDay = this.dayIndex > 0 ? this._sampleSystemicJump(false) : 0;

      const idxList = this._indexIndices;
      const idxGapRet = new Float64Array(idxList.length);
      const idxIntraRet = new Float64Array(idxList.length);

      for (let k = 0; k < idxList.length; k++) {
        const i = idxList[k];
        const prevC = this._price[i];
        const sym = this.instruments[i].symbol;
        let newsShock = 0;
        if (shockMap && shockMap[sym]) newsShock = shockMap[sym];
        const compDaily = this.dayIndex > 0 && newsComp && newsComp[sym] ? newsComp[sym] : 0;
        const rc = this._regionCode[i];
        const cyc = this._idxCycle[i];
        const cycVol = cyc ? cyc.volMult : 1;
        const cycDriftDaily = cyc ? cyc.driftAnn / TRADING_DAYS_PER_YEAR : 0;
        const sysSens = sysJumpDay !== 0 ? (0.65 + 0.55 * ((this.instruments[i].targetVol || 0.20) / 0.22)) : 0;

        let rGap = 0;
        if (this.dayIndex > 0) {
          const sigmaOv = this._sigmaDaily[i] * ovSqrt * cycVol;
          const rRegG = rc === 0 ? rUSGap : rc === 1 ? rAsiaGap : rEUGap;
          const zG = this._betaGlobal[i] * gGap + this._gammaReg[i] * rRegG + this._idioWeight[i] * rng.normal();
          rGap = (this._dailyDrift[i] + regDriftDaily + cycDriftDaily - compDaily) * OVERNIGHT_VAR_SHARE + sigmaOv * zG + newsShock * 0.28 + sysJumpDay * sysSens * 0.30;
          if (rGap < -0.22) rGap = -0.22;
          else if (rGap > 0.22) rGap = 0.22;
        }
        idxGapRet[k] = rGap;
        const dayOpen = Math.max(1e-9, prevC * Math.exp(rGap));

        const sigmaIntra = this._sigmaDaily[i] * intraSqrt * newsVolMult * cycVol;
        const rRegI = rc === 0 ? rUSIntra : rc === 1 ? rAsiaIntra : rEUIntra;
        const zI = this._betaGlobal[i] * gIntra + this._gammaReg[i] * rRegI + this._idioWeight[i] * rng.studentTUnit(6);
        let rIntra = (this._dailyDrift[i] + regDriftDaily + cycDriftDaily - compDaily) * INTRADAY_VAR_SHARE + sigmaIntra * zI + newsShock * 0.72 + sysJumpDay * sysSens * 0.70;
        if (rIntra < -0.20) rIntra = -0.20;
        else if (rIntra > 0.20) rIntra = 0.20;
        idxIntraRet[k] = rIntra;

        let dayClose = Math.max(1e-9, dayOpen * Math.exp(rIntra));
        // Respect L3 daily -20% circuit breaker cap from prevClose
        if (this.dayIndex > 0 && dayClose < prevC * 0.798) {
          dayClose = prevC * 0.798;
          idxIntraRet[k] = Math.log(dayClose / dayOpen);
        }

        const hl = synthDailyHighLow(dayOpen, dayClose, sigmaIntra, rng, 1e-9, 0);
        const absR = Math.abs(rIntra);
        const volMag = 1 + (sigmaIntra > 0 ? Math.min(6, (absR / sigmaIntra) * 0.9) : 0) + newsVolBoost * 0.8;
        const dayVol = Math.round(this._baseTickVol[i] * EQUITY_TICKS_PER_DAY * volMag * (0.72 + 0.56 * rng.uniform()));

        this._dayOpen[i] = dayOpen;
        this._dayHigh[i] = hl.high;
        this._dayLow[i] = hl.low;
        this._price[i] = dayClose;
        this._dayVol[i] = dayVol;
      }

      // 2. Individual Stocks
      const secShocks = this._sectorShocks;
      for (let s = 0; s < secShocks.length; s++) {
        secShocks[s] = rng.normal() * 0.0055;
      }
      const stkList = this._stockIndices;
      for (let k = 0; k < stkList.length; k++) {
        const i = stkList[k];
        const prevC = this._price[i];
        const pIdx = this._parentIdx[i];
        const sym = this.instruments[i].symbol;
        const sec = this.instruments[i].sector;
        let newsShock = 0;
        if (shockMap) {
          if (shockMap[sym]) newsShock += shockMap[sym];
          if (shockMap[sec]) newsShock += shockMap[sec];
        }
        const compDaily = this.dayIndex > 0 && newsComp ? ((newsComp[sym] || 0) + (newsComp[sec] || 0)) : 0;
        // Gentle long-horizon cointegration with parent index so 20y constituent stocks outperform/underperform realistically without 1000x divergence
        const relSpread = Math.log(prevC / this._initialTargetPrice[i]) - this._stockBeta[i] * Math.log(this._price[pIdx] / this._initialTargetPrice[pIdx]);
        const spreadRev = -0.0012 * relSpread;

        let rGap = 0;
        const stockLim = this._dailyLimit[i];
        const dayCap = stockLim > 0 ? 0.38 : 1.05;
        if (this.dayIndex > 0) {
          const sigmaOv = this._sigmaDaily[i] * ovSqrt;
          rGap = this._stockBeta[i] * idxGapRet[pIdx] + (spreadRev - compDaily) * OVERNIGHT_VAR_SHARE + sigmaOv * rng.normal() + newsShock * 0.28;
          if (rGap < -dayCap) rGap = -dayCap;
          else if (rGap > dayCap) rGap = dayCap;
        }
        let dayOpen = Math.max(1e-9, prevC * Math.exp(rGap));
        if (this.dayIndex > 0 && stockLim > 0) {
          dayOpen = this._clampDailyLimit(i, dayOpen, prevC);
        }

        const sigmaIdio = this._sigmaDaily[i] * intraSqrt * newsVolMult;
        const secRet = secShocks[this._sectorIdx[i]];
        let rIntra = this._stockBeta[i] * idxIntraRet[pIdx] + (spreadRev - compDaily) * INTRADAY_VAR_SHARE + secRet + sigmaIdio * rng.studentTUnit(6) + newsShock * 0.72;
        if (rIntra < -dayCap) rIntra = -dayCap;
        else if (rIntra > dayCap) rIntra = dayCap;

        let dayClose = Math.max(1e-9, dayOpen * Math.exp(rIntra));
        if (this.dayIndex > 0 && stockLim > 0) {
          dayClose = this._clampDailyLimit(i, dayClose, prevC);
        }
        const effSigma = Math.sqrt(sigmaIdio * sigmaIdio + Math.pow(this._stockBeta[i] * this._sigmaDaily[pIdx] * intraSqrt, 2));
        const limLo = this.dayIndex > 0 && stockLim > 0 ? Math.max(1e-9, prevC * (1 - stockLim)) : 1e-9;
        const limHi = this.dayIndex > 0 && stockLim > 0 ? prevC * (1 + stockLim) : 0;
        const hl = synthDailyHighLow(dayOpen, dayClose, effSigma, rng, limLo, limHi);
        const volMag = 1 + (effSigma > 0 ? Math.min(7, (Math.abs(rIntra) / effSigma) * 0.9) : 0) + newsVolBoost * 0.8;
        const dayVol = Math.round(this._baseTickVol[i] * EQUITY_TICKS_PER_DAY * volMag * (0.72 + 0.56 * rng.uniform()));

        this._dayOpen[i] = dayOpen;
        this._dayHigh[i] = hl.high;
        this._dayLow[i] = hl.low;
        this._price[i] = dayClose;
        this._dayVol[i] = dayVol;
      }

      // 3. FX Pairs (altRng, strict HKY peg)
      const fxList = this._fxIndices;
      const fxVolMult = Math.sqrt(REGIMES[this.regime].volMult) * (1 + Math.min(0.4, (fxVolBoost + newsVolBoost * 0.25) * 0.25));
      const dGap = this.dayIndex > 0 ? arng.normal() : 0;
      const dIntra = arng.studentTUnit(6);

      for (let k = 0; k < fxList.length; k++) {
        const i = fxList[k];
        const prevC = this._price[i];
        const pegMin = this._fxPegMin[i];
        const pegMax = this._fxPegMax[i];
        let newsShock = 0;
        if (shockMap) {
          const sym = this.instruments[i].symbol;
          if (shockMap[sym]) newsShock += shockMap[sym];
          if (shockMap.FX_USD) newsShock += shockMap.FX_USD * this._fxADRaw[i];
        }

        let rGap = 0;
        if (this.dayIndex > 0) {
          const sigmaOv = this._sigmaDaily[i] * fxVolMult * ovSqrt;
          const zG = this._fxAD[i] * dGap + this._fxAR[i] * gGap + this._fxW[i] * arng.normal();
          const meanRevG = -this._fxKappa[i] * (Math.log(prevC) - this._fxLnFair[i]) * OVERNIGHT_VAR_SHARE;
          rGap = this._dailyDrift[i] * OVERNIGHT_VAR_SHARE + sigmaOv * zG + meanRevG + newsShock * 0.28;
          if (rGap < -0.06) rGap = -0.06;
          else if (rGap > 0.06) rGap = 0.06;
        }
        let dayOpen = Math.max(this._minPrice[i], prevC * Math.exp(rGap));
        if (pegMin > 0) {
          if (dayOpen < pegMin) dayOpen = pegMin;
          else if (dayOpen > pegMax) dayOpen = pegMax;
        }

        const sigmaIntra = this._sigmaDaily[i] * fxVolMult * intraSqrt;
        const zI = this._fxAD[i] * dIntra + this._fxAR[i] * gIntra + this._fxW[i] * arng.studentTUnit(6);
        const meanRevI = -this._fxKappa[i] * (Math.log(dayOpen) - this._fxLnFair[i]) * INTRADAY_VAR_SHARE;
        let jump = 0;
        if (this._fxCarryUnwindProb[i] > 0 && arng.chance(this._fxCarryUnwindProb[i] * TICKS_PER_DAY)) {
          jump = -arng.range(0.02, 0.04);
        } else if (this._fxPolJumpProb[i] > 0 && arng.chance(this._fxPolJumpProb[i] * TICKS_PER_DAY)) {
          jump = (arng.chance(0.55) ? -1 : 1) * arng.range(0.008, 0.018);
        }
        let rIntra = this._dailyDrift[i] * INTRADAY_VAR_SHARE + sigmaIntra * zI + meanRevI + jump + newsShock * 0.72;
        if (rIntra < -0.08) rIntra = -0.08;
        else if (rIntra > 0.08) rIntra = 0.08;

        let dayClose = Math.max(this._minPrice[i], dayOpen * Math.exp(rIntra));
        if (pegMin > 0) {
          if (dayClose < pegMin) dayClose = pegMin;
          else if (dayClose > pegMax) dayClose = pegMax;
        }

        const hl = synthDailyHighLow(dayOpen, dayClose, sigmaIntra, arng, pegMin > 0 ? pegMin : this._minPrice[i], pegMax);
        const volMag = 1 + (sigmaIntra > 0 ? Math.min(4, (Math.abs(rIntra) / sigmaIntra) * 0.8) : 0);
        const dayVol = Math.round(this._baseTickVol[i] * TICKS_PER_DAY * volMag * (0.75 + 0.5 * arng.uniform()));

        this._dayOpen[i] = dayOpen;
        this._dayHigh[i] = hl.high;
        this._dayLow[i] = hl.low;
        this._price[i] = dayClose;
        this._dayVol[i] = dayVol;
      }

      // 4. Crypto (altRng, independent 4-state cycle, fat tails, Poisson jumps, Meme pump/pullback)
      const CRYPTO_OV_SHARE = 0.40;
      const CRYPTO_INTRA_SHARE = 0.60;
      const cryptoOvSqrt = Math.sqrt(CRYPTO_OV_SHARE);
      const cryptoIntraSqrt = Math.sqrt(CRYPTO_INTRA_SHARE);
      const cReg = CRYPTO_REGIMES[this.cryptoRegime];
      const cryptoVolMult = cReg.volMult * (1 + Math.min(0.65, (cryptoVolBoost + newsVolBoost * 0.20) * 0.30));
      const cryptoList = this._cryptoIndices;
      const crxCompDaily = this.dayIndex > 0 && newsComp ? ((newsComp.CRX || 0) + (newsComp.CRYPTO || 0)) : 0;
      // Add secular crypto adoption drift (~+14%/yr) + Merton jump compensator so 20-year crypto history shows boom/bust growth rather than collapse
      const crxAdjDriftDaily = (cReg.drift + 0.14) / TRADING_DAYS_PER_YEAR - crxCompDaily;
      let crxGapRet = 0;
      let crxIntraRet = 0;

      for (let k = 0; k < cryptoList.length; k++) {
        const i = cryptoList[k];
        const prevC = this._price[i];
        let newsShock = 0;
        if (shockMap) {
          if (i === this._crxIdx) {
            if (shockMap.CRX) newsShock += shockMap.CRX;
            if (shockMap.CRYPTO) newsShock += shockMap.CRYPTO;
          } else {
            const sym = this.instruments[i].symbol;
            if (shockMap[sym]) newsShock += shockMap[sym];
          }
        }

        let rGap = 0;
        let rIntra = 0;
        let sigmaIntra = this._sigmaDaily[i] * cryptoVolMult * cryptoIntraSqrt;
        let memePeakBoost = 0;

        if (i === this._crxIdx) {
          if (this.dayIndex > 0) {
            const sigmaOv = this._sigmaDaily[i] * cReg.volMult * cryptoOvSqrt;
            const zG = 0.30 * gGap + 0.9539 * arng.studentTUnit(4);
            rGap = crxAdjDriftDaily * CRYPTO_OV_SHARE + sigmaOv * zG + newsShock * 0.35;
            if (rGap < -0.25) rGap = -0.25;
            else if (rGap > 0.25) rGap = 0.25;
            crxGapRet = rGap;
          }
          const zI = 0.30 * gIntra + 0.9539 * arng.studentTUnit(4);
          let jump = 0;
          if (arng.chance(1 / 8)) {
            jump = (arng.chance(0.5) ? 1 : -1) * arng.range(0.04, 0.12);
          }
          rIntra = crxAdjDriftDaily * CRYPTO_INTRA_SHARE + sigmaIntra * zI + jump + newsShock * 0.65;
          if (rIntra < -0.32) rIntra = -0.32;
          else if (rIntra > 0.32) rIntra = 0.32;
          crxIntraRet = rIntra;
        } else {
          const sym = this.instruments[i].symbol;
          const coinComp = this.dayIndex > 0 && newsComp && newsComp[sym] ? newsComp[sym] : 0;
          const crxP = this._price[this._crxIdx];
          const relSpread = Math.log(prevC / this._initialTargetPrice[i]) - this._stockBeta[i] * Math.log(crxP / this._initialTargetPrice[this._crxIdx]);
          const spreadRev = -0.0018 * relSpread;
          if (this.dayIndex > 0) {
            const sigmaOv = this._sigmaDaily[i] * cReg.volMult * cryptoOvSqrt;
            rGap = this._stockBeta[i] * crxGapRet + (spreadRev - coinComp) * CRYPTO_OV_SHARE + sigmaOv * arng.studentTUnit(4) + newsShock * 0.35;
            if (rGap < -0.32) rGap = -0.32;
            else if (rGap > 0.35) rGap = 0.35;
          }
          let memeNet = 0;
          if (this._isMeme[i] && arng.chance(1 / 45)) {
            const pump = arng.range(0.15, 0.38);
            memeNet = pump * 0.28; // 72% pulls back intraday leaving iconic meme upper wick
            memePeakBoost = pump;
          }
          rIntra = this._stockBeta[i] * crxIntraRet + (spreadRev - coinComp) * CRYPTO_INTRA_SHARE + sigmaIntra * arng.studentTUnit(4) + memeNet + newsShock * 0.65;
          if (rIntra < -0.38) rIntra = -0.38;
          else if (rIntra > 0.48) rIntra = 0.48;
        }

        const dayOpen = Math.max(1e-9, prevC * Math.exp(rGap));
        const dayClose = Math.max(1e-9, dayOpen * Math.exp(rIntra));
        const effSigma = i === this._crxIdx
          ? sigmaIntra
          : Math.sqrt(sigmaIntra * sigmaIntra + Math.pow(this._stockBeta[i] * this._sigmaDaily[this._crxIdx] * cryptoVolMult * cryptoIntraSqrt, 2));
        const hl = synthDailyHighLow(dayOpen, dayClose, effSigma, arng, 1e-9, 0);
        if (memePeakBoost > 0) {
          const memeHigh = dayOpen * Math.exp(Math.max(0, rIntra) + memePeakBoost * 0.72);
          if (memeHigh > hl.high) hl.high = memeHigh;
        }
        const volMag = 1 + (effSigma > 0 ? Math.min(8, (Math.abs(rIntra) / effSigma) * 1.1) : 0) + cryptoVolBoost * 0.8;
        const dayVol = Math.round(this._baseTickVol[i] * TICKS_PER_DAY * volMag * (0.65 + 0.75 * arng.uniform()));

        this._dayOpen[i] = dayOpen;
        this._dayHigh[i] = hl.high;
        this._dayLow[i] = hl.low;
        this._price[i] = dayClose;
        this._dayVol[i] = dayVol;
      }

      // In live fast-day mode (5d/15d/30d/60d), run full account risk & order checks along the OHLC path
      if (liveMode) {
        const acc = this._boundAccount;
        const events = outEvents || [];
        // Reset daily circuit breaker flags & emit circuit_breaker events if day extremes crossed -7% / +8%
        for (let k = 0; k < this._indexIndices.length; k++) {
          const i = this._indexIndices[k];
          this._haltTicks[i] = 0;
          this._cbLevel[i] = 0;
          this._upCbLevel[i] = 0;
          this._cbDir[i] = 0;
          const prevC = this._prevClose[i];
          if (prevC > 0) {
            const dnPct = (this._dayLow[i] - prevC) / prevC;
            const upPct = (this._dayHigh[i] - prevC) / prevC;
            if (dnPct <= -0.07) {
              const lvl = dnPct <= -0.20 ? 3 : dnPct <= -0.13 ? 2 : 1;
              events.push({
                type: 'circuit_breaker',
                direction: 'down',
                symbol: this.instruments[i].symbol,
                name: this.instruments[i].name,
                level: lvl,
                haltTicks: lvl === 3 ? EQUITY_TICKS_PER_DAY : 15,
                changePct: dnPct,
                regimeLabel: REGIMES[this.regime].label,
                dateStr: dStr,
                timeStr: '14:30'
              });
            } else if (upPct >= 0.08) {
              const lvl = upPct >= 0.15 ? 2 : 1;
              events.push({
                type: 'circuit_breaker',
                direction: 'up',
                symbol: this.instruments[i].symbol,
                name: this.instruments[i].name,
                level: lvl,
                haltTicks: lvl === 2 ? 15 : 10,
                changePct: upPct,
                regimeLabel: REGIMES[this.regime].label,
                dateStr: dStr,
                timeStr: '14:30'
              });
            }
          }
        }

        if (acc && !acc.liquidated && (acc.positions.length > 0 || acc.orders.length > 0)) {
          const finalClose = this._price.slice();
          this._forceEquityOpen = true;
          const checkStep = (pricePicker) => {
            for (let i = 0; i < this._n; i++) {
              this._price[i] = pricePicker(i, finalClose[i]);
            }
            const aEv = acc.onTick(this, events);
            if (aEv && aEv.length > 0) {
              for (let k = 0; k < aEv.length; k++) events.push(aEv[k]);
            }
            return acc.liquidated;
          };

          let liq = checkStep((i) => this._dayOpen[i]);
          if (!liq && (acc.positions.length > 0 || acc.orders.length > 0)) {
            liq = checkStep((i, fc) => (fc >= this._dayOpen[i] ? this._dayLow[i] : this._dayHigh[i]));
          }
          if (!liq && (acc.positions.length > 0 || acc.orders.length > 0)) {
            liq = checkStep((i, fc) => (fc >= this._dayOpen[i] ? this._dayHigh[i] : this._dayLow[i]));
          }
          if (!liq) {
            liq = checkStep((i, fc) => fc);
          }
          this._forceEquityOpen = false;

          if (liq) {
            // Freeze on liquidation with current daily bar recorded
            this._dailyHistory.forEach((hist, i) => {
              hist.push({
                dayIndex: this.dayIndex,
                startDayIndex: this.dayIndex,
                endDayIndex: this.dayIndex,
                dateStr: dStr,
                label: dStr,
                open: this._dayOpen[i],
                high: this._dayHigh[i],
                low: this._dayLow[i],
                close: this._price[i],
                volume: this._dayVol[i]
              });
            });
            return true;
          }
        } else if (acc && !acc.liquidated) {
          this._forceEquityOpen = true;
          const aEv = acc.onTick(this, events);
          this._forceEquityOpen = false;
          if (aEv && aEv.length > 0) {
            for (let k = 0; k < aEv.length; k++) events.push(aEv[k]);
          }
        }

        // Keep intraday ring buffer & tape fresh with today's summary so switching back to intraday/1m never renders blank
        for (let i = 0; i < this._n; i++) {
          const isEq = this._boardCode[i] === 0;
          const activeTicks = isEq ? EQUITY_TICKS_PER_DAY : TICKS_PER_DAY;
          this._lastVol[i] = Math.max(1, Math.round(this._dayVol[i] / activeTicks));
          this._ringCount[i] = 0;
          this._ringHead[i] = 0;
          if (this.config.recordIntraday) {
            this._pushMinuteBar(i, this.totalTicks, this.dayIndex, isEq ? EQUITY_OPEN_TICK : 0, this._dayOpen[i], this._dayHigh[i], this._dayLow[i], this._price[i], this._dayVol[i]);
          }
          if (this.config.trackTape) {
            this._pushTape(i, isEq ? '16:30' : '23:59', this._price[i], this._lastVol[i], this._price[i] >= this._dayOpen[i] ? 1 : -1);
          }
        }
      }

      // Commit daily OHLCV bars & update GARCH variances
      for (let i = 0; i < this._n; i++) {
        this._dailyHistory[i].push({
          dayIndex: this.dayIndex,
          startDayIndex: this.dayIndex,
          endDayIndex: this.dayIndex,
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
        this._lastCompletedPrevClose[i] = this._prevClose[i];
        this._prevClose[i] = this._price[i];
      }

      if (liveMode) {
        if (this._boundAccount && !this._boundAccount.liquidated) {
          this._boundAccount.onDayClose(this);
        }
        if (this.newsEngine && this.newsEngine._lastCalendarGenDay < this.dayIndex + 10) {
          this.newsEngine.syncCalendarAfterFastDays(this.dayIndex);
        }
      }

      this.dayIndex++;
      this.tickOfDay = 0;
      this._dayStarted = false;
      this._equityOpenedToday = false;
      this.isOpen = false;
      this.totalTicks += TICKS_PER_DAY;
      return false;
    }

    // Live sub-minute step (used for 1s / 5s / 30s simulation speeds)
    // Diffuses fractional-minute variance cleanly so prices, 1m candle wicks, tape & clock tick every second
    stepSubSecond(dtSec) {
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

      // If day hasn't started yet or equity session is about to open, step canonically first
      if (!this._dayStarted || (this.tickOfDay === EQUITY_OPEN_TICK && !this._equityOpenedToday)) {
        return this.step();
      }

      const prevWholeSec = Math.floor(this.subSeconds);
      this.subSeconds += dtSec;

      // Crossed into the next simulated minute -> close out remaining variance via canonical step()
      if (this.subSeconds >= 60) {
        const carry = this.subSeconds - 60;
        const remFrac = Math.max(0.05, 1 - this._subMinuteUsedFrac);
        const res = this.step({ remainingFrac: remFrac });
        if (!res.frozen && !res.isDayEnd) {
          this.subSeconds = Math.min(59.999, Math.max(0, carry));
        }
        return res;
      }

      const rawFrac = Math.max(0.0005, dtSec / 60);
      const availFrac = Math.max(0, 0.96 - this._subMinuteUsedFrac);
      const frac = Math.min(rawFrac, availFrac);
      if (frac <= 0) {
        return {
          frozen: false,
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

      this._subMinuteUsedFrac += frac;
      const fracSqrt = Math.sqrt(frac);
      const equityOpenNow = this.isEquityOpen();
      const eqTickIdx = Math.max(0, Math.min(EQUITY_TICKS_PER_DAY - 1, this.tickOfDay - EQUITY_OPEN_TICK));
      const uMult = U_SHAPE[eqTickIdx];
      const srng = this._subRng;
      const events = [];
      const curWholeSec = Math.floor(this.subSeconds);
      const emitTape = this.config.trackTape && curWholeSec !== prevWholeSec;
      const baseTime = TIME_STRINGS[Math.min(this.tickOfDay, TICKS_PER_DAY - 1)];
      const fullTimeStr = baseTime + ':' + (curWholeSec < 10 ? '0' : '') + curWholeSec;

      const gSub = srng.normal();
      const rUSSub = srng.normal();
      const rAsiaSub = srng.normal();
      const rEUSub = srng.normal();
      const dSub = srng.normal();

      const newsVolMult = 1 + Math.min(0.85, this._newsVolBoost * 0.22);
      const fxVolMult = Math.sqrt(REGIMES[this.regime].volMult) * (1 + Math.min(0.4, (this._fxVolBoost + this._newsVolBoost * 0.25) * 0.25));
      const cReg = CRYPTO_REGIMES[this.cryptoRegime];
      const cryptoVolMult = cReg.volMult * (1 + Math.min(0.65, (this._cryptoVolBoost + this._newsVolBoost * 0.20) * 0.30));

      const eqTickScale = uMult * Math.sqrt(INTRADAY_VAR_SHARE / EQUITY_TICKS_PER_DAY) * fracSqrt;
      const fxTickScale = Math.sqrt(1.0 / TICKS_PER_DAY) * fracSqrt;
      const crTickScale = Math.sqrt(1.0 / TICKS_PER_DAY) * fracSqrt;

      const updateLiveBar = (i, nextP, vol, ret) => {
        if (nextP > this._dayHigh[i]) this._dayHigh[i] = nextP;
        if (nextP < this._dayLow[i]) this._dayLow[i] = nextP;
        this._dayVol[i] += vol;
        this._lastVol[i] = vol;
        if (this.config.recordIntraday && this._ringCount[i] > 0) {
          const lastPos = (this._ringHead[i] - 1 + RING_CAP) % RING_CAP;
          if (this._ringDay[i][lastPos] === this.dayIndex) {
            if (nextP > this._ringH[i][lastPos]) this._ringH[i][lastPos] = nextP;
            if (nextP < this._ringL[i][lastPos]) this._ringL[i][lastPos] = nextP;
            this._ringC[i][lastPos] = nextP;
            this._ringV[i][lastPos] += vol;
          }
        }
        if (emitTape) {
          this._pushTape(i, fullTimeStr, nextP, Math.max(1, vol), ret >= 0 ? 1 : -1);
        }
      };

      // Indices & Stocks only move while equity market is open (09:30-16:30)
      if (equityOpenNow) {
        for (let k = 0; k < this._indexIndices.length; k++) {
          const i = this._indexIndices[k];
          if (this._haltTicks[i] > 0) continue;
          const prevP = this._price[i];
          const sigmaSub = this._sigmaDaily[i] * eqTickScale * newsVolMult;
          const rc = this._regionCode[i];
          const rReg = rc === 0 ? rUSSub : rc === 1 ? rAsiaSub : rEUSub;
          const z = this._betaGlobal[i] * gSub + this._gammaReg[i] * rReg + this._idioWeight[i] * srng.normal();
          const ret = Math.max(-0.04, Math.min(0.04, sigmaSub * z));
          const nextP = Math.max(0.01, prevP * Math.exp(ret));
          this._price[i] = nextP;
          this._lastRet[i] = ret;
          const vol = Math.max(1, Math.round(this._baseTickVol[i] * uMult * frac * (0.6 + 0.8 * srng.uniform())));
          updateLiveBar(i, nextP, vol, ret);
          this._checkCircuitBreaker(i, events);
        }

        for (let k = 0; k < this._stockIndices.length; k++) {
          const i = this._stockIndices[k];
          const prevP = this._price[i];
          const pRet = this._lastRet[this._parentIdx[i]];
          const sigmaSub = this._sigmaDaily[i] * eqTickScale * newsVolMult;
          const ret = Math.max(-0.06, Math.min(0.06, this._stockBeta[i] * pRet + sigmaSub * srng.normal()));
          let nextP = Math.max(0.01, prevP * Math.exp(ret));
          nextP = this._clampDailyLimit(i, nextP, this._prevClose[i]);
          this._price[i] = nextP;
          this._lastRet[i] = prevP > 0 ? Math.log(nextP / prevP) : 0;
          const vol = Math.max(1, Math.round(this._baseTickVol[i] * uMult * frac * (0.6 + 0.8 * srng.uniform())));
          updateLiveBar(i, nextP, vol, this._lastRet[i]);
        }
      }

      // FX (24h)
      for (let k = 0; k < this._fxIndices.length; k++) {
        const i = this._fxIndices[k];
        const prevP = this._price[i];
        const sigmaSub = this._sigmaDaily[i] * fxTickScale * fxVolMult;
        const z = this._fxAD[i] * dSub + this._fxAR[i] * gSub + this._fxW[i] * srng.normal();
        const ret = Math.max(-0.02, Math.min(0.02, sigmaSub * z));
        let nextP = Math.max(this._minPrice[i], prevP * Math.exp(ret));
        if (this._fxPegMin[i] > 0) {
          if (nextP < this._fxPegMin[i]) nextP = this._fxPegMin[i];
          else if (nextP > this._fxPegMax[i]) nextP = this._fxPegMax[i];
        }
        this._price[i] = nextP;
        this._lastRet[i] = prevP > 0 ? Math.log(nextP / prevP) : 0;
        const vol = Math.max(1, Math.round(this._baseTickVol[i] * frac * (0.65 + 0.7 * srng.uniform())));
        updateLiveBar(i, nextP, vol, this._lastRet[i]);
      }

      // Crypto (24h)
      let crxRet = 0;
      for (let k = 0; k < this._cryptoIndices.length; k++) {
        const i = this._cryptoIndices[k];
        const prevP = this._price[i];
        const sigmaSub = this._sigmaDaily[i] * crTickScale * cryptoVolMult;
        let ret;
        if (i === this._crxIdx) {
          ret = Math.max(-0.08, Math.min(0.08, sigmaSub * (0.30 * gSub + 0.9539 * srng.normal())));
          crxRet = ret;
        } else {
          ret = Math.max(-0.10, Math.min(0.10, this._stockBeta[i] * crxRet + sigmaSub * srng.normal()));
        }
        const nextP = Math.max(this._minPrice[i], prevP * Math.exp(ret));
        this._price[i] = nextP;
        this._lastRet[i] = ret;
        const vol = Math.max(1, Math.round(this._baseTickVol[i] * frac * (0.5 + srng.uniform())));
        updateLiveBar(i, nextP, vol, ret);
      }

      if (this._boundAccount && !this._boundAccount.liquidated) {
        const acctEvents = this._boundAccount.onTick(this, events);
        if (acctEvents && acctEvents.length > 0) {
          for (let k = 0; k < acctEvents.length; k++) events.push(acctEvents[k]);
        }
      }

      return {
        frozen: !!(this._boundAccount && this._boundAccount.liquidated),
        events: events,
        dayIndex: this.dayIndex,
        tickOfDay: this.tickOfDay,
        totalTicks: this.totalTicks,
        dateStr: this._currentDateStr,
        timeStr: baseTime,
        timeStrFull: fullTimeStr,
        isDayStart: false,
        isDayEnd: false
      };
    }

    // Live fast-day step (used for 5d / 15d / 30d / 60d simulation speeds)
    stepDayFast() {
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

      this.subSeconds = 0;
      this._subMinuteUsedFrac = 0;
      const events = [];

      // If mid-day, finish today cleanly via tick-by-tick step() so there's zero discontinuity
      if (this.tickOfDay > 0) {
        while (this.tickOfDay > 0) {
          const r = this.step();
          if (r.events && r.events.length > 0) {
            for (let k = 0; k < r.events.length; k++) events.push(r.events[k]);
          }
          if (r.frozen || r.isDayEnd) {
            return {
              frozen: r.frozen,
              events: events,
              dayIndex: this.dayIndex,
              tickOfDay: this.tickOfDay,
              totalTicks: this.totalTicks,
              dateStr: this._currentDateStr,
              timeStr: '23:59',
              isDayStart: false,
              isDayEnd: r.isDayEnd
            };
          }
        }
      }

      const frozen = this._stepFastDaily(true, events, true);
      return {
        frozen: frozen || !!(this._boundAccount && this._boundAccount.liquidated),
        events: events,
        dayIndex: this.dayIndex,
        tickOfDay: this.tickOfDay,
        totalTicks: this.totalTicks,
        dateStr: this._currentDateStr,
        timeStr: '23:59',
        isDayStart: true,
        isDayEnd: true
      };
    }

    // Multiplicatively rescale equity & crypto history so live open lands around realistic target basePrice
    // (100% invariant to log returns, volatilities, correlations, drawdowns, and candle wick ratios!)
    _anchorHistoricalPrices() {
      for (let i = 0; i < this._n; i++) {
        // Never rescale FX (mean-reverting & FDU/HKY strictly pegged in [7.75, 7.85])
        if (this._boardCode[i] === 1) continue;
        const curr = this._price[i];
        const target = this._initialTargetPrice[i];
        if (!Number.isFinite(curr) || curr <= 0 || !Number.isFinite(target) || target <= 0) continue;
        const scale = target / curr;
        if (Math.abs(scale - 1) < 1e-12) continue;

        const dHist = this._dailyHistory[i];
        for (let k = 0; k < dHist.length; k++) {
          const b = dHist[k];
          b.open *= scale;
          b.high *= scale;
          b.low *= scale;
          b.close *= scale;
        }

        const rCount = this._ringCount[i];
        if (rCount > 0) {
          const rHead = this._ringHead[i];
          const rStart = (rHead - rCount + RING_CAP) % RING_CAP;
          const rO = this._ringO[i];
          const rH = this._ringH[i];
          const rL = this._ringL[i];
          const rC = this._ringC[i];
          for (let k = 0; k < rCount; k++) {
            const pos = (rStart + k) % RING_CAP;
            rO[pos] *= scale;
            rH[pos] *= scale;
            rL[pos] *= scale;
            rC[pos] *= scale;
          }
        }

        const tape = this._tape[i];
        for (let k = 0; k < tape.length; k++) {
          tape[k].price *= scale;
        }

        this._price[i] *= scale;
        this._prevClose[i] *= scale;
        this._lastCompletedPrevClose[i] *= scale;
        this._dayOpen[i] *= scale;
        this._dayHigh[i] *= scale;
        this._dayLow[i] *= scale;
        this._dayStartPrice[i] *= scale;
        if (this._idxCycle[i] && this._idxCycle[i].peakPrice > 0) {
          this._idxCycle[i].peakPrice *= scale;
        }
        this._aggCache[i] = Object.create(null);
      }
    }

    // Pre-generate N complete trading days of history using hybrid multi-resolution engine:
    // Fast daily simulation for older multi-year history + exact tick-by-tick simulation for recent MAX_INTRADAY_DAYS
    // Ends at 09:30 (EQUITY_OPEN_TICK) on the live opening day so equities open live while FX/Crypto already have 00:00-09:29 intraday bars!
    pregenerateHistory(numDays, options) {
      const opts = options || {};
      const prevTrackTape = this.config.trackTape;
      this.config.trackTape = false;

      if (this.dayIndex === 0 && this.totalTicks === 0) {
        this.tickOfDay = 0;
        this._dayStarted = false;
        this._equityOpenedToday = false;
      }

      const intradayDays = Math.min(numDays, opts.intradayDays !== undefined ? opts.intradayDays : MAX_INTRADAY_DAYS);
      const fastDays = Math.max(0, numDays - intradayDays);

      // 1. Fast daily generation for long multi-year span (e.g. 20 years in ~25ms!)
      for (let d = 0; d < fastDays; d++) {
        this._stepFastDaily(d >= fastDays - 40);
      }

      if (fastDays > 0 && this.newsEngine && this.newsEngine.syncCalendarAfterFastDays) {
        this.newsEngine.syncCalendarAfterFastDays(this.dayIndex);
      }

      // 2. Full tick-by-tick generation for the recent intraday window (populates 1m/5m/15m/60m ring buffer & tape)
      // Plus 00:00..09:29 on the live opening day so live session starts right at 09:30 equity open!
      const preOpenTicks = opts.openAtEquityOpen !== false ? EQUITY_OPEN_TICK : 0;
      const targetTicks = intradayDays * TICKS_PER_DAY + preOpenTicks;
      for (let t = 0; t < targetTicks; t++) {
        if (t === targetTicks - 40) {
          this.config.trackTape = prevTrackTape;
        }
        this.step();
      }
      this.config.trackTape = prevTrackTape;

      // 3. Anchor equity & crypto prices onto realistic basePrice range on live open
      const shouldAnchor = opts.anchorPrices !== undefined ? opts.anchorPrices : numDays >= 200;
      if (shouldAnchor) {
        this._anchorHistoricalPrices();
      }
    }
  }

  Market.TICKS_PER_DAY = TICKS_PER_DAY;
  Market.EQUITY_OPEN_TICK = EQUITY_OPEN_TICK;
  Market.EQUITY_CLOSE_TICK = EQUITY_CLOSE_TICK;
  Market.EQUITY_TICKS_PER_DAY = EQUITY_TICKS_PER_DAY;
  Market.MAX_INTRADAY_DAYS = MAX_INTRADAY_DAYS;
  Market.TRADING_DAYS_PER_YEAR = TRADING_DAYS_PER_YEAR;
  Market.SPREAD_RATE = SPREAD_RATE;
  Market.INDEX_SPECS = INDEX_SPECS;
  Market.STOCK_SPECS = STOCK_SPECS;
  Market.FX_SPECS = FX_SPECS;
  Market.CRYPTO_SPECS = CRYPTO_SPECS;

  SIM.Market = Market;
})(typeof window !== 'undefined' ? window : globalThis);
